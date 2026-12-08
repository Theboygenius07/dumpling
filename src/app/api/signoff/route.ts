import { randomBytes } from "node:crypto";
import { access } from "@/lib/access";
import { appUrl } from "@/lib/billing";
import { db } from "@/lib/docs";
import { notify } from "@/lib/notify";
import { changesSince, readiness, sinceSignoff, snapshotOf, type Snapshot } from "@/lib/readiness";
import { marksOf } from "@/lib/runs";
import { change, now, read, uid } from "@/lib/store";
import type { Signoff } from "@/lib/types";

export const dynamic = "force-dynamic";

// The release decision. Managers sign; developers can read it. Testers can't:
// the report names other testers and every open problem.
//   reportlinks/<ws>  the share link a manager made for people without an account
//   reports/<token>   which workspace a share link opens

type Link = { token: string; ws: string; by: string; at: string };
const DECISIONS: Signoff["decision"][] = ["go", "go-with-risks", "no-go"];
/** "Go with risks" must say which risks were accepted, in more than a word or two. */
const RISK_NOTE_MIN = 12;

const shareUrl = (req: Request, token: string) => `${appUrl(req)}/report/${token}`;

export async function GET(req: Request) {
  const a = await access(req, "ship");
  if (a instanceof Response) return a;
  const s = await read(a.ws);
  if (!s) return Response.json({ message: "No workspace yet." }, { status: 404 });
  const r = readiness(s, await marksOf(a.ws, s));
  const signoffs = [...(s.signoffs ?? [])].sort((x, y) => y.at.localeCompare(x.at));
  const link = a.role === "manager" ? await db().get<Link>("reportlinks", a.ws) : null;
  return Response.json({
    readiness: r,
    signoffs: signoffs.map((x) => ({ ...x, changes: changesSince(x.snapshot as Partial<Snapshot>, r.numbers) })),
    since: sinceSignoff(s, signoffs[0] ?? null),
    canSign: a.role === "manager",
    share: link ? { url: shareUrl(req, link.token), at: link.at } : null,
  });
}

type Body = { decision?: Signoff["decision"]; note?: string; action?: "share" | "unshare" };

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as Body | null;

  if (b?.action === "share") {
    const was = await db().get<Link>("reportlinks", a.ws);
    if (was) return Response.json({ ok: true, share: { url: shareUrl(req, was.token), at: was.at } });
    const link: Link = { token: randomBytes(18).toString("base64url"), ws: a.ws, by: a.user.id, at: now() };
    await db().tx(async (t) => {
      await t.put("reports", link.token, link);
      await t.put("reportlinks", a.ws, link);
    });
    return Response.json({ ok: true, share: { url: shareUrl(req, link.token), at: link.at } });
  }
  if (b?.action === "unshare") {
    const was = await db().get<Link>("reportlinks", a.ws);
    if (was) await db().tx(async (t) => { await t.del("reports", was.token); await t.del("reportlinks", a.ws); });
    return Response.json({ ok: true, share: null });
  }

  const decision = b?.decision;
  const note = (b?.note ?? "").toString().trim().slice(0, 2000);
  if (!decision || !DECISIONS.includes(decision)) return Response.json({ message: "Choose Go, Go with risks or No-go." }, { status: 400 });
  if (note.length < 3) return Response.json({ message: "Add a note: what this decision rests on." }, { status: 400 });

  const out = await change(a.ws, async (s) => {
    // The numbers are worked out here, on the server, at the moment of signing.
    const r = readiness(s, await marksOf(a.ws, s));
    if (decision === "go" && r.call !== "ready")
      return { error: `There ${r.reasons.length === 1 ? "is 1 open risk" : `are ${r.reasons.length} open risks`}. Choose Go with risks and name the ones you accept, or No-go.` };
    if (decision === "go-with-risks" && r.call !== "ready" && note.length < RISK_NOTE_MIN)
      return { error: "Name the risks you’re accepting, so anyone reading this later knows." };
    const so: Signoff = { id: uid("so"), at: now(), by: a.user.id, name: a.user.name, decision, note, snapshot: snapshotOf(r) };
    (s.signoffs ??= []).push(so);
    s.decisions.push({
      id: uid("d"),
      at: so.at,
      by: a.user.name,
      action: "sign-off",
      target: so.id,
      aiSaid: `Readiness: ${r.call}${r.reasons.length ? ` (${r.reasons.join("; ")})` : ""}`,
      humanSaid: `${decision}: ${note}`,
      // A sign-off goes against the evidence when it releases with a blocker open, or holds a release the rules call ready.
      overruled: (decision !== "no-go" && r.call === "not-ready") || (decision === "no-go" && r.call === "ready"),
    });
    return { so };
  });
  if ("error" in out) return Response.json({ message: out.error }, { status: 400 });
  await notify(a.ws, { kind: "signoff", decision, by: a.user.name, note, url: `${appUrl(req)}/signoff` }).catch(() => {});
  return Response.json({ ok: true, signoff: out.so });
}
