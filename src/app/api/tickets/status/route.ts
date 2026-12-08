import { access } from "@/lib/access";
import { change } from "@/lib/store";
import { stamp } from "@/lib/triage";
import { STATUS_WORDS, runLater, setStatus, type Effect, type Status } from "@/lib/trackers/status";

export const dynamic = "force-dynamic";

// Who may move a ticket where. Developers say when work starts and when it's
// fixed; only a manager says it's verified without the testers, or reopens it.
const DEV: Status[] = ["open", "in-progress", "fixed"];
const MANAGER: Status[] = [...DEV, "verified", "reopened"];

export async function POST(req: Request) {
  const a = await access(req, "ship");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { ticketId?: string; to?: Status } | null;
  const to = b?.to;
  if (!to || !(a.role === "manager" ? MANAGER : DEV).includes(to)) return Response.json({ message: a.role === "manager" ? "That isn’t a status." : "A manager decides that one." }, { status: 403 });
  try {
    let fx: Effect[] = [];
    const s = await change(a.ws, (st) => {
      const t = st.tickets.find((x) => x.id === b?.ticketId);
      if (!t) throw new Error("gone");
      const was = t.status;
      fx = setStatus(st, t, to, a.user.name, "dumpling") ?? [];
      // A person deciding instead of the testers is a decision, and goes in the log.
      if (to === "verified" && fx.length) {
        const r = Object.values(t.retest?.results ?? {});
        stamp(st, { action: "retest", target: t.id, aiSaid: `${r.filter((x) => x.ok).length} of ${r.length} confirmed`, humanSaid: `verified by ${a.user.name}`, overruled: r.some((x) => !x.ok) });
      }
      if (to === "reopened" && fx.length) stamp(st, { action: "reopen", target: t.id, aiSaid: STATUS_WORDS[was], humanSaid: `reopened by ${a.user.name}`, overruled: false });
      return st;
    });
    runLater(a.ws, s, fx);
    return Response.json({ ok: true, status: to });
  } catch {
    return Response.json({ message: "That ticket isn’t here." }, { status: 404 });
  }
}
