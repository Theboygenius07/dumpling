"use client";
import { useEffect, useState } from "react";
import { Dots, post, useStore } from "../../ui";
import { SettingsHead } from "../parts";

type Acc = { user: { id: string; name: string; email: string }; sessions: number; guest: boolean };

export default function AccountPage() {
  const { s, empty, refresh, toast } = useStore();
  const [a, setA] = useState<Acc | null>(null);
  const [name, setName] = useState("");
  const [pw, setPw] = useState({ current: "", password: "" });
  const [confirmText, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const load = async () => {
    const r: Acc | null = await fetch("/api/account", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setA(r);
    if (r) setName(r.user.name);
  };
  // Wait until the session is known, so a signed-out visit goes quietly to sign in.
  const known = !!s || empty;
  useEffect(() => { if (known) load(); }, [known]);
  if (!a) return <div className="page loading"><Dots /></div>;
  async function run(key: string, body: object, done: string) {
    setBusy(key);
    try { const r = await post<{ deleted?: boolean }>("/api/account", body); if (r.deleted) { location.href = "/"; return; } await load(); await refresh(); toast(done); return true; }
    catch (e) { toast((e as Error).message); return false; } finally { setBusy(null); }
  }
  const lock = a.guest;
  return (
    <div className="page w-md">
      <SettingsHead title="Account">{lock ? "You’re using a demo account. Make your own to keep your work." : "Your name, password and sign-ins. These follow you into every product."}</SettingsHead>
      <div className="stack-16">
        <section className="panel pad stack-16">
          <h3>Profile</h3>
          <div className="grid-2">
            <label className="field"><span className="label">Name</span><input className="input" value={name} disabled={lock} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
            <label className="field"><span className="label">Email</span><input className="input" value={a.user.email} readOnly /></label>
          </div>
          <div className="row end"><button className="btn primary" disabled={lock || !!busy || !name.trim() || name === a.user.name} onClick={() => run("name", { name }, "Name saved.")}>{busy === "name" ? <Dots /> : "Save"}</button></div>
        </section>

        <section className="panel pad stack-16">
          <div><h3>Password</h3><p className="small muted">Changing it signs you out everywhere else.</p></div>
          <div className="grid-2">
            <label className="field"><span className="label">Current password</span><input className="input" type="password" autoComplete="current-password" disabled={lock} value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></label>
            <label className="field"><span className="label">New password</span><input className="input" type="password" autoComplete="new-password" disabled={lock} placeholder="At least 8 characters" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></label>
          </div>
          <div className="row end"><button className="btn primary" disabled={lock || !!busy || !pw.current || pw.password.length < 8} onClick={async () => { if (await run("pw", pw, "Password changed.")) setPw({ current: "", password: "" }); }}>{busy === "pw" ? <Dots /> : "Change password"}</button></div>
        </section>

        <section className="panel pad row between wrap gap-12">
          <div><h3>Where you’re signed in</h3><p className="small muted">{a.sessions === 1 ? "Only here." : `${a.sessions} places, including this one.`}</p></div>
          <button className="btn" disabled={lock || !!busy || a.sessions < 2} onClick={() => run("out", { everywhere: true }, "Signed out everywhere else.")}>{busy === "out" ? <Dots /> : "Sign out everywhere else"}</button>
        </section>

        <section className="panel pad stack-16 danger">
          <div><h3>Delete account</h3><p className="small muted">Removes your sign-in and takes you out of every product. Products only you are in are deleted with it, attachments and all. Notes you sent as a tester stay with the team, under your name. If you pay for a team, cancel its plan or hand it to another admin first.</p></div>
          <div className="row">
            <input className="input" value={confirmText} disabled={lock} onChange={(e) => setConfirm(e.target.value)} placeholder={`Type ${a.user.email} to confirm`} aria-label="Type your email to confirm" />
            <button className="btn danger" disabled={lock || !!busy || confirmText.trim().toLowerCase() !== a.user.email} onClick={() => run("del", { delete: { confirm: confirmText } }, "")}>{busy === "del" ? <Dots /> : "Delete account"}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
