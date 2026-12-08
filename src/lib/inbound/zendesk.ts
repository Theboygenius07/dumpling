import type { Incoming } from "../ingest";
import { basicOk, hmac, isoOf, same, str, type Ctx, type Outcome } from "./common";

// A Zendesk webhook, called by a trigger whose body is ZENDESK_BODY (see shared).
// The key in the URL is enough; a signing secret or basic auth can be added:
// X-Zendesk-Webhook-Signature = base64 HMAC-SHA256 of (timestamp + raw body).

export async function zendesk({ req, raw, secrets }: Ctx): Promise<Outcome> {
  if (secrets.signing) {
    const ts = req.headers.get("x-zendesk-webhook-signature-timestamp") ?? "";
    const got = req.headers.get("x-zendesk-webhook-signature");
    if (!same(got, hmac("sha256", secrets.signing, ts + raw, "base64"))) return { kind: "deny", message: "The signature doesn’t match." };
  }
  if (!basicOk(req, secrets.basic)) return { kind: "deny", message: "Wrong username or password." };
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw); } catch { return { kind: "bad", message: "Set the trigger’s request format to JSON and paste the body from Connect." }; }
  // Our template is flat; a hand-made one may nest it under "ticket".
  const t = (typeof j.ticket === "object" && j.ticket ? j.ticket : j) as Record<string, unknown>;
  const subject = str(t.subject ?? t.title)?.trim() ?? "";
  const description = str(t.description ?? t.comment ?? t.latest_comment)?.trim() ?? "";
  const text = [subject, description && description !== subject ? description : ""].filter(Boolean).join("\n\n");
  if (text.length < 2) return { kind: "bad", message: "No subject or description in that ticket." };
  const link = str(t.url ?? t.link);
  const requester = (typeof t.requester === "object" && t.requester ? t.requester : {}) as Record<string, unknown>;
  const note: Incoming = {
    text,
    name: str(t.requester_name ?? requester.name),
    email: str(t.requester_email ?? requester.email),
    externalId: str(t.id),
    url: link ? (/^https?:\/\//.test(link) ? link : `https://${link}`) : undefined,
    at: isoOf(t.created_at),
    provider: "zendesk",
  };
  return { kind: "later", work: async () => [note] };
}
