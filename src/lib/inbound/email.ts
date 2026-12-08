import type { Incoming } from "../ingest";
import { basicOk, getJson, hmac, isoOf, parseAddress, same, str, stripHtml, type Ctx, type Outcome } from "./common";

// Email forwarded to a source. Three inbound-parse formats are read:
//   Postmark   JSON with From, FromFull, Subject, TextBody, Headers[]
//   Resend     JSON { type: "email.received", data: { email_id, ... } }; the body
//              is fetched from Resend's API, and the request is signed (Svix)
//   SendGrid   multipart/form-data with from, subject, text, html, headers

type Mail = { from?: string; fromName?: string; subject?: string; text?: string; html?: string; messageId?: string; date?: string; to: string[] };

/** Every recipient the message was for: used to route "notes+abc@..." to its source. */
export function recipientsOf(raw: string, form: FormData | null): string[] {
  if (form) {
    const env = (() => { try { return JSON.parse(String(form.get("envelope") ?? "{}")) as { to?: string[] }; } catch { return {}; } })();
    return [...(env.to ?? []), ...String(form.get("to") ?? "").split(",")].map((x) => parseAddress(x).email ?? "").filter(Boolean);
  }
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    if (j.type === "email.received") {
      const d = (j.data ?? {}) as { to?: string[]; received_for?: string[] };
      return [...(d.to ?? []), ...(d.received_for ?? [])].map((x) => parseAddress(x).email ?? "").filter(Boolean);
    }
    const full = (j.ToFull as { Email?: string }[] | undefined)?.map((x) => x.Email ?? "") ?? [];
    return [...full, String(j.OriginalRecipient ?? ""), ...String(j.To ?? "").split(",")].map((x) => parseAddress(x).email ?? "").filter(Boolean);
  } catch {
    return [];
  }
}

/** "notes+abc123@in.example.com" → "abc123". */
export const plusPart = (addr: string) => addr.match(/^[^+@]+\+([a-z0-9]+)@/i)?.[1]?.toLowerCase() ?? null;

function header(raw: string, name: string) {
  return raw.match(new RegExp(`^${name}:\\s*(.+)$`, "im"))?.[1]?.trim();
}

/** Svix, as Resend signs: base64 HMAC-SHA256 of "id.timestamp.body", keyed by the whsec_ secret. */
function svixOk(req: Request, raw: string, secret: string) {
  const id = req.headers.get("svix-id"), ts = req.headers.get("svix-timestamp"), sig = req.headers.get("svix-signature");
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = hmac("sha256", key, `${id}.${ts}.${raw}`, "base64");
  return sig.split(" ").some((s) => same(s.split(",")[1], want));
}

/** Cuts quoted replies, signatures and phone footers; keeps a forwarded message's own words. */
export function cleanBody(text: string): { text: string; from?: string } {
  let t = text.replace(/\r\n/g, "\n");
  const fwd = t.match(/^-{2,}\s*Forwarded message\s*-{2,}\s*$/im) ?? t.match(/^Begin forwarded message:\s*$/im);
  let from: string | undefined;
  if (fwd && fwd.index != null) {
    const rest = t.slice(fwd.index + fwd[0].length).replace(/^\n+/, "");
    const [head, ...body] = rest.split(/\n\s*\n/);
    from = header(head ?? "", "From");
    t = body.join("\n\n");
  }
  const lines: string[] = [];
  for (const line of t.split("\n")) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line) || /^--\s?$/.test(line) || /^(Sent from my|Get Outlook for)/i.test(line.trim())) break;
    if (/^>/.test(line)) continue;
    lines.push(line);
  }
  return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), from };
}

function compose(m: Mail): Incoming | null {
  const body = m.text?.trim() ? m.text : m.html ? stripHtml(m.html) : "";
  const clean = cleanBody(body);
  const subject = (m.subject ?? "").replace(/^\s*((re|fw|fwd|aw)\s*:\s*)+/i, "").trim();
  const text = [subject, clean.text].filter(Boolean).join("\n\n").trim();
  if (text.length < 2) return null;
  const who = clean.from ? parseAddress(clean.from) : { name: m.fromName, email: parseAddress(m.from).email };
  const fromName = who.name ?? (clean.from ? undefined : parseAddress(m.from).name);
  return {
    text,
    name: fromName,
    email: who.email,
    externalId: m.messageId?.replace(/^<|>$/g, ""),
    at: isoOf(m.date),
    provider: "email",
  };
}

