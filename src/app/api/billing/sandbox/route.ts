import { access } from "@/lib/access";
import { billingMode, sandboxChange } from "@/lib/billing";
import { isAdmin, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** Sandbox only (no Stripe keys, not live): stands in for the Stripe portal. */
export async function POST(req: Request) {
  if (billingMode() !== "sandbox") return Response.json({ message: "Not available." }, { status: 404 });
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const t = await teamOf(a.ws);
  if (!isAdmin(t, a.user.id)) return Response.json({ message: "Ask one of your team’s admins." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { action?: "cancel" | "resume" | "downgrade" | "fail" | "pay" } | null;
  if (!b?.action) return Response.json({ message: "Nothing to do." }, { status: 400 });
  await sandboxChange(t, b.action);
  return Response.json({ ok: true });
}
