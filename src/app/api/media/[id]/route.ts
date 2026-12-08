import { access } from "@/lib/access";
import { getMedia } from "@/lib/media";
import { DEMO_MEDIA } from "@/lib/seed";
import { isDemo } from "@/lib/store";

export const dynamic = "force-dynamic";

// A note's screenshot, logs or replay. Only for people in the workspace the
// note belongs to; never cached anywhere but their own browser.
const PRIVATE = { "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" };
const missing = () => Response.json({ message: "That attachment isn’t here." }, { status: 404 });

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const a = await access(req, "view");
  if (a instanceof Response) return a;
  const { id } = await ctx.params;

  // The demo's sample attachments are the same for every visitor's copy.
  if (id.startsWith("demo_")) {
    const d = DEMO_MEDIA[id];
    if (!d || !isDemo(a.ws)) return missing();
    if (d.href) return new Response(null, { status: 302, headers: { location: new URL(d.href, req.url).toString(), ...PRIVATE } });
    return new Response(JSON.stringify(d.data ?? []), { headers: { "content-type": "application/json; charset=utf-8", ...PRIVATE } });
  }

  const m = await getMedia(id);
  if (!m || m.ws !== a.ws) return missing();
  if (m.kind === "screenshot" && typeof m.data === "string") {
    return new Response(new Uint8Array(Buffer.from(m.data, "base64")), { headers: { "content-type": m.mime, "content-disposition": "inline", ...PRIVATE } });
  }
  return new Response(JSON.stringify(m.data), { headers: { "content-type": "application/json; charset=utf-8", ...PRIVATE } });
}
