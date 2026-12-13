"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentAnswer, AgentInputRequest } from "@fal-ai/client";
import type { Snapshot } from "@/lib/fal";
import { DEFAULT_MODEL, IMAGE_MODELS } from "@/lib/models";

type Turn = { key: string; prompt: string; imageUrl?: string; snap?: Snapshot; error?: string };
type AgentBody =
  | { kind: "message"; prompt: string; conversationId?: string; imageUrl?: string; model?: string }
  | { kind: "answer"; responseId: string; inputRequestId: string; answer: AgentAnswer }
  | { kind: "resume"; responseId: string };

const EXAMPLES = [
  "A cozy cabin in a snowy forest at dusk, cinematic photo",
  "A poster that says 'Summer Sale 50% off' with bright tropical colors",
  "Logo for a coffee shop called 'Bean There', minimal, flat",
  "A cute robot watering plants, pixar style",
];

const isStopped = (s?: Snapshot) => !!s && (s.phase === "finished" || s.phase === "waiting_for_input");

export default function Home() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [prompt, setPrompt] = useState("");
  const [image, setImage] = useState<{ url: string; name: string }>();
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  const patchTurn = (key: string, patch: Partial<Turn>) =>
    setTurns((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  async function drive(key: string, body: AgentBody) {
    setBusy(true);
    let last: Snapshot | undefined;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(attempt === 0 ? body : { kind: "resume", responseId: last!.id }),
        });
        if (!res.ok || !res.body) {
          const msg = await res.json().catch(() => null);
          throw new Error(msg?.error ?? `Request failed (${res.status}).`);
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split("\n");
          buf = lines.pop()!;
          for (const line of lines) {
            if (!line.trim()) continue;
            const msg = JSON.parse(line) as { snapshot?: Snapshot; error?: string };
            if (msg.error) throw new Error(msg.error);
            if (msg.snapshot) {
              last = msg.snapshot;
              setConversationId(msg.snapshot.conversationId);
              patchTurn(key, { snap: msg.snapshot, error: undefined });
            }
          }
        }
        if (!last || isStopped(last)) break;
      }
      if (last && !isStopped(last)) throw new Error("Lost connection to the agent. Please retry.");
    } catch (err) {
      patchTurn(key, { error: err instanceof Error ? err.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  function send(text = prompt) {
    const p = text.trim();
    if (!p || busy || uploading) return;
    const key = crypto.randomUUID();
    setTurns((ts) => [...ts, { key, prompt: p, imageUrl: image?.url }]);
    setPrompt("");
    setImage(undefined);
    drive(key, { kind: "message", prompt: p, conversationId, imageUrl: image?.url, model });
  }

  async function onFile(file?: File) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setImage({ url: data.url, name: file.name });
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function newChat() {
    if (busy) return;
    setTurns([]);
    setConversationId(undefined);
  }

  return (
    <div className="flex h-dvh flex-col bg-neutral-950 text-neutral-100">
      <header className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
        <h1 className="font-semibold">Creative Agent</h1>
        <div className="flex items-center gap-2">
        <select value={model} onChange={(e) => setModel(e.target.value)} title="Image model"
          className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-sm">
          {IMAGE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <button onClick={newChat} disabled={busy} className="rounded-md border border-neutral-700 px-3 py-1 text-sm hover:bg-neutral-800 disabled:opacity-40">
          New chat
        </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
          {turns.length === 0 && (
            <div className="pt-16 text-center">
              <h2 className="text-2xl font-semibold">What do you want to create?</h2>
              <p className="mt-2 text-neutral-400">
                Describe an image, or attach a photo to edit it. Then ask for changes in follow-up messages.
              </p>
              <div className="mt-8 grid gap-2 sm:grid-cols-2">
                {EXAMPLES.map((e) => (
                  <button key={e} onClick={() => send(e)} className="rounded-lg border border-neutral-800 p-3 text-left text-sm text-neutral-300 hover:bg-neutral-900">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((t, i) => (
            <div key={t.key} className="space-y-3">
              <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-neutral-800 px-4 py-2">
                {t.imageUrl && <img src={t.imageUrl} alt="reference" className="mb-2 max-h-40 rounded-lg" />}
                <p className="whitespace-pre-wrap">{t.prompt}</p>
              </div>
              <AgentTurn
                turn={t}
                interactive={i === turns.length - 1 && !busy}
                onAnswer={(req, answer) =>
                  drive(t.key, { kind: "answer", responseId: t.snap!.id, inputRequestId: req.id, answer })
                }
                onRetry={() => {
                  setTurns((ts) => ts.filter((x) => x.key !== t.key));
                  send(t.prompt);
                }}
              />
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </main>

      <footer className="border-t border-neutral-800 p-3">
        <form
          className="mx-auto max-w-3xl"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {(image || uploading) && (
            <div className="mb-2 flex items-center gap-2 text-sm text-neutral-400">
              {uploading ? "Uploading image…" : (
                <>
                  <img src={image!.url} alt="" className="h-10 w-10 rounded object-cover" />
                  <span className="truncate">{image!.name}</span>
                  <button type="button" onClick={() => setImage(undefined)} className="text-neutral-500 hover:text-neutral-200">✕</button>
                </>
              )}
            </div>
          )}
          <div className="flex items-end gap-2 rounded-xl border border-neutral-700 bg-neutral-900 p-2">
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
            <button type="button" title="Attach an image" onClick={() => fileRef.current?.click()} disabled={uploading} className="rounded-lg px-2 py-1 text-xl text-neutral-400 hover:bg-neutral-800">
              +
            </button>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              placeholder={turns.length ? "Ask for changes or something new…" : "Describe an image…"}
              className="max-h-40 flex-1 resize-none bg-transparent px-1 py-1 outline-none"
            />
            <button type="submit" disabled={busy || uploading || !prompt.trim()} className="rounded-lg bg-white px-4 py-1.5 font-medium text-black disabled:opacity-30">
              {busy ? "…" : "Send"}
            </button>
          </div>
        </form>
      </footer>
    </div>
  );
}

function AgentTurn({
  turn,
  interactive,
  onAnswer,
  onRetry,
}: {
  turn: Turn;
  interactive: boolean;
  onAnswer: (req: AgentInputRequest, answer: AgentAnswer) => void;
  onRetry: () => void;
}) {
  const s = turn.snap;
  const running = s?.operations.filter((o) => o.status === "queued" || o.status === "in_progress") ?? [];
  const failedOps = s?.operations.filter((o) => o.status === "failed") ?? [];
  const errorMsg = turn.error ?? (s && ["failed", "cancelled", "incomplete"].includes(s.status) ? s.error?.message ?? `The agent stopped (${s.status}).` : undefined);
  const working = !errorMsg && (!s || (!isStopped(s)));

  return (
    <div className="space-y-3">
      {s?.text && <p className="whitespace-pre-wrap text-neutral-200">{s.text}</p>}

      {running.map((o) => (
        <div key={o.id} className="flex items-center gap-3 rounded-lg border border-neutral-800 bg-neutral-900 p-3 text-sm">
          <Spinner />
          <span>{o.progress?.message || `Generating with ${o.name}…`}</span>
          {o.progress?.total ? (
            <span className="ml-auto text-neutral-500">{Math.round((o.progress.completed / o.progress.total) * 100)}%</span>
          ) : null}
        </div>
      ))}
      {working && running.length === 0 && (
        <div className="flex items-center gap-2 text-sm text-neutral-400">
          <Spinner /> {s ? (s.activity ? `${s.activity}…` : "Thinking…") : "Starting…"}
        </div>
      )}

      {s && s.artifacts.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {s.artifacts.flatMap((a) =>
            a.files.map((f) => <Media key={a.id + f.url} url={f.url} mime={f.mime} mediaType={a.mediaType} />),
          )}
        </div>
      )}

      {failedOps.map((o) => (
        <p key={o.id} className="text-sm text-amber-400">⚠ {o.name} failed. You can ask the agent to try again.</p>
      ))}

      {s?.pendingInputs.map((req) => (
        <InputCard key={req.id} req={req} disabled={!interactive} onAnswer={(a) => onAnswer(req, a)} />
      ))}

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">
          <span>{errorMsg}</span>
          {interactive && (
            <button onClick={onRetry} className="shrink-0 rounded-md border border-red-800 px-3 py-1 hover:bg-red-900/40">Retry</button>
          )}
        </div>
      )}
    </div>
  );
}

function Media({ url, mime, mediaType }: { url: string; mime: string; mediaType: string | null }) {
  const kind = mediaType ?? mime.split("/")[0];
  const box = "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900";
  const link = (
    <a href={url} target="_blank" rel="noreferrer" className="block px-3 py-2 text-xs text-neutral-400 hover:text-white">
      Open / download ↗
    </a>
  );
  if (kind === "image") return <div className={box}><img src={url} alt="generated" className="w-full" />{link}</div>;
  if (kind === "video") return <div className={box}><video src={url} controls loop playsInline className="w-full" />{link}</div>;
  if (kind === "audio") return <div className={box + " p-3"}><audio src={url} controls className="w-full" />{link}</div>;
  return <div className={box}>{link}</div>;
}

function InputCard({ req, disabled, onAnswer }: { req: AgentInputRequest; disabled: boolean; onAnswer: (a: AgentAnswer) => void }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const card = "space-y-3 rounded-lg border border-blue-900 bg-blue-950/30 p-4 text-sm";

  if (req.kind === "approval") {
    return (
      <div className={card}>
        <p>{req.prompt}</p>
        <div className="flex gap-2">
          <button disabled={disabled} onClick={() => onAnswer({ kind: "approval", decision: "approve" })} className="rounded-md bg-white px-3 py-1 text-black disabled:opacity-40">Approve</button>
          <button disabled={disabled} onClick={() => onAnswer({ kind: "approval", decision: "reject" })} className="rounded-md border border-neutral-600 px-3 py-1 disabled:opacity-40">Reject</button>
        </div>
      </div>
    );
  }

  const toggle = (qid: string, oid: string, multiple: boolean) =>
    setPicked((p) => {
      const cur = p[qid] ?? [];
      const next = cur.includes(oid) ? cur.filter((x) => x !== oid) : multiple ? [...cur, oid] : [oid];
      return { ...p, [qid]: next };
    });
  const complete = req.questions.every((q) => (picked[q.id]?.length ?? 0) > 0 || (texts[q.id] ?? "").trim());

  return (
    <div className={card}>
      {req.prompt && <p>{req.prompt}</p>}
      {req.questions.map((q) => (
        <div key={q.id} className="space-y-2">
          <p className="font-medium">{q.text}</p>
          <div className="flex flex-wrap gap-2">
            {q.options.map((o) => {
              const on = picked[q.id]?.includes(o.id);
              return (
                <button key={o.id} disabled={disabled} title={o.description} onClick={() => toggle(q.id, o.id, q.multiple)}
                  className={`rounded-full border px-3 py-1 disabled:opacity-40 ${on ? "border-white bg-white text-black" : "border-neutral-600 hover:bg-neutral-800"}`}>
                  {o.label}
                </button>
              );
            })}
          </div>
          {q.allow_text && (
            <input disabled={disabled} value={texts[q.id] ?? ""} maxLength={2000} placeholder="Or type your own answer"
              onChange={(e) => setTexts((t) => ({ ...t, [q.id]: e.target.value }))}
              className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 outline-none" />
          )}
        </div>
      ))}
      <button
        disabled={disabled || !complete}
        onClick={() =>
          onAnswer({
            kind: "answers",
            answers: req.questions.map((q) => ({
              question_id: q.id,
              selected_option_ids: picked[q.id] ?? [],
              ...(q.allow_text && texts[q.id]?.trim() ? { text: texts[q.id].trim() } : {}),
            })),
          })
        }
        className="rounded-md bg-white px-3 py-1 text-black disabled:opacity-40"
      >
        Continue
      </button>
    </div>
  );
}

function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-600 border-t-white" />;
}
