import type { Attachment, Feedback, Message, Store, Ticket } from "./types";

/** Each answer someone gave on a note, with the question it answered. Retest questions and answers are left out. */
export function followUps(f: Pick<Feedback, "messages">): { q: Message | null; a: Message }[] {
  const out: { q: Message | null; a: Message }[] = [];
  let q: Message | null = null;
  for (const m of f.messages) {
    if (m.retest) continue;
    if (m.question) { q = m; continue; }
    if (m.from === "tester") { out.push({ q, a: m }); q = null; }
  }
  return out;
}

const KIND_WORDS: Record<Attachment["kind"], string> = { screenshot: "Screenshot", console: "Console", network: "Network", replay: "Replay" };

/** "Console, 3 errors" */
export const attachmentWords = (a: Attachment) => `${KIND_WORDS[a.kind]}${a.label ? `, ${a.label}` : ""}`;

/** Where an attachment opens in Dumpling. A replay plays on the ticket's page; the rest open as they are. */
export const attachmentUrl = (base: string, a: Attachment, ticketId: string) =>
  a.kind === "replay" ? `${base}/tickets?id=${encodeURIComponent(ticketId)}` : `${base}/api/media/${encodeURIComponent(a.id)}`;

/**
 * A ticket as Markdown: what GitHub, Linear and Azure DevOps get, and what "Copy" puts on the clipboard.
 * `base` is the app's own address, so links to screenshots, logs and replays open in Dumpling.
 */
export function ticketMarkdown(s: Pick<Store, "feedback" | "testers" | "cycle" | "manager">, t: Ticket, base = "") {
  const w = t.witnessIds.map((id) => s.feedback.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f);
  const who = (id: string) => s.testers.find((x) => x.id === id);
  const name = (f: Feedback) => who(f.testerId)?.name ?? "unknown";
  const cell = (x: string) => x.replace(/\|/g, "/").replace(/\n/g, " ");
  const asker = (m: Message) => (m.from === "manager" ? s.manager.split(" (")[0] || "The UAT manager" : "Dumpling");
  const answers = w.flatMap((f) => followUps(f).map((x) => ({ f, ...x })));
  const files = w.filter((f) => f.attachments?.length);
  return [
    `**Severity:** ${t.severity} · ${t.severityWhy}`,
    "",
    "### Steps to reproduce",
    ...t.steps.map((x, i) => `${i + 1}. ${x}`),
    "",
    `**Expected:** ${t.expected}`,
    `**Actual:** ${t.actual}`,
    "",
    `### Seen by ${w.length} ${w.length === 1 ? "tester" : "testers"}`,
    "| Tester | Browser | OS | Device | Their words |",
    "|---|---|---|---|---|",
    ...w.map((f) => {
      const p = who(f.testerId);
      return `| ${cell(p?.name ?? "unknown")} | ${cell(p?.env.browser ?? "unknown")} | ${cell(p?.env.os ?? "unknown")} | ${cell(p?.env.device ?? "unknown")} | “${cell(f.text)}” |`;
    }),
    ...(answers.length
      ? ["", "### Follow-up answers", ...answers.map(({ f, q, a }) => `- ${q ? `${asker(q)} asked ${name(f)}: “${cell(q.text)}” ` : ""}${name(f)}${q ? " answered" : " added"}: “${cell(a.text)}”`)]
      : []),
    ...(files.length
      ? [
          "",
          "### Attachments",
          "Open these while signed in to Dumpling.",
          ...files.map((f) => `- ${name(f)}: ${f.attachments!.map((a) => `[${attachmentWords(a)}](${attachmentUrl(base, a, t.id)})`).join(" · ")}`),
        ]
      : []),
    "",
    t.notes ? `**Notes:** ${t.notes}` : "",
    "",
    `_From UAT (${s.cycle.name}), ticket ${t.id}. Drafted by Dumpling, approved by ${t.approvedBy}${t.edited.length ? `, who edited: ${t.edited.join(", ")}` : ""}._`,
    ...(base ? [`[Open ${t.id} in Dumpling](${base}/tickets?id=${encodeURIComponent(t.id)})`] : []),
  ].join("\n");
}

/** Jira's wiki markup, from the same Markdown. */
export function toJira(md: string) {
  return md
    .replace(/^### (.*)$/gm, "h3. $1")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^_(.*)_$/gm, "_$1_")
    .replace(/^\|---.*\|$/gm, "")
    .replace(/^\| Tester \|.*$/gm, "|| Tester || Browser || OS || Device || Their words ||")
    .replace(/^(\d+)\. /gm, "# ")
    .replace(/^- /gm, "* ")
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "[$1|$2]");
}

/** Shortens text for a title or summary: the first sentence if it fits, otherwise cut at a word with an ellipsis. */
export function clip(text: string, max: number) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const first = t.match(/^.+?[.!?](?=\s|$)/)?.[0];
  if (first && first.length <= max && first.length >= 20) return first.replace(/[.!]$/, "");
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,;:.!?-]+$/, "")}…`;
}
