import { access } from "@/lib/access";
import { appUrl } from "@/lib/billing";
import { IntegrationError, NAMES, TRACKERS, integrations, placeOf, publicIntegrations, pushTicket, type Target } from "@/lib/integrations";
import { change, now, read } from "@/lib/store";
import { ticketMarkdown } from "@/lib/ticketText";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// A double click must not make two issues: one send per ticket and place at a time.
const sending = new Set<string>();

/** Where tickets can go from this workspace, for the people who can send them. */
export async function GET(req: Request) {
  const a = await access(req, "ship");
  if (a instanceof Response) return a;
  const p = await publicIntegrations(a.ws);
  return Response.json({
    ...Object.fromEntries(TRACKERS.map((t) => [t, placeOf(t, p[t] as Record<string, unknown> | null)])),
    manager: a.role === "manager",
    syncedAt: p.syncedAt,
  });
}

/** Send one ticket to a tracker. Pushing again returns the issue already made, never a duplicate. */
export async function POST(req: Request) {
  const a = await access(req, "ship");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { ticketId?: string; target?: Target } | null;
  const target = b?.target;
  if (!target || !TRACKERS.includes(target)) return Response.json({ message: "Which tracker?" }, { status: 400 });
  const s = await read(a.ws);
  const t = s?.tickets.find((x) => x.id === b?.ticketId);
  if (!s || !t) return Response.json({ message: "That ticket isn’t here." }, { status: 404 });
  if (t.pushed?.[target]) return Response.json({ ok: true, ...t.pushed[target], already: true });
  const cfg = (await integrations(a.ws))[target];
  if (!cfg) return Response.json({ message: `${NAMES[target]} isn’t connected. A manager can connect it in Settings › Integrations.` }, { status: 400 });
  const key = `${a.ws}:${t.id}:${target}`;
  if (sending.has(key)) return Response.json({ message: "Already sending, one moment." }, { status: 409 });
  sending.add(key);
  try {
    const out = await pushTicket(target, cfg, t, ticketMarkdown(s, t, appUrl(req)));
    const pushed = { url: out.url, ref: out.ref, ...(out.state ? { state: out.state } : {}), syncedAt: now() };
    await change(a.ws, (st) => {
      const tt = st.tickets.find((x) => x.id === t.id);
      if (tt) tt.pushed = { ...tt.pushed, [target]: pushed };
    });
    return Response.json({ ok: true, ...pushed });
  } catch (e) {
    return Response.json({ message: e instanceof IntegrationError ? e.message : "That didn’t go through. Try again." }, { status: 502 });
  } finally {
    sending.delete(key);
  }
}
