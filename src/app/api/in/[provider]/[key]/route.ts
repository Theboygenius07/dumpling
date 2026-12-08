import { after } from "next/server";
import { IngestError, ingest, type Incoming } from "@/lib/ingest";
import { MAX_BODY, isHookKind, keyForAddress, saveLast, secretsOf, type Ctx, type Outcome } from "@/lib/inbound/common";
import { email, recipientsOf, plusPart } from "@/lib/inbound/email";
import { PROVIDERS } from "@/lib/inbound";
import { isDemo, read, workspaceByKey } from "@/lib/store";
import { effectivePlan, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Where connected apps send feedback: /api/in/{kind}/{key}. The key says which
// workspace and source; the kind must match the source's. Each provider checks
// its own signature. Tools that give up quickly get their 200 first and the
// note is filed straight after; a webhook you call yourself waits for the id.
//
// Email has one more door: /api/in/email/inbound, for a shared inbound domain
// (INBOUND_EMAIL_DOMAIN), routed by the "notes+abc" part of the address.

const json = (body: object, status = 200) => Response.json(body, { status });

async function readCapped(req: Request): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  if (!req.body) return Buffer.alloc(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

async function file(ws: string, key: string, notes: Incoming[]) {
  const ids: string[] = [];
  let duplicates = 0;
  for (const n of notes) {
    const out = await ingest(ws, key, n);
    if (!out) continue;
    if (out.duplicate) duplicates += 1;
    ids.push(out.feedback.id);
  }
  return { ids, filed: ids.length - duplicates, duplicates };
}

export async function POST(req: Request, { params }: { params: Promise<{ provider: string; key: string }> }) {
  const { provider, key: given } = await params;
  if (!isHookKind(provider)) return json({ message: "Nothing listens here." }, 404);

  const buf = await readCapped(req);
  if (!buf) return json({ message: "That’s over 1MB. Send the words, not the attachments." }, 413);
  const type = req.headers.get("content-type") ?? "";
  const raw = buf.toString("utf8");
  let form: FormData | null = null;
  if (/multipart\/form-data/i.test(type)) {
    form = await new Request("http://local", { method: "POST", headers: { "content-type": type }, body: new Uint8Array(buf) }).formData().catch(() => null);
    if (!form) return json({ message: "That form couldn’t be read." }, 400);
  }

  // The shared email door finds the source by the address the mail was sent to.
  const shared = provider === "email" && given === "inbound";
  let key = given;
  if (shared) {
    const short = recipientsOf(raw, form).map(plusPart).find(Boolean);
    key = (short && (await keyForAddress(short))) || "";
  }

  const ws = await workspaceByKey(key);
  const src = ws ? (await read(ws))?.sources?.find((x) => x.key === key) : null;
  if (!ws || !src || src.kind !== provider) return json({ message: "That key isn’t connected to Dumpling." }, 404);
  if (!isDemo(ws) && !effectivePlan(await teamOf(ws)).api) {
    return json({ message: "Connected apps come with Dumpling’s Team plan.", upgrade: true }, 402);
  }
  if (src.paused) return json({ ok: true, ignored: "paused" });

  const ctx: Ctx = { req, raw, form, src, secrets: await secretsOf(src.id) };
  let out: Outcome;
  try {
    out = shared ? await email(ctx, true) : await PROVIDERS[provider](ctx);
  } catch (e) {
    console.error(`[dumpling] ${provider} payload failed:`, e);
    return json({ message: "That payload couldn’t be read." }, 400);
  }
  if (out.kind === "deny") return json({ message: out.message }, 401);

  // Kept for the Connect page, so a manager can see what arrived and map it.
  const shown = form ? JSON.stringify(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")), null, 2) : raw;
  if (out.kind !== "reply" || out.save) await saveLast(src.id, form ? "multipart/form-data" : type, shown).catch(() => {});

  if (out.kind === "bad") return json({ message: out.message }, 400);
  if (out.kind === "reply") return out.res;
  if (out.kind === "later") {
    const work = out.work;
    after(async () => {
      try {
        await file(ws, key, await work());
      } catch (e) {
        console.error(`[dumpling] ${provider} note failed:`, e);
      }
    });
    return json({ ok: true, received: true });
  }
  try {
    const r = await file(ws, key, out.notes);
    return json({ ok: true, ...r, id: r.ids[0] ?? null });
  } catch (e) {
    if (e instanceof IngestError) return json({ message: e.message }, 400);
    console.error(`[dumpling] ${provider} note failed:`, e);
    return json({ message: "That didn’t file. Try again." }, 500);
  }
}

export function GET() {
  return json({ ok: true, message: "Dumpling is listening. Send feedback here with POST." });
}
