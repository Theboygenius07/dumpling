import { db } from "./docs";
import type { Marks } from "./readiness";
import type { Store, Verdict } from "./types";

// Passes a tester pressed without writing a note ("It worked"). A note already
// records its own result; a pass has nothing to file, so it is kept here,
// beside the workspace, for the sign-off page's coverage.
//   runs/<ws>  { since: the cycle's start when written, marks: tester -> step -> result }
// A demo reset moves the cycle's start, which retires the old marks with it.

type Doc = { since: string; marks: Marks };

export async function marksOf(ws: string, s: Store): Promise<Marks> {
  const d = await db().get<Doc>("runs", ws);
  return d && d.since === s.cycle.startedAt ? d.marks : {};
}

export async function recordRun(ws: string, s: Store, testerId: string, stepId: string, v: Verdict) {
  await db().tx(async (t) => {
    const was = await t.get<Doc>("runs", ws);
    const d: Doc = was && was.since === s.cycle.startedAt ? was : { since: s.cycle.startedAt, marks: {} };
    (d.marks[testerId] ??= {})[stepId] = { v, at: new Date().toISOString() };
    await t.put("runs", ws, d);
  });
}
