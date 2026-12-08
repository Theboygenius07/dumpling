import { access } from "@/lib/access";
import { syncWorkspace } from "@/lib/trackers/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Ask the trackers where each sent ticket is. Opening the tickets page asks at most every 2 minutes; Sync now, every 10 seconds. */
export async function POST(req: Request) {
  const a = await access(req, "ship");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { force?: boolean } | null;
  return Response.json(await syncWorkspace(a.ws, !!b?.force));
}
