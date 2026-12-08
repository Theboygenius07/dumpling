import { access, testerFor } from "@/lib/access";
import { marksOf, recordRun } from "@/lib/runs";
import { change, read } from "@/lib/store";
import type { Verdict } from "@/lib/types";

export const dynamic = "force-dynamic";

// "It worked", pressed on a step without a note. Notes record their own result;
// this keeps the passes, so the sign-off page can count what was actually run.
type Body = { testerId?: string; scriptId?: string; stepId?: string; verdict?: Verdict };

export async function POST(req: Request) {
  const a = await access(req, "test");
  if (a instanceof Response) return a;
  const b = ((await req.json().catch(() => null)) as Body | null) ?? {};
  const verdict: Verdict = (["worked", "failed", "off", "idea"] as const).includes(b.verdict as Verdict) ? (b.verdict as Verdict) : "worked";
  const out = await change(a.ws, (s) => {
    const sc = s.scripts.find((x) => x.id === b.scriptId);
    if (!sc?.steps.some((st) => st.id === b.stepId)) return null;
    return { s, testerId: testerFor(s, a, req, b.testerId)! };
  });
  if (!out) return Response.json({ message: "That step isn’t in this workspace’s scripts." }, { status: 400 });
  await recordRun(a.ws, out.s, out.testerId, b.stepId!, verdict);
  return Response.json({ ok: true });
}

/** A tester's own passes, so "It worked" survives a reload of the runner. */
export async function GET(req: Request) {
  const a = await access(req, "test");
  if (a instanceof Response) return a;
  const s = await read(a.ws);
  if (!s) return Response.json({ marks: {} });
  const me = testerFor(s, a, req, new URL(req.url).searchParams.get("testerId"), false);
  const all = await marksOf(a.ws, s);
  return Response.json({ testerId: me, marks: me ? all[me] ?? {} : {} });
}
