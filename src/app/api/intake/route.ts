import { IngestError, ingest } from "@/lib/ingest";
import { dropMedia, saveCapture, type RawCapture } from "@/lib/media";
import { isDemo, read, workspaceByKey } from "@/lib/store";
import { effectivePlan, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Feedback from inside someone's app: the widget, or their server. Keyed, and
// callable from any origin, because the widget runs on the app's own domain.
// A note can bring a screenshot, the app's console and failed requests, and a
// replay (Team and up). Each part is checked and stored on its own; a part that
// is too big or the wrong shape is left out, and the note still goes through.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type, authorization" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

type Body = { key?: string; text?: string; kind?: string; name?: string; email?: string; page?: string; rating?: number; userAgent?: string; errors?: string[]; attachments?: RawCapture };

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Body | null;
  const key = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || b?.key || "";
  const text = b?.text?.toString().trim().slice(0, 4000) ?? "";
  if (text.length < 2) return Response.json({ message: "Say what happened, in a few words." }, { status: 400, headers: CORS });
  // The key alone says which workspace this belongs to.
  const ws = await workspaceByKey(key);
  if (!ws) return Response.json({ message: "That key isn’t connected to Dumpling." }, { status: 401, headers: CORS });
  // The widget works on every plan; calling from a server is part of Team and up.
  const kind = (await read(ws))?.sources?.find((x) => x.key === key)?.kind;
  const plan = effectivePlan(await teamOf(ws));
  if (kind === "api" && !isDemo(ws) && !plan.api)
    return Response.json({ message: "The intake API comes with Dumpling’s Team plan. Use the widget, or ask your team to upgrade." }, { status: 402, headers: CORS });
  let saved: Awaited<ReturnType<typeof saveCapture>> = { attachments: [], dropped: [] };
  try {
    saved = await saveCapture(ws, b?.attachments, { replay: plan.replay });
    const out = await ingest(ws, key, {
      text,
      kind: b?.kind,
      name: b?.name?.toString(),
      email: b?.email?.toString(),
      page: b?.page?.toString() ?? null,
      rating: typeof b?.rating === "number" ? b.rating : null,
      userAgent: b?.userAgent || req.headers.get("user-agent") || "",
      errors: Array.isArray(b?.errors) ? b.errors : [],
      attachments: saved.attachments,
    });
    if (!out || out.duplicate) await dropMedia(saved.attachments);
    if (!out) return Response.json({ message: "That key isn’t connected to Dumpling." }, { status: 401, headers: CORS });
    const attached = (out.feedback.attachments ?? []).map((x) => x.kind);
    return Response.json({ ok: true, id: out.feedback.id, attached, left: saved.dropped, message: "Thanks. A person on the team reads every note." }, { headers: CORS });
  } catch (e) {
    await dropMedia(saved.attachments).catch(() => {});
    if (e instanceof IngestError) return Response.json({ message: e.message }, { status: 400, headers: CORS });
    console.error("[dumpling] intake failed:", e);
    return Response.json({ message: "That didn’t send. Try again." }, { status: 500, headers: CORS });
  }
}
