import { access } from "@/lib/access";
import { workspacesOf } from "@/lib/auth";
import { WS_COOKIE, change, isDemo, read, wsCookie } from "@/lib/store";
import { deleteWorkspace } from "@/lib/wsdelete";

export const dynamic = "force-dynamic";

/** The workspace's product: what Dumpling tells the model it is testing, and how tickets are numbered. */
export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { product?: string; productAbout?: string; ticketPrefix?: string; productUrl?: string; name?: string; manager?: string } | null;
  const product = b?.product?.trim().slice(0, 40) ?? "";
  if (!product) return Response.json({ message: "Give the product a name." }, { status: 400 });
  const prefix = (b?.ticketPrefix ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5);
  const c = await change(a.ws, (s) => {
    s.cycle.product = product;
    s.cycle.productAbout = b?.productAbout?.trim().slice(0, 120) ?? "";
    s.cycle.ticketPrefix = prefix || s.cycle.ticketPrefix || "T";
    if (b?.productUrl?.trim()) s.cycle.productUrl = b.productUrl.trim().slice(0, 200);
    if (b?.name?.trim()) s.cycle.name = b.name.trim().slice(0, 60);
    if (b?.manager?.trim()) s.manager = `${b.manager.trim().slice(0, 40)} (UAT manager)`;
    return s.cycle;
  });
  return Response.json({ ok: true, cycle: c });
}

/** Delete the product and everything in it. A manager types its name to confirm. */
export async function DELETE(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  if (isDemo(a.ws)) return Response.json({ message: "The demo can’t be deleted. Reset it instead." }, { status: 400 });
  const s = await read(a.ws);
  const b = (await req.json().catch(() => null)) as { confirm?: string } | null;
  const name = s?.cycle.product ?? "";
  if (!name || (b?.confirm ?? "").trim().toLowerCase() !== name.trim().toLowerCase())
    return Response.json({ message: `Type ${name} exactly to confirm.` }, { status: 400 });
  const { attachments } = await deleteWorkspace(a.ws);
  const next = (await workspacesOf(a.user.id))[0] ?? null;
  const cookie = next ? wsCookie(next) : `${WS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  return Response.json({ ok: true, deleted: name, attachments, next }, { headers: { "set-cookie": cookie } });
}
