import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userFrom } from "@/lib/auth";

// The voiceover recorder runs only on a local install. A hosted site answers 404,
// and a local one asks you to sign in first.
export default async function VoiceLayout({ children }: { children: React.ReactNode }) {
  if (process.env.VERCEL) notFound();
  const cookie = (await headers()).get("cookie") ?? "";
  if (!(await userFrom(new Request("http://localhost/voice", { headers: { cookie } })))) redirect("/signin?next=/voice");
  return children;
}
