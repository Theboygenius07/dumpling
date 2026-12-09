import { after } from "next/server";
import { postSlack, slackOf } from "./integrations";
import { read } from "./store";
import { effectivePlan, teamOf } from "./teams";

// Tells a team's chat about the moments that matter: a ticket made, a fix to
// retest, a fix confirmed or reopened, a release signed off. Callers only
// describe what happened; this decides whether the team asked to hear it.

export type Moment =
  | { kind: "ticket"; ticketId: string; title: string; severity: string; url?: string }
  | { kind: "fixed"; ticketId: string; title: string; asked: number }
  | { kind: "verified"; ticketId: string; title: string; by: number; who?: string }
  | { kind: "reopened"; ticketId: string; title: string; who: string; note?: string; how?: "tester" | "manager" | "tracker" }
  | { kind: "signoff"; decision: "go" | "go-with-risks" | "no-go"; by: string; note: string; url?: string };

const DECISION = { go: "Go", "go-with-risks": "Go with risks", "no-go": "No-go" } as const;
const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;

/** The message, in plain words. Slack turns bare links into links; nothing else needs formatting. */
export function words(m: Moment, product: string, app: string | null): string {
  const link = (id: string) => (app ? `\n${app}/tickets?id=${encodeURIComponent(id)}` : "");
  switch (m.kind) {
    case "ticket":
      return `New ticket in ${product}: ${m.ticketId}, “${m.title}” (${m.severity}).${m.url ? `\n${m.url}` : link(m.ticketId)}`;
    case "fixed":
      return `${m.ticketId} is fixed: “${m.title}”. ${m.asked ? `Asked ${n(m.asked, "tester", "testers")} who saw it to check again.` : "Nobody who saw it can be asked, so a manager decides."}${link(m.ticketId)}`;
    case "verified":
      return `${m.ticketId} “${m.title}” is verified: ${m.by ? `${n(m.by, "tester", "testers")} confirmed the fix` : `marked verified by ${m.who ?? "a manager"}`}.${link(m.ticketId)}`;
    case "reopened": {
      const why = m.how === "tracker" ? `reopened in ${m.who}` : m.how === "manager" ? `by ${m.who}` : `still broken for ${m.who}`;
      return `${m.ticketId} “${m.title}” is reopened: ${why}.${m.note ? `\nThey said: “${m.note}”` : ""}${link(m.ticketId)}`;
    }
    case "signoff":
      return `${product} sign-off: ${DECISION[m.decision]}, by ${m.by}.${m.note ? ` “${m.note}”` : ""}${m.url ? `\n${m.url}` : ""}`;
  }
}

/** Never throws and never blocks the caller for long: a chat being down must not stop the work. */
export async function notify(ws: string, m: Moment): Promise<void> {
  try {
    const slack = await slackOf(ws);
    if (!slack || slack.moments[m.kind] === false) return;
    // Slack alerts come with Team and up; a team that moved to Free keeps its settings but stops getting them.
    const team = await teamOf(ws).catch(() => null);
    if (team && !effectivePlan(team).integrations) return;
    const product = (await read(ws))?.cycle.product ?? "Dumpling";
    await postSlack(slack.url, words(m, product, process.env.APP_URL?.replace(/\/$/, "") || null));
  } catch {
    // Nothing to do: the work is saved; only the chat message is lost.
  }
}

/** Notify once the response has gone, so nobody waits on Slack. Outside a request it simply runs. */
export function notifyLater(ws: string, m: Moment) {
  const run = () => notify(ws, m);
  try {
    after(run);
  } catch {
    void run();
  }
}
