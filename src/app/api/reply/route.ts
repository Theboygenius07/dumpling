import { Refused, testerReplies } from "@/lib/decide";
import { access, testerFor } from "@/lib/access";
import { chargeNote, withAi } from "@/lib/aigate";
import { change } from "@/lib/store";
import { RetestError, retestAnswer, runLater, type Effect } from "@/lib/trackers/status";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Body = { feedbackId?: string; text?: string; retest?: boolean; ok?: boolean; note?: string };

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b?.feedbackId) return Response.json({ message: "Say a few words first." }, { status: 400 });
  const a = await access(req, "test");
  if (a instanceof Response) return a;

  // "Can you check it again?": a yes or no about a fix, not a new note to read.
  if (b.retest) {
    if (typeof b.ok !== "boolean") return Response.json({ message: "Fixed, or still broken?" }, { status: 400 });
    try {
      let fx: Effect[] = [];
      const s = await change(a.ws, (st) => {
        const f = st.feedback.find((x) => x.id === b.feedbackId);
        if (!f || testerFor(st, a, req, f.testerId, false) !== f.testerId) throw new RetestError("That note isn’t yours to answer.");
        fx = retestAnswer(st, f, b.ok!, b.note ?? "");
        return st;
      });
      runLater(a.ws, s, fx);
      return Response.json({ ok: true });
    } catch (e) {
      return Response.json({ message: e instanceof RetestError ? e.message : "That didn’t send. Try again." }, { status: 409 });
    }
  }

  if (!b.text?.trim()) return Response.json({ message: "Say a few words first." }, { status: 400 });
  try {
    let by: "model" | "rules" | undefined;
    await withAi(a.ws, () => change(a.ws, async (s) => {
      // Only the person who wrote the note answers questions about it.
      const f = s.feedback.find((x) => x.id === b.feedbackId);
      if (!f || testerFor(s, a, req, f.testerId, false) !== f.testerId) throw new Refused("That note isn’t yours to answer.");
      const id = await testerReplies(s, b.feedbackId!, b.text!);
      by = s.feedback.find((x) => x.id === id)?.analysis?.by;
      return id;
    }));
    await chargeNote(a.ws, by);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ message: e instanceof Refused ? e.message : "That didn’t send. Try again." }, { status: 409 });
  }
}
