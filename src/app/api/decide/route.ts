import { decide, Refused, type Action } from "@/lib/decide";
import { access } from "@/lib/access";
import { withAi } from "@/lib/aigate";
import { notifyLater } from "@/lib/notify";
import { change } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const body = (await req.json().catch(() => null)) as Action | Action[] | null;
  // One decision per request, by construction: there is no batch form.
  if (!body || Array.isArray(body) || typeof body !== "object") return Response.json({ message: "One decision at a time." }, { status: 400 });
  try {
    const result = await withAi(a.ws, () => change(a.ws, async (s) => {
      const id = await decide(s, body);
      const t = body.action === "create-ticket" ? s.tickets.find((x) => x.id === id) : null;
      if (t) notifyLater(a.ws, { kind: "ticket", ticketId: t.id, title: t.title, severity: t.severity });
      return id;
    }));
    return Response.json({ ok: true, result });
  } catch (e) {
    const msg = e instanceof Refused ? e.message : "That didn’t go through. Try again.";
    if (!(e instanceof Refused)) console.error("[dumpling] decide failed:", e);
    return Response.json({ message: msg }, { status: 409 });
  }
}
