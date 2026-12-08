import { AuthError, createSession, finishReset, resetValid, sessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  return Response.json({ valid: await resetValid(token) });
}

/** Set the new password, sign out every other device, and sign in here. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { token?: string; password?: string } | null;
  try {
    const u = await finishReset(b?.token ?? "", b?.password ?? "");
    const token = await createSession(u.id);
    return Response.json({ ok: true }, { headers: { "set-cookie": sessionCookie(token, req) } });
  } catch (e) {
    return Response.json({ message: e instanceof AuthError ? e.message : "That didn’t work. Try again." }, { status: 400 });
  }
}
