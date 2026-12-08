import type { Incoming } from "../ingest";
import { hmac, isoOf, pick, same, str, type Ctx, type Outcome } from "./common";
import { FIELDS, type Field } from "./shared";

// Any JSON, from Zapier, Make, n8n or your own server. A manager maps which
// field holds the note; the rest is optional. Signed with HMAC-SHA256 when a
// secret has been generated: X-Dumpling-Signature: sha256=<hex of the raw body>.

/** Where a field is looked for when the manager hasn't mapped it. */
const GUESS: Partial<Record<Field, string[]>> = {
  text: ["text", "message", "feedback", "body", "comment", "description", "content", "note"],
  name: ["name", "user.name", "author.name", "customer.name"],
  email: ["email", "user.email", "author.email", "customer.email"],
  kind: ["kind", "type", "category"],
  page: ["page", "path"],
  rating: ["rating", "score"],
  externalId: ["id", "externalId"],
};

export function mappingOf(config: Record<string, string> | undefined): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  for (const f of FIELDS) {
    const v = config?.[`map.${f}`];
    if (v) out[f] = v;
  }
  return out;
}

/** One payload object to a note, by the mapping. Exported for the "Send a test" preview. */
export function mapOne(obj: unknown, map: Partial<Record<Field, string>>): { note: Incoming | null; used: Partial<Record<Field, string>> } {
  const used: Partial<Record<Field, string>> = {};
  const get = (f: Field) => {
    const paths = map[f] ? [map[f]!] : GUESS[f] ?? [];
    for (const p of paths) {
      const v = pick(obj, p);
      if (v != null && v !== "") {
        used[f] = p;
        return v;
      }
    }
    return undefined;
  };
  const text = str(get("text"))?.trim();
  if (!text) return { note: null, used };
  const rating = Number(get("rating"));
  const note: Incoming = {
    text,
    name: str(get("name")),
    email: str(get("email")),
    kind: str(get("kind")),
    page: str(get("page")) ?? null,
    rating: Number.isFinite(rating) && get("rating") != null ? rating : null,
    url: str(get("url")),
    externalId: str(get("externalId")),
    at: isoOf(get("at")),
    provider: "webhook",
  };
  return { note, used };
}

export function parseBody(raw: string, type: string): unknown {
  if (/application\/x-www-form-urlencoded/i.test(type)) return Object.fromEntries(new URLSearchParams(raw));
  return JSON.parse(raw);
}

export async function webhook({ req, raw, src, secrets }: Ctx): Promise<Outcome> {
  if (secrets.signing) {
    const got = req.headers.get("x-dumpling-signature")?.replace(/^sha256=/i, "");
    if (!same(got, hmac("sha256", secrets.signing, raw, "hex"))) return { kind: "deny", message: "The signature doesn’t match. Sign the raw body with this source’s secret." };
  }
  let body: unknown;
  try { body = parseBody(raw, req.headers.get("content-type") ?? ""); }
  catch { return { kind: "bad", message: "Send JSON." }; }
  const items = Array.isArray(body) ? body.slice(0, 50) : [body];
  const map = mappingOf(src.config);
  const notes = items.map((x) => mapOne(x, map).note).filter((n): n is Incoming => !!n);
  if (!notes.length) return { kind: "bad", message: `No note text found${map.text ? ` at “${map.text}”` : ""}. Map the field that holds it under Connect.` };
  return { kind: "notes", notes };
}
