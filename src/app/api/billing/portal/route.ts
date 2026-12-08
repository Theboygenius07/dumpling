import { access } from "@/lib/access";
import { portal } from "@/lib/billing";
import { isAdmin, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";

/** Manage the subscription in Stripe's portal: card, invoices, plan, cancel. */
export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const t = await teamOf(a.ws);
  if (!isAdmin(t, a.user.id)) return Response.json({ message: "Ask one of your team’s admins." }, { status: 403 });
  try {
    return Response.json({ url: await portal(req, t) });
  } catch (e) {
    console.error("[dumpling] portal failed:", e);
    return Response.json({ message: "The billing portal didn’t open. Try again." }, { status: 400 });
  }
}
