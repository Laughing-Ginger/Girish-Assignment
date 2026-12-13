import type { AgentAnswer, AgentInputContent, AgentResponseView } from "@fal-ai/client";
import { fal, toSnapshot } from "@/lib/fal";
import { DEFAULT_MODEL, IMAGE_MODELS, editModelFor } from "@/lib/models";

export const maxDuration = 300;

type Body =
  | { kind: "message"; prompt: string; conversationId?: string; imageUrl?: string; model?: string }
  | { kind: "answer"; responseId: string; inputRequestId: string; answer: AgentAnswer }
  | { kind: "resume"; responseId: string };

export async function POST(req: Request) {
  if (!process.env.FAL_KEY) {
    return Response.json({ error: "Server is missing FAL_KEY." }, { status: 500 });
  }
  const body = (await req.json()) as Body;
  const agent = fal.agent;

  let source: AsyncIterable<AgentResponseView>;
  if (body.kind === "message") {
    const prompt = body.prompt?.trim();
    if (!prompt) return Response.json({ error: "Prompt is empty." }, { status: 400 });
    const model = IMAGE_MODELS.some((m) => m.id === body.model) ? body.model! : DEFAULT_MODEL;
    const text = body.imageUrl ? `${prompt}\n\n(Please use ${editModelFor(model)} for this.)` : prompt;
    const content: AgentInputContent[] = [{ type: "input_text", text }];
    if (body.imageUrl) content.push({ type: "input_image", image_url: body.imageUrl });
    source = agent.stream(
      {
        input: [{ role: "user", content }],
        ...(body.conversationId ? { conversation: body.conversationId } : {}),
        fal: {
          on_ambiguity: "ask",
          generation_settings_overrides: { preferredModels: { "text-to-image": model } },
        },
      },
      { signal: req.signal },
    );
  } else if (body.kind === "answer") {
    try {
      await agent.responses.answer(
        body.responseId,
        { input_request_id: body.inputRequestId, answer: body.answer },
        { idempotencyKey: `${body.responseId}:${body.inputRequestId}` },
      );
    } catch (err) {
      console.error(err);
      return Response.json({ error: "Could not send your answer. It may have expired; try sending a new message." }, { status: 502 });
    }
    source = agent.responses.stream(body.responseId, { signal: req.signal });
  } else {
    source = agent.responses.stream(body.responseId, { signal: req.signal });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(enc.encode(JSON.stringify(obj) + "\n"));
      try {
        for await (const snap of source) send({ snapshot: toSnapshot(snap) });
      } catch (err) {
        if (!req.signal.aborted) {
          console.error(err);
          send({ error: err instanceof Error ? err.message : "Agent request failed." });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" },
  });
}
