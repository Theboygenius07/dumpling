import { access } from "@/lib/access";
import { checkout } from "@/lib/billing";
import type { Interval, PlanId } from "@/lib/plans";
import { DEMO_TEAM, isAdmin, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** Start a subscription: returns the Stripe Checkout page to send the person to. */
export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { plan?: PlanId; interval?: Interval } | null;
  const t = await teamOf(a.ws);
  if (t.id === DEMO_TEAM) return Response.json({ message: "This is the demo. Create your own team to choose a plan." }, { status: 403 });
  if (!isAdmin(t, a.user.id)) return Response.json({ message: "Ask one of your team’s admins to change the plan." }, { status: 403 });
  try {
    const url = await checkout(req, t, b?.plan ?? "team", b?.interval === "year" ? "year" : "month", a.user.email);
    return Response.json({ url });
  } catch (e) {
    console.error("[dumpling] checkout failed:", e);
    return Response.json({ message: (e as Error).message || "Checkout didn’t open. Try again." }, { status: 400 });
  }
}
