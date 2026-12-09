"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { AuthFrame } from "../AuthFrame";
import { Dots, post } from "../ui";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<{ mail: boolean; devLink: string | null } | null>(null);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { setSent(await post<{ mail: boolean; devLink: string | null }>("/api/auth/forgot", { email })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  // Without email, no link can reach anyone. The words are the same for every address, so they never say whether it has an account.
  if (sent && !sent.mail) {
    return (
      <AuthFrame title="We can’t send a reset link" sub="Email isn’t set up yet, so we can’t send reset links.">
        <p className="small">Contact <a className="link" href={contactHref("Reset my Dumpling password")}>{CONTACT_EMAIL}</a> from the address you sign in with, and we’ll help you back in.</p>
        {sent.devLink && <div className="well small">Email isn’t set up on this machine, so here’s the link: <a className="link" href={sent.devLink}>Choose a new password</a></div>}
        <p className="small muted auth-foot">Remembered it? <Link className="link" href="/signin">Sign in</Link></p>
      </AuthFrame>
    );
  }
  if (sent) {
    return (
      <AuthFrame title="Check your email" sub={`If ${email} has an account, a link to choose a new password is on its way. It works for 1 hour.`}>
        <div className="auth-icon"><MailCheck size={20} /></div>
        <p className="small muted auth-foot">Didn’t get it? Check spam, or <button className="link" onClick={() => setSent(null)}>try again</button>.</p>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Forgot your password?" sub="Enter your email and we’ll send you a link to choose a new one.">
      <form className="stack-16" onSubmit={go}>
        <label className="field"><span className="label">Email</span><input className="input" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary lg block" disabled={busy || !email.includes("@")}>{busy ? <Dots /> : <>Send the link <ArrowRight size={14} /></>}</button>
      </form>
      <p className="small muted auth-foot">Remembered it? <Link className="link" href="/signin">Sign in</Link></p>
    </AuthFrame>
  );
}
