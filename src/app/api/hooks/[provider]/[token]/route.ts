import { IMPL, NAMES, TRACKERS, hookSecret, hookWorkspace, integrations, markEvent } from "@/lib/integrations";
import { applyHook } from "@/lib/trackers/sync";
import type { Tracker } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Where GitHub, Jira, Linear and Azure DevOps tell us an issue moved. The
// token in the address says which workspace; the signature (or basic
// authentication) says it really came from the tracker they connected.

type Ctx = { params: Promise<{ provider: string; token: string }> };

export async function GET() {
  return Response.json({ message: "Dumpling’s webhook. Trackers send events here with POST." });
}

export async function POST(req: Request, ctx: Ctx) {
  const { provider, token } = await ctx.params;
  const target = provider as Tracker;
  if (!TRACKERS.includes(target)) return Response.json({ message: "Unknown tracker." }, { status: 404 });
  const ws = await hookWorkspace(token);
  if (!ws) return Response.json({ message: "That webhook address isn’t connected to Dumpling." }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ message: "Too large." }, { status: 413 });
  const secret = await hookSecret(ws, target);
  if (target === "linear" && !secret) return Response.json({ message: "Add Linear’s signing secret in Dumpling first." }, { status: 401 });
  if (!secret || !IMPL[target].verify(raw, req.headers, secret)) return Response.json({ message: "The signature doesn’t match." }, { status: 401 });
  await markEvent(ws, target);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return Response.json({ message: "Expected JSON." }, { status: 400 }); }
  const cfg = (await integrations(ws))[target];
  if (!cfg) return Response.json({ ok: true, ignored: `${NAMES[target]} isn’t connected in Dumpling.` }, { status: 202 });
  const ev = await IMPL[target].parse(body, req.headers, cfg);
  if (!ev) return Response.json({ ok: true, ignored: "Not an issue status change." });
  const moved = await applyHook(ws, target, ev);
  return Response.json({ ok: true, moved });
}
