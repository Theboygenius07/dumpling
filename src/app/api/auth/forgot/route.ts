import { startReset } from "@/lib/auth";
import { appUrl } from "@/lib/billing";
import { mailOn, resetMail } from "@/lib/mail";

export const dynamic = "force-dynamic";

/**
 * Send a reset link. The answer is the same whether or not the email has an
 * account; `mail` says whether this server can send email at all.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = b?.email?.trim().toLowerCase() ?? "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ message: "That doesn’t look like an email address." }, { status: 400 });
  const token = await startReset(email);
  const url = token ? `${appUrl(req)}/reset?token=${token}` : null;
  if (url) await resetMail(email, url);
  // Without email set up, a developer running Dumpling locally gets the link on screen.
  const devLink = !mailOn() && process.env.NODE_ENV !== "production" ? url : null;
  return Response.json({ ok: true, mail: mailOn(), devLink });
}
