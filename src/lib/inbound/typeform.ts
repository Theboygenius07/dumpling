import type { Incoming } from "../ingest";
import { hmac, ignored, isoOf, same, type Ctx, type Outcome } from "./common";

// Typeform's form_response webhook. A manager picks which question is the note;
// unpicked, the first long text answer is. Signed with the secret set on the
// webhook: Typeform-Signature: sha256=<base64 HMAC of the raw body>.

type Answer = {
  type: string;
  field: { id: string; ref?: string; type?: string; title?: string };
  text?: string;
  email?: string;
  number?: number;
  boolean?: boolean;
  date?: string;
  url?: string;
  phone_number?: string;
  choice?: { label?: string; other?: string };
  choices?: { labels?: string[]; other?: string };
};
type Field = { id: string; ref?: string; title?: string; type?: string };
type Body = {
  event_id?: string;
  event_type?: string;
  form_response?: {
    form_id?: string;
    token?: string;
    submitted_at?: string;
    hidden?: Record<string, string>;
    definition?: { fields?: Field[] };
    answers?: Answer[];
  };
};

export const answerText = (a: Answer): string | undefined =>
  a.text ?? a.email ?? (a.number != null ? String(a.number) : undefined) ?? (a.boolean != null ? (a.boolean ? "Yes" : "No") : undefined) ?? a.choice?.label ?? a.choice?.other ?? a.choices?.labels?.join(", ") ?? a.date ?? a.url ?? a.phone_number;

/** The questions a form has, from a payload: for the field pickers. */
export function fieldsOf(raw: string): { ref: string; title: string; type: string }[] {
  try {
    const b = JSON.parse(raw) as Body;
    return (b.form_response?.definition?.fields ?? []).map((f) => ({ ref: f.ref ?? f.id, title: f.title ?? f.ref ?? f.id, type: f.type ?? "" }));
  } catch {
    return [];
  }
}

export async function typeform({ req, raw, src, secrets }: Ctx): Promise<Outcome> {
  if (!secrets.signing) return { kind: "deny", message: "Set a secret on the webhook and save it under Connect first." };
  const got = req.headers.get("typeform-signature")?.replace(/^sha256=/i, "");
  if (!same(got, hmac("sha256", secrets.signing, raw, "base64"))) return { kind: "deny", message: "The signature doesn’t match." };
  let b: Body;
  try { b = JSON.parse(raw); } catch { return { kind: "bad", message: "Send JSON." }; }
  if (b.event_type !== "form_response" || !b.form_response) return ignored(b.event_type ?? "not a response");
  const fr = b.form_response;
  const answers = fr.answers ?? [];
  const byRef = (ref?: string) => (ref ? answers.find((a) => a.field.ref === ref || a.field.id === ref) : undefined);
  const c = src.config ?? {};
  const main = byRef(c.textRef) ?? answers.find((a) => a.field.type === "long_text") ?? answers.find((a) => a.field.type === "short_text") ?? answers.find((a) => a.type === "text");
  const mail = byRef(c.emailRef) ?? answers.find((a) => a.type === "email");
  const rate = byRef(c.ratingRef) ?? answers.find((a) => ["rating", "opinion_scale", "nps"].includes(a.field.type ?? ""));
  const name = byRef(c.nameRef);
  const fields = new Map((fr.definition?.fields ?? []).map((f) => [f.id, f.title ?? f.ref ?? ""]));
  // The other answers go underneath, so the note keeps its context.
  const rest = answers
    .filter((a) => a !== main && a !== mail && a !== name && a !== rate)
    .slice(0, 6)
    .map((a) => `${fields.get(a.field.id) || a.field.ref || "Answer"}: ${answerText(a) ?? ""}`.trim());
  const text = [main ? answerText(main) : "", rest.join("\n")].filter(Boolean).join("\n\n").trim();
  if (text.length < 2) return ignored("no words");
  const note: Incoming = {
    text,
    name: (name && answerText(name)) || fr.hidden?.name,
    email: mail?.email ?? fr.hidden?.email,
    rating: rate?.number ?? null,
    externalId: fr.token ?? b.event_id,
    url: fr.form_id ? `https://admin.typeform.com/form/${fr.form_id}/results#responses` : undefined,
    at: isoOf(fr.submitted_at),
    provider: "typeform",
  };
  return { kind: "later", work: async () => [note] };
}
