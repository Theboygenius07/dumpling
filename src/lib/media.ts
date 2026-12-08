import { randomBytes } from "node:crypto";
import { db } from "./docs";
import type { Attachment, Store } from "./types";

// What a note brings with it: screenshots, the app's console and failed
// requests, and a replay of the last minute. Each part is its own document in
// the "media" collection, so a workspace's Store stays small and fast to read.
//   media/<id>     { ws, kind, mime, data, at, bytes }
//   wsmedia/<ws>   { ids }, every part a workspace has, so deleting it can find them all
// Everything is checked here, on the server: a part that is the wrong shape or
// too big is left out and the note itself still goes through.

export type MediaKind = Attachment["kind"];
export type Media = { ws: string; kind: MediaKind; mime: string; data: string | unknown[]; at: string; bytes: number };

export type ConsoleEntry = { t: number; level: "error" | "warn" | "info" | "log"; msg: string };
export type NetworkEntry = { t: number; method: string; url: string; status: number; ms: number };

/**
 * Limits. A whole request must stay under 4.5MB (the most a Vercel function
 * accepts), so a screenshot and a replay together come to about 3.9MB at most.
 */
export const CAPS = {
  screenshotBytes: 1_000_000, // per image, decoded
  screenshots: 3, // per note
  consoleEntries: 50,
  networkEntries: 30,
  line: 500, // characters per console message
  url: 300,
  replayBytes: 2_500_000, // serialised JSON
  replayEvents: 40_000,
};

export type RawCapture = { screenshot?: unknown; screenshots?: unknown; console?: unknown; network?: unknown; replay?: unknown };

const IMAGE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/** A screenshot as a data URL: PNG, JPEG or WebP, checked by its first bytes as well as its label. */
export function parseImage(x: unknown): { mime: string; b64: string; bytes: number; w: number; h: number } | null {
  if (typeof x !== "string" || x.length > CAPS.screenshotBytes * 1.4 + 64) return null;
  const m = x.match(IMAGE);
  if (!m) return null;
  const buf = Buffer.from(m[2]!, "base64");
  if (!buf.length || buf.length > CAPS.screenshotBytes) return null;
  const dims = sizeOf(buf);
  if (!dims || dims.type !== m[1]) return null;
  return { mime: m[1]!, b64: m[2]!, bytes: buf.length, w: dims.w, h: dims.h };
}

