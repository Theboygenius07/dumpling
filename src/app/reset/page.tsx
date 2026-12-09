"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { AuthFrame } from "../AuthFrame";
import { Dots, post } from "../ui";

export default function ResetPage() {
  const [token, setToken] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("token") ?? "";
    setToken(t);
    fetch(`/api/auth/reset?token=${encodeURIComponent(t)}`).then((r) => r.json()).then((j) => setValid(!!j.valid)).catch(() => setValid(false));
  }, []);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await post("/api/auth/reset", { token, password: pw }); location.href = "/welcome"; } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  if (valid === null) return <AuthFrame title="Choose a new password" sub="Checking your link…"><Dots /></AuthFrame>;
  if (!valid) {
    return (
      <AuthFrame title="That link has expired" sub="Reset links work once, for 1 hour. Ask for a new one.">
        <Link href="/forgot" className="btn primary lg block">Send a new link <ArrowRight size={14} /></Link>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Choose a new password" sub="You’ll be signed in here, and signed out everywhere else.">
      <form className="stack-16" onSubmit={go}>
        <label className="field"><span className="label">New password</span><input className="input" type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary lg block" disabled={busy || pw.length < 8}>{busy ? <Dots /> : <>Save and sign in <ArrowRight size={14} /></>}</button>
      </form>
    </AuthFrame>
  );
}
