"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Dots, post } from "../ui";
import { AuthFrame } from "../AuthFrame";
import { isWorkEmail } from "@/lib/domains";

export default function SignUpPage() {
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [invite, setInvite] = useState<{ workspace: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A plan picked on the pricing page waits here until onboarding can offer it.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const plan = q.get("plan");
    const interval = q.get("interval") === "year" ? "year" : "month";
    if (plan === "team" || plan === "business") {
      try { sessionStorage.setItem("dumpling.plan", JSON.stringify({ plan, interval })); } catch {}
    }
  }, []);
  useEffect(() => {
    const token = new URLSearchParams(location.search).get("invite");
    if (!token) return;
    fetch(`/api/auth/invite?token=${encodeURIComponent(token)}`).then((r) => r.json()).then((j) => {
      if (j.email) { setInvite({ workspace: j.workspace, role: j.role }); setF((x) => ({ ...x, email: j.email })); }
      else setErr(j.message);
    }).catch(() => {});
  }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  // Any address works. A personal one just means teammates can't find the team by its domain.
  const personal = !invite && /@[^@\s]+\.[a-z]{2,}$/i.test(f.email.trim()) && !isWorkEmail(f.email);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await post("/api/auth/signup", f); location.href = "/welcome"; } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <AuthFrame title="Create your account" sub={invite ? `You’re invited to ${invite.workspace} as a ${invite.role}.` : "Free for your first 25 testers. No card needed."}>
      <form className="stack-16" onSubmit={go}>
        <label className="field"><span className="label">Your name</span><input className="input" autoComplete="name" autoFocus value={f.name} onChange={set("name")} /></label>
        <label className="field"><span className="label">{invite ? "Email" : "Work email"}</span><input className="input" type="email" autoComplete="email" value={f.email} onChange={set("email")} readOnly={!!invite} aria-describedby="email-hint" />
          <span id="email-hint" className="small muted">{personal ? "A personal address works too. Teammates just won’t find your team by its domain, so you’ll invite them instead." : invite ? null : "With a company address, teammates who sign up later can ask to join your team."}</span>
        </label>
        <label className="field"><span className="label">Password</span><input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} placeholder="At least 8 characters" /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary lg block" disabled={busy || !f.name || !f.email || f.password.length < 8}>{busy ? <Dots /> : <>Create account <ArrowRight size={14} /></>}</button>
      </form>
      <p className="small muted auth-foot">Already have one? <Link className="link" href="/signin">Sign in</Link></p>
    </AuthFrame>
  );
}
