import { chargeNote, withAi } from "./aigate";
import { envFrom, hash } from "./sources";
import { change, now, uid } from "./store";
import { ack, triage } from "./triage";
import type { Attachment, Feedback, Source, Verdict } from "./types";

// The one door every note from outside comes through: the widget, the intake
// API, and every app connected under Connect (Intercom, Zendesk, Slack, email,
// webhooks, CSV). Each caller only turns its own payload into an `Incoming`.

export type Incoming = {
  text: string;
  /** problem | bug | idea | praise | question. Anything else reads as a problem. */
  kind?: string;
  name?: string | null;
  email?: string | null;
  page?: string | null;
  rating?: number | null;
  userAgent?: string | null;
  errors?: string[];
  /** Set by connected apps: which tool, its id for this note, and a link back. */
  provider?: string;
  externalId?: string;
  url?: string;
  /** When it was written, if the other tool says. Defaults to now. */
  at?: string;
  attachments?: Attachment[];
};

const VERDICT: Record<string, Verdict> = { problem: "failed", bug: "failed", idea: "idea", feature: "idea", praise: "worked", question: "off" };

export type Ingested = { feedback: Feedback; duplicate: boolean } | null;

/**
 * Files one note into the workspace that owns `key`. Returns null when the key
 * is not a source there (or the source is paused). A note the other tool has
 * already sent (same source, same externalId) is returned as it is, not filed twice.
 */
export async function ingest(ws: string, key: string, n: Incoming): Promise<Ingested> {
  const text = (n.text ?? "").toString().trim().slice(0, 4000);
  if (text.length < 2) throw new IngestError("Say what happened, in a few words.");
  const out = await withAi(ws, () =>
    change(ws, async (s): Promise<Ingested> => {
      const src = (s.sources ?? []).find((x) => x.key === key);
      if (!src || src.paused) return null;
      if (n.externalId) {
        const seen = s.feedback.find((f) => f.origin?.sourceId === src.id && f.origin.externalId === n.externalId);
        if (seen) return { feedback: seen, duplicate: true };
      }
      const f = build(src, n, text);
      if (!s.testers.some((t) => t.id === f.testerId)) {
        const ua = n.userAgent ?? "";
        s.testers.push({ id: f.testerId, name: (n.name?.toString().trim() || n.email?.split("@")[0] || `${s.cycle.product} user`).slice(0, 60), env: envFrom(ua) });
      }
      s.feedback.push(f);
      await triage(s, f);
      ack(s, f);
      src.count += 1;
      src.lastAt = now();
      return { feedback: f, duplicate: false };
    }),
  );
  if (out && !out.duplicate) await chargeNote(ws, out.feedback.analysis?.by);
  return out;
}

export class IngestError extends Error {}

function build(src: Source, n: Incoming, text: string): Feedback {
  const who = (n.email?.toLowerCase() || n.name || "").toString().trim();
  const at = n.at && !Number.isNaN(Date.parse(n.at)) ? new Date(n.at).toISOString() : now();
  return {
    id: uid("f"),
    testerId: `u_${hash(who || n.userAgent || "anon")}`,
    scriptId: null,
    stepId: null,
    verdict: VERDICT[(n.kind ?? "problem").toLowerCase()] ?? "failed",
    text,
    at,
    source: "app",
    origin: {
      sourceId: src.id,
      page: n.page?.toString().slice(0, 300) ?? null,
      rating: typeof n.rating === "number" && Number.isFinite(n.rating) ? n.rating : null,
      errors: Array.isArray(n.errors) ? n.errors.map(String).slice(0, 3).map((e) => e.slice(0, 200)) : [],
      ...(n.provider ? { provider: n.provider.slice(0, 40) } : {}),
      ...(n.externalId ? { externalId: n.externalId.toString().slice(0, 200) } : {}),
      ...(n.url && /^https?:\/\//.test(n.url) ? { url: n.url.slice(0, 500) } : {}),
    },
    ...(n.attachments?.length ? { attachments: n.attachments.slice(0, 8) } : {}),
    sameAs: null,
    analysis: null,
    status: "new",
    groupId: null,
    ticketId: null,
    messages: [],
  };
}
