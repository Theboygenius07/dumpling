import type { Store, Ticket } from "./types";

/** A ticket as Markdown: what GitHub, Linear and Azure DevOps get, and what "Copy" puts on the clipboard. */
export function ticketMarkdown(s: Pick<Store, "feedback" | "testers" | "cycle">, t: Ticket) {
  const w = t.witnessIds.map((id) => s.feedback.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f);
  const who = (id: string) => s.testers.find((x) => x.id === id);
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
      return `| ${p?.name ?? "unknown"} | ${p?.env.browser ?? "unknown"} | ${p?.env.os ?? "unknown"} | ${p?.env.device ?? "unknown"} | “${f.text.replace(/\|/g, "/").replace(/\n/g, " ")}” |`;
    }),
    "",
    t.notes ? `**Notes:** ${t.notes}` : "",
    "",
    `_From UAT (${s.cycle.name}), ticket ${t.id}. Drafted by Dumpling, approved by ${t.approvedBy}${t.edited.length ? `, who edited: ${t.edited.join(", ")}` : ""}._`,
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
    .replace(/^(\d+)\. /gm, "# ");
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
