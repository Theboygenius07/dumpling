import type { Incoming } from "../ingest";
import { hmac, ignored, isoOf, same, stripHtml, type Ctx, type Outcome } from "./common";

// Intercom webhooks. Either every new conversation a customer starts
// (conversation.user.created), or only conversations a teammate tags, "bug" by
// default (conversation_part.tag.created). Signed with the app's client secret:
// X-Hub-Signature: sha1=<hex HMAC of the raw body>.

type Author = { type?: string; id?: string; name?: string | null; email?: string | null };
type Conversation = {
  type: string;
  id: string;
  created_at?: number;
  title?: string | null;
  source?: { body?: string; subject?: string; author?: Author; url?: string | null };
  tags?: { tags?: { name: string }[] };
  tags_added?: { tags?: { name: string }[] };
  contacts?: { contacts?: Author[] };
};
type Body = { type?: string; topic?: string; app_id?: string; id?: string; data?: { item?: Conversation } };

export async function intercom({ req, raw, src, secrets }: Ctx): Promise<Outcome> {
  if (!secrets.signing) return { kind: "deny", message: "Paste the app’s client secret under Connect first." };
  const got = req.headers.get("x-hub-signature")?.replace(/^sha1=/i, "");
  if (!same(got, hmac("sha1", secrets.signing, raw, "hex"))) return { kind: "deny", message: "The signature doesn’t match." };
  let b: Body;
  try { b = JSON.parse(raw); } catch { return { kind: "bad", message: "Send JSON." }; }
  if (b.topic === "ping") return ignored("ping");
  const item = b.data?.item;
  if (item?.type !== "conversation") return ignored("not a conversation");

  const when = src.config?.when === "all" ? "all" : "tagged";
  const tag = (src.config?.tag || "bug").trim().toLowerCase();
  const tags = [...(item.tags?.tags ?? []), ...(item.tags_added?.tags ?? [])].map((t) => t.name.toLowerCase());
  if (b.topic === "conversation.user.created") {
    if (when !== "all") return ignored("only tagged conversations");
  } else if (b.topic?.includes("tag")) {
    if (!tags.includes(tag)) return ignored(`not tagged ${tag}`);
  } else return ignored(b.topic ?? "no topic");

  const body = stripHtml(item.source?.body ?? "");
  const subject = stripHtml(item.source?.subject ?? item.title ?? "");
  const text = [subject, body].filter(Boolean).join("\n\n").trim();
  if (text.length < 2) return ignored("no words");
  const author = item.source?.author?.type === "admin" ? item.contacts?.contacts?.[0] : item.source?.author ?? item.contacts?.contacts?.[0];
  const note: Incoming = {
    text,
    name: author?.name ?? undefined,
    email: author?.email ?? undefined,
    page: item.source?.url ?? null,
    externalId: item.id,
    url: b.app_id ? `https://app.intercom.com/a/apps/${b.app_id}/inbox/inbox/conversation/${item.id}` : undefined,
    at: isoOf(item.created_at),
    provider: "intercom",
  };
  return { kind: "later", work: async () => [note] };
}
