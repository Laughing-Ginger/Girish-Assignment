import { createFalClient, type AgentResponseView } from "@fal-ai/client";

export const fal = createFalClient({ credentials: process.env.FAL_KEY });

export function toSnapshot(r: AgentResponseView) {
  return {
    id: r.id,
    conversationId: r.fal.conversation_id,
    status: r.status,
    phase: r.fal.phase,
    text: r.output_text,
    error: r.error,
    activity: r.fal.activities?.findLast((a) => a.status === "running")?.label ?? null,
    operations: r.output
      .filter((o) => o.type === "fal.operation")
      .map((o) => ({ id: o.id, name: o.name, status: o.status, progress: o.progress ?? null })),
    artifacts: r.artifacts.map((a) => ({
      id: a.id,
      mediaType: a.media_type ?? null,
      files: (a.files ?? []).map((f) => ({ url: f.url, mime: f.mime_type })),
    })),
    pendingInputs: r.pending_inputs.filter((p) => p.status === "pending"),
  };
}

export type Snapshot = ReturnType<typeof toSnapshot>;