/** Width and height from an image's header, so a renamed file can't pass as a picture. */
function sizeOf(b: Buffer): { type: string; w: number; h: number } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { type: "image/png", w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1]!;
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { type: "image/jpeg", h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7)) { i += 2; continue; }
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const chunk = b.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { type: "image/webp", w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { type: "image/webp", w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") { const v = b.readUInt32LE(21); return { type: "image/webp", w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

const num = (x: unknown, d = 0) => (typeof x === "number" && Number.isFinite(x) ? x : d);
const str = (x: unknown, n: number) => (typeof x === "string" ? x : x == null ? "" : String(x)).slice(0, n);

export function cleanConsole(x: unknown): ConsoleEntry[] | null {
  if (!Array.isArray(x)) return null;
  const out = x.slice(-CAPS.consoleEntries).flatMap((e): ConsoleEntry[] => {
    if (!e || typeof e !== "object") return [];
    const r = e as Record<string, unknown>;
    const level = (["error", "warn", "info", "log"] as const).find((l) => l === r.level) ?? "log";
    const msg = str(r.msg, CAPS.line).trim();
    return msg ? [{ t: num(r.t), level, msg }] : [];
  });
  return out.length ? out : null;
}

/** Failed requests. The query string is cut here too, in case a caller forgot: it often holds tokens. */
export function cleanNetwork(x: unknown): NetworkEntry[] | null {
  if (!Array.isArray(x)) return null;
  const out = x.slice(-CAPS.networkEntries).flatMap((e): NetworkEntry[] => {
    if (!e || typeof e !== "object") return [];
    const r = e as Record<string, unknown>;
    const url = str(r.url, 2000).split(/[?#]/)[0]!.slice(0, CAPS.url);
    if (!url) return [];
    return [{ t: num(r.t), method: str(r.method, 10).toUpperCase() || "GET", url, status: Math.max(0, Math.round(num(r.status))), ms: Math.max(0, Math.round(num(r.ms))) }];
  });
  return out.length ? out : null;
}

/** rrweb events. Playable only with a Meta (4) and a full snapshot (2) in it. */
export function cleanReplay(x: unknown): { events: unknown[]; bytes: number; secs: number } | null {
  if (!Array.isArray(x) || x.length < 2 || x.length > CAPS.replayEvents) return null;
  let meta = false, full = false;
  for (const e of x) {
    if (!e || typeof e !== "object") return null;
    const r = e as Record<string, unknown>;
    if (typeof r.type !== "number" || typeof r.timestamp !== "number") return null;
    if (r.type === 4) meta = true;
    if (r.type === 2) full = true;
  }
  if (!meta || !full) return null;
  const bytes = Buffer.byteLength(JSON.stringify(x));
  if (bytes > CAPS.replayBytes) return null;
  const ts = x.map((e) => (e as { timestamp: number }).timestamp);
  return { events: x, bytes, secs: Math.max(1, Math.round((Math.max(...ts) - Math.min(...ts)) / 1000)) };
}

type Index = { ids: string[] };
export const mediaId = () => `m_${randomBytes(10).toString("hex")}`;

async function put(ws: string, kind: MediaKind, mime: string, data: Media["data"], bytes: number, label?: string): Promise<Attachment> {
  const id = mediaId();
  const at = new Date().toISOString();
  await db().tx(async (t) => {
    await t.put<Media>("media", id, { ws, kind, mime, data, at, bytes });
    const ix = (await t.get<Index>("wsmedia", ws)) ?? { ids: [] };
    ix.ids.push(id);
    await t.put<Index>("wsmedia", ws, ix);
  });
  return { id, kind, bytes, at, ...(label ? { label } : {}) };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Checks and stores what came with a note. Returns the attachments to put on
 * it, and the names of any parts that were left out (too big, wrong shape, or
 * not on the plan), so the caller can say so.
 */
export async function saveCapture(ws: string, raw: RawCapture | null | undefined, opts: { replay: boolean }): Promise<{ attachments: Attachment[]; dropped: string[] }> {
  const attachments: Attachment[] = [];
  const dropped: string[] = [];
  if (!raw || typeof raw !== "object") return { attachments, dropped };

  const shots = [...(raw.screenshot != null ? [raw.screenshot] : []), ...(Array.isArray(raw.screenshots) ? raw.screenshots : [])];
  for (const [i, s] of shots.entries()) {
    if (i >= CAPS.screenshots) { dropped.push("screenshot"); continue; }
    const img = parseImage(s);
    if (!img) { dropped.push("screenshot"); continue; }
    attachments.push(await put(ws, "screenshot", img.mime, img.b64, img.bytes, `${img.w}×${img.h}`));
  }

  if (raw.console != null) {
    const c = cleanConsole(raw.console);
    if (c) {
      const errors = c.filter((e) => e.level === "error").length;
      attachments.push(await put(ws, "console", "application/json", c, Buffer.byteLength(JSON.stringify(c)), errors ? plural(errors, "error") : plural(c.length, "line")));
    } else if (Array.isArray(raw.console) && raw.console.length) dropped.push("console");
  }

  if (raw.network != null) {
    const n = cleanNetwork(raw.network);
    if (n) attachments.push(await put(ws, "network", "application/json", n, Buffer.byteLength(JSON.stringify(n)), plural(n.length, "failed request")));
    else if (Array.isArray(raw.network) && raw.network.length) dropped.push("network");
  }

  if (raw.replay != null) {
    const r = opts.replay ? cleanReplay(raw.replay) : null;
    if (r) attachments.push(await put(ws, "replay", "application/json", r.events, r.bytes, `${r.secs}s`));
    else dropped.push("replay");
  }
  return { attachments, dropped };
}

/** Parts saved for a note that then wasn't filed. */
export async function dropMedia(list: Attachment[]) {
  if (!list.length) return;
  const gone = new Set(list.map((a) => a.id));
  const ws = new Set<string>();
  for (const id of gone) {
    const m = await db().get<Media>("media", id);
    if (m) ws.add(m.ws);
    await db().del("media", id);
  }
  for (const w of ws) await unindex(w, gone);
}

async function unindex(ws: string, gone: Set<string>) {
  await db().tx(async (t) => {
    const ix = await t.get<Index>("wsmedia", ws);
    if (!ix) return;
    const ids = ix.ids.filter((x) => !gone.has(x));
    if (ids.length) await t.put<Index>("wsmedia", ws, { ids });
    else await t.del("wsmedia", ws);
  });
}

/** Stored parts the workspace's notes point to. The demo's shared samples aren't stored, so they never count. */
const referenced = (s: Store | null | undefined) =>
  new Set((s?.feedback ?? []).flatMap((f) => (f.attachments ?? []).map((a) => a.id)).filter((id) => id.startsWith("m_")));

/**
 * Deletes a workspace's stored parts that no note in `keep` uses. With no
 * `keep`, deletes every one (the workspace is going). `old` is the workspace
 * as it was, for parts saved before the index existed.
 */
export async function pruneMedia(ws: string, keep: Store | null, old?: Store | null): Promise<number> {
  const ix = (await db().get<Index>("wsmedia", ws))?.ids ?? [];
  const held = referenced(keep);
  const gone = new Set([...ix, ...referenced(old)].filter((id) => !held.has(id)));
  // Ids only ever reach a workspace through saveCapture(ws), so these are all its own.
  for (const id of gone) await db().del("media", id);
  if (keep) await unindex(ws, gone);
  else await db().del("wsmedia", ws);
  return gone.size;
}

export async function getMedia(id: string): Promise<Media | null> {
  if (!/^m_[a-f0-9]{20}$/.test(id)) return null;
  return db().get<Media>("media", id);
}
