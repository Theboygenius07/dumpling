import { userFrom } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Whether this browser is signed in. Always 200, so a signed-out page can move to sign-in without an error. */
export async function GET(req: Request) {
  return Response.json({ signedIn: !!(await userFrom(req)) });
}