export async function email({ req, raw, form, secrets }: Ctx, shared = false): Promise<Outcome> {
  // A shared inbound domain is checked against the operator's secret; a team's own provider against theirs.
  if (shared) {
    const op = process.env.INBOUND_EMAIL_SECRET;
    if (op) {
      const basic = req.headers.get("authorization")?.match(/^Basic\s+(.+)$/i)?.[1];
      const pass = basic ? Buffer.from(basic, "base64").toString("utf8").split(":").slice(1).join(":") : null;
      const ok = (op.startsWith("whsec_") && svixOk(req, raw, op)) || same(new URL(req.url).searchParams.get("token"), op) || same(pass, op);
      if (!ok) return { kind: "deny", message: "Not signed." };
    }
  } else {
    if (secrets.signing && !svixOk(req, raw, secrets.signing)) return { kind: "deny", message: "The signature doesn’t match." };
    if (!basicOk(req, secrets.basic)) return { kind: "deny", message: "Wrong username or password." };
  }

  // SendGrid Inbound Parse.
  if (form) {
    const headers = String(form.get("headers") ?? "");
    const note = compose({
      from: String(form.get("from") ?? ""),
      subject: String(form.get("subject") ?? ""),
      text: String(form.get("text") ?? ""),
      html: String(form.get("html") ?? ""),
      messageId: header(headers, "Message-ID"),
      date: header(headers, "Date"),
      to: [],
    });
    return note ? { kind: "notes", notes: [note] } : { kind: "bad", message: "That email had no words in it." };
  }

  let j: Record<string, unknown>;
  try { j = JSON.parse(raw); } catch { return { kind: "bad", message: "Send the inbound email as JSON or multipart." }; }

  // Resend: the webhook carries only metadata; the words come from its API.
  if (j.type === "email.received") {
    const d = (j.data ?? {}) as { email_id?: string; from?: string; subject?: string; message_id?: string; created_at?: string };
    const apiKey = secrets.apiKey || (shared ? process.env.RESEND_API_KEY : undefined);
    return {
      kind: "later",
      work: async () => {
        let full: { text?: string | null; html?: string | null; headers?: Record<string, string> } = {};
        if (apiKey && d.email_id) {
          full = ((await getJson(`https://api.resend.com/emails/receiving/${encodeURIComponent(d.email_id)}`, { headers: { authorization: `Bearer ${apiKey}` } }).catch(() => ({}))) ?? {}) as typeof full;
        }
        const note = compose({ from: full.headers?.from ?? d.from, subject: d.subject, text: full.text ?? undefined, html: full.html ?? undefined, messageId: d.message_id ?? d.email_id, date: d.created_at, to: [] });
        return note ? [note] : [];
      },
    };
  }

  // Postmark.
  if ("TextBody" in j || "FromFull" in j || "HtmlBody" in j) {
    const hs = (j.Headers as { Name: string; Value: string }[] | undefined) ?? [];
    const full = j.FromFull as { Email?: string; Name?: string } | undefined;
    const note = compose({
      from: full?.Email ?? str(j.From),
      fromName: full?.Name || str(j.FromName) || undefined,
      subject: str(j.Subject),
      text: str(j.StrippedTextReply) || str(j.TextBody),
      html: str(j.HtmlBody),
      messageId: hs.find((h) => /^message-id$/i.test(h.Name))?.Value ?? str(j.MessageID),
      date: str(j.Date),
      to: [],
    });
    return note ? { kind: "notes", notes: [note] } : { kind: "bad", message: "That email had no words in it." };
  }

  return { kind: "bad", message: "That doesn’t look like an inbound email from Postmark, Resend or SendGrid." };
}
