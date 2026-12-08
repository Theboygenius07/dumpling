import { access } from "@/lib/access";
import { read } from "@/lib/store";
import { LimitError, effectivePlan, limitResponse, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Every decision a person made in this workspace, as a CSV: the audit trail. Business and Enterprise. */
export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const plan = effectivePlan(await teamOf(a.ws));
  if (!plan.auditExport) return limitResponse(new LimitError("Exporting the decision log comes with the Business plan.", { kind: "export", max: 0, plan: plan.id }));
  const s = await read(a.ws);
  if (!s) return Response.json({ message: "Nothing here yet." }, { status: 404 });
  const rows = [["when", "who", "action", "target", "dumpling suggested", "person decided", "overruled"]];
  for (const d of s.decisions) rows.push([d.at, d.by, d.action, d.target, d.aiSaid, d.humanSaid, d.overruled ? "yes" : "no"]);
  const csv = rows.map((r) => r.map(cell).join(",")).join("\n");
  const name = `${s.cycle.product.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-decisions-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}
