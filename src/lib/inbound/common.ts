import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "../docs";
import type { Incoming } from "../ingest";
import { open, seal } from "../secrets";
import type { Source, SourceKind } from "../types";

// What every connected app shares: secrets kept out of the workspace document
// (so they never reach a browser, even sealed), the last payload a source
// received (to help map fields), signature checks and small text helpers.
//   inbound_secrets/<sourceId>  { ws, values: { name: sealed } }
//   inbound_last/<sourceId>     { at, type, body }  (capped)
//   inbound_addr/<short>        { key }  the email address part after "notes+"

/** Kinds that arrive at /api/in/{kind}/{key}. */
export const HOOK_KINDS = ["webhook", "email", "slack", "intercom", "zendesk", "typeform"] as const;
export type HookKind = (typeof HOOK_KINDS)[number];
export const isHookKind = (k: string): k is HookKind => (HOOK_KINDS as readonly string[]).includes(k);

/** Everything but the widget (and chalk's own log) is part of Team and up. */
export const needsPlan = (k: SourceKind) => k !== "widget" && k !== "chalk";

export const MAX_BODY = 1_000_000;

// ---------- secrets ----------

type SecretDoc = { ws: string; values: Record<string, string> };

export async function secretsOf(id: string): Promise<Record<string, string>> {
  const doc = await db().get<SecretDoc>("inbound_secrets", id);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(doc?.values ?? {})) {
    try { out[k] = await open(v); } catch { /* a secret sealed with an old key reads as unset */ }
  }
  return out;
}

/** Sets one secret, or clears it with null. Returns the names now set. */
export async function setSecret(ws: string, id: string, name: string, value: string | null): Promise<string[]> {
  const sealed = value ? await seal(value) : null;
  let names: string[] = [];
  await db().tx(async (t) => {
    const doc = (await t.get<SecretDoc>("inbound_secrets", id)) ?? { ws, values: {} };
    if (doc.ws !== ws) throw new Error("That connection isn’t here any more.");
    if (sealed) doc.values[name] = sealed;
    else delete doc.values[name];
    names = Object.keys(doc.values).sort();
    await t.put("inbound_secrets", id, doc);
  });
  return names;
}

export async function dropSourceData(src: Source) {
  await db().tx(async (t) => {
    await t.del("inbound_secrets", src.id);
    await t.del("inbound_last", src.id);
    if (src.config?.address) await t.del("inbound_addr", src.config.address);
  });
}

// ---------- the last payload ----------

export type Last = { at: string; type: string; body: string; truncated: boolean };
const LAST_CAP = 16_000;

export async function saveLast(id: string, type: string, body: string) {
  await db().put<Last>("inbound_last", id, { at: new Date().toISOString(), type, body: body.slice(0, LAST_CAP), truncated: body.length > LAST_CAP });
}
export const lastOf = (id: string) => db().get<Last>("inbound_last", id);

// ---------- email addresses ----------

/** A short, lower-case address part: survives mail systems that change case. */
export const shortKey = () => Array.from(randomBytes(10), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
export const addressOf = (short: string) => (process.env.INBOUND_EMAIL_DOMAIN ? `notes+${short}@${process.env.INBOUND_EMAIL_DOMAIN}` : null);
export async function keyForAddress(short: string): Promise<string | null> {
  return (await db().get<{ key: string }>("inbound_addr", short.toLowerCase()))?.key ?? null;
}
export async function setAddress(short: string, key: string | null) {
  if (key) await db().put("inbound_addr", short, { key });
  else await db().del("inbound_addr", short);
}

// ---------- signatures ----------

export function hmac(alg: "sha1" | "sha256", key: string | Buffer, data: string, enc: "hex" | "base64") {
  return createHmac(alg, key).update(data, "utf8").digest(enc);
}

/** Constant-time string compare. */
export function same(a: string | null | undefined, b: string | null | undefined) {
  if (!a || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function basicOk(req: Request, pair: string | undefined) {
  if (!pair) return true;
  const got = req.headers.get("authorization")?.match(/^Basic\s+(.+)$/i)?.[1];
  return same(got ? Buffer.from(got, "base64").toString("utf8") : null, pair);
}

export const newSecret = () => `dsec_${randomBytes(24).toString("base64url")}`;

// ---------- reading payloads ----------

/** A value by dot path: "user.email", "answers.0.text" or "answers[0].text". */
export function pick(obj: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  let cur: unknown = obj;
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean)) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export const str = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
};

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function unescapeHtml(s: string) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** HTML to readable plain text: paragraphs and breaks kept as new lines. */
export function stripHtml(html: string) {
  return unescapeHtml(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h\d|tr|blockquote)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "Ada Lovelace <ada@x.com>" → name and email. */
export function parseAddress(v: string | undefined | null): { name?: string; email?: string } {
  if (!v) return {};
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1]!.trim() || undefined, email: m[2]!.trim().toLowerCase() };
  const e = v.match(/[^\s<>,;"]+@[^\s<>,;"]+/)?.[0];
  return e ? { email: e.toLowerCase() } : {};
}

/** Unix seconds, milliseconds or an ISO string, to ISO. */
export function isoOf(v: unknown): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && v) {
    if (/^\d+(\.\d+)?$/.test(v)) return isoOf(Number(v));
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  return undefined;
}

export async function getJson(url: string, init: RequestInit = {}, ms = 5000): Promise<unknown> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  return r.json();
}

// ---------- what a provider hands back to the route ----------

export type Ctx = {
  req: Request;
  raw: string;
  form: FormData | null;
  src: Source;
  secrets: Record<string, string>;
};

export type Outcome =
  /** Notes to file now; the sender waits for ids. */
  | { kind: "notes"; notes: Incoming[] }
  /** Notes to file after replying (tools that time out quickly, or need an API call first). */
  | { kind: "later"; work: () => Promise<Incoming[]> }
  /** Nothing to file, with a reply (a Slack challenge, a ping, a topic we don't use). */
  | { kind: "reply"; res: Response; save?: boolean }
  | { kind: "deny"; message: string }
  | { kind: "bad"; message: string };

export const ignored = (why: string): Outcome => ({ kind: "reply", res: Response.json({ ok: true, ignored: why }), save: true });
