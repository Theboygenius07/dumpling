import type { Incoming } from "../ingest";
import { getJson, hmac, isoOf, same, unescapeHtml, type Ctx, type Outcome, ignored } from "./common";

// A Slack app's Events API. A message in the chosen channel becomes a note, and
// so does any message someone reacts to with :bug: or :dumpling: (the reactions
// are configurable). Every request is checked against the app's signing secret.

type Ev = {
  type: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  app_id?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  channel?: string;
  reaction?: string;
  item?: { type: string; channel: string; ts: string };
};
type Body = { type: string; challenge?: string; team_id?: string; event?: Ev; authorizations?: { user_id?: string }[] };
type Msg = { user?: string; bot_id?: string; text?: string; ts?: string; subtype?: string };

/** Slack's markup to plain words: mentions, channels and links. */
export function slackText(t: string) {
  return unescapeHtml(
    t
      .replace(/<@([A-Z0-9]+)\|([^>]+)>/g, "@$2")
      .replace(/<@([A-Z0-9]+)>/g, "@someone")
      .replace(/<#([A-Z0-9]+)\|([^>]*)>/g, (_m, _id: string, n: string) => `#${n || "channel"}`)
      .replace(/<!(here|channel|everyone)[^>]*>/g, "@$1")
      .replace(/<!subteam\^[A-Z0-9]+\|([^>]+)>/g, "$1")
      .replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, "$2 ($1)")
      .replace(/<(https?:\/\/[^>]+)>/g, "$1")
      .replace(/<mailto:[^|>]+\|([^>]+)>/g, "$1"),
  ).trim();
}

export function verifySlack(req: Request, raw: string, secret: string | undefined): string | null {
  if (!secret) return "Paste the app’s signing secret under Connect first.";
  const ts = req.headers.get("x-slack-request-timestamp");
  const sig = req.headers.get("x-slack-signature");
  if (!ts || !sig) return "Not signed by Slack.";
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return "That request is too old.";
  return same(sig, `v0=${hmac("sha256", secret, `v0:${ts}:${raw}`, "hex")}`) ? null : "The signature doesn’t match.";
}

const api = (token: string, method: string, params: Record<string, string>) =>
  getJson(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` } }).catch(() => ({ ok: false })) as Promise<Record<string, unknown> & { ok: boolean }>;

async function who(token: string | undefined, user: string | undefined) {
  if (!token || !user) return {};
  const r = await api(token, "users.info", { user });
  const u = r.user as { real_name?: string; name?: string; profile?: { email?: string; real_name?: string } } | undefined;
  return { name: u?.profile?.real_name || u?.real_name || u?.name, email: u?.profile?.email };
}

async function permalink(token: string | undefined, channel: string, ts: string) {
  if (token) {
    const r = await api(token, "chat.getPermalink", { channel, message_ts: ts });
    if (r.ok && typeof r.permalink === "string") return r.permalink;
  }
  return `https://slack.com/archives/${channel}/p${ts.replace(".", "")}`;
}

async function fetchMessage(token: string, channel: string, ts: string): Promise<Msg | null> {
  const h = await api(token, "conversations.history", { channel, latest: ts, oldest: ts, inclusive: "true", limit: "1" });
  const hit = (h.messages as Msg[] | undefined)?.find((m) => m.ts === ts);
  if (hit) return hit;
  // A reply inside a thread isn't in the channel's history.
  const r = await api(token, "conversations.replies", { channel, ts, limit: "1" });
  return (r.messages as Msg[] | undefined)?.find((m) => m.ts === ts) ?? null;
}

async function toNote(token: string | undefined, channel: string, m: Msg): Promise<Incoming | null> {
  const text = slackText(m.text ?? "");
  if (text.length < 2 || !m.ts) return null;
  const person = await who(token, m.user);
  return {
    text,
    name: person.name ?? "Slack user",
    email: person.email,
    externalId: `${channel}:${m.ts}`,
    url: await permalink(token, channel, m.ts),
    at: isoOf(Number(m.ts)),
    provider: "slack",
  };
}

export async function slack({ req, raw, src, secrets }: Ctx): Promise<Outcome> {
  let b: Body;
  try { b = JSON.parse(raw); } catch { return { kind: "bad", message: "Send JSON." }; }
  // Slack checks the Request URL while the app is being made, before its signing
  // secret can be pasted here. Echoing the challenge files nothing, so that one
  // request is answered unsigned until a secret is saved.
  if (b.type === "url_verification" && !secrets.signing) return { kind: "reply", res: Response.json({ challenge: b.challenge }), save: true };
  const bad = verifySlack(req, raw, secrets.signing);
  if (bad) return { kind: "deny", message: bad };
  if (b.type === "url_verification") return { kind: "reply", res: Response.json({ challenge: b.challenge }), save: true };
  if (b.type !== "event_callback" || !b.event) return ignored("not an event");
  const ev = b.event;
  const self = b.authorizations?.[0]?.user_id;
  const token = secrets.token;

  if (ev.type === "message") {
    // Only people's own top-level messages in the chosen channel: never bots, edits or replies.
    const channel = src.config?.channel?.trim();
    if (!channel || ev.channel !== channel) return ignored("another channel");
    if (ev.bot_id || ev.app_id || (self && ev.user === self)) return ignored("a bot");
    if (ev.subtype && ev.subtype !== "file_share" && ev.subtype !== "thread_broadcast") return ignored(ev.subtype);
    if (ev.thread_ts && ev.thread_ts !== ev.ts) return ignored("a thread reply");
    const msg: Msg = { user: ev.user, text: ev.text, ts: ev.ts };
    return { kind: "later", work: async () => [await toNote(token, ev.channel!, msg)].filter((n): n is Incoming => !!n) };
  }

  if (ev.type === "reaction_added") {
    const wanted = (src.config?.reactions || "bug,dumpling").split(",").map((x) => x.trim().replace(/:/g, "")).filter(Boolean);
    const r = (ev.reaction ?? "").split("::")[0]!;
    if (!wanted.includes(r)) return ignored("another reaction");
    if (ev.item?.type !== "message") return ignored("not a message");
    if (!token) return ignored("no bot token to read the message");
    const { channel, ts } = ev.item;
    return {
      kind: "later",
      work: async () => {
        const m = await fetchMessage(token, channel, ts);
        if (!m || m.bot_id || (self && m.user === self)) return [];
        const n = await toNote(token, channel, m);
        return n ? [n] : [];
      },
    };
  }

  return ignored(ev.type);
}
