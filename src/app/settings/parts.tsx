"use client";
// The pieces of Settings. Each section has its own address (/settings/people…),
// with Settings' own sidebar, as in Linear.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, FlaskConical, Plus, Trash2, UserPlus, Users } from "lucide-react";
import type { Script } from "@/lib/types";
import { Avatar, Dots, Empty, UpgradeError, lim, post, useStore, type State } from "../ui";
import { loadTeam, type TeamInfo } from "../chrome";

export function SettingsHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="head settings-head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div></div>;
}

/** The team's settings, for someone in no team: say so, and point to starting one. */
export function NoTeam({ title }: { title: string }) {
  return (
    <div className="page w-md">
      <SettingsHead title={title} />
      <div className="panel"><Empty title="You’re not in a team yet">A team holds the plan and every product it tests. <Link className="link" href="/welcome">Start one</Link>, or ask a team’s admin to add you.</Empty></div>
    </div>
  );
}

/** A product's settings, for someone with no product: say so, and point to making one. */
export function NoProduct({ title }: { title: string }) {
  return (
    <div className="page w-md">
      <SettingsHead title={title} />
      <div className="panel"><Empty title="No product yet">This belongs to a product, and you’re not in one right now. <Link className="link" href="/welcome">Create a product</Link> to set it up.</Empty></div>
    </div>
  );
}

export function WorkspaceTab({ s }: { s: State }) {
  const { refresh, toast } = useStore();
  const [f, setF] = useState({ product: s.cycle.product, productAbout: s.cycle.productAbout ?? "", ticketPrefix: s.cycle.ticketPrefix ?? "", productUrl: s.cycle.productUrl, name: s.cycle.name, manager: s.manager.split(" (")[0] ?? "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const prefix = (f.ticketPrefix || "T").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5) || "T";
  return (
    <div className="panel pad stack-16">
      <div className="grid-2">
        <label className="field"><span className="label">Product name</span><input className="input" value={f.product} onChange={set("product")} /></label>
        <label className="field"><span className="label">Ticket prefix</span><input className="input" value={f.ticketPrefix} onChange={set("ticketPrefix")} placeholder="CH" /></label>
      </div>
      <label className="field"><span className="label">What it is, in a few words</span><input className="input" value={f.productAbout} onChange={set("productAbout")} placeholder="an AI teaching whiteboard" /></label>
      <label className="field"><span className="label">Where testers open it</span><input className="input" value={f.productUrl} onChange={set("productUrl")} /></label>
      <div className="grid-2">
        <label className="field"><span className="label">Test cycle</span><input className="input" value={f.name} onChange={set("name")} /></label>
        <label className="field"><span className="label">UAT manager</span><input className="input" value={f.manager} onChange={set("manager")} /></label>
      </div>
      <div className="well small" style={{ color: "var(--text-2)" }}>
        Dumpling reads notes as feedback on <b style={{ color: "var(--text)", fontWeight: 500 }}>{f.product || "your product"}{f.productAbout ? `, ${f.productAbout}` : ""}</b>. The next ticket will be <b style={{ color: "var(--text)", fontWeight: 500 }}>{prefix}-{s.nextTicket}</b>.
      </div>
      <div className="row end">
        <button className="btn primary" disabled={busy || !f.product.trim()} onClick={async () => {
          setBusy(true);
          try { await post("/api/workspace", f); await refresh(); toast("Saved."); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? <Dots /> : <Check size={14} />}Save</button>
      </div>
    </div>
  );
}

/** Deleting the product takes everything in it: notes, tickets, attachments, connections and who was in it. */
export function DeleteProduct({ s }: { s: State }) {
  const { toast } = useStore();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const name = s.cycle.product;
  const ok = text.trim().toLowerCase() === name.trim().toLowerCase();
  const n = s.feedback.length;
  return (
    <section className="panel pad stack-16 danger">
      <div>
        <h3>Delete {name}</h3>
        <p className="small muted">Deletes the product for everyone in it: {n === 0 ? "its notes" : n === 1 ? "its 1 note" : `its ${n} notes`}, tickets, screenshots, logs and replays, test runs, sign-offs and connections. Tickets already in GitHub, Jira, Linear or Azure DevOps stay there. This can’t be undone.</p>
      </div>
      <div className="row">
        <input className="input" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} placeholder={`Type ${name} to confirm`} aria-label={`Type ${name} to confirm`} />
        <button className="btn danger" disabled={busy || !ok} onClick={async () => {
          setBusy(true);
          try {
            const r = await fetch("/api/workspace", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: text }) });
            const j = (await r.json().catch(() => ({}))) as { message?: string };
            if (!r.ok) throw new Error(j.message ?? "That didn’t work. Try again.");
            // Onboarding sends them on: into their next product by role, or, with none left, to making one for their team.
            location.href = "/welcome";
          } catch (e) { toast((e as Error).message); setBusy(false); }
        }}>{busy ? <Dots /> : "Delete product"}</button>
      </div>
    </section>
  );
}

type MemberRow = { id: string; name: string; email: string; role: "manager" | "tester" | "developer"; you: boolean };
type InviteRow = { token: string; email: string; role: string; createdAt: string };

/**
 * The people who test this product: invite them, see who has joined, change or
 * remove them. The team's managers and developers are in Members.
 */
export function TestersTab({ s }: { s: State }) {
  const { refresh, toast } = useStore();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [r, t] = await Promise.all([fetch("/api/members").then((r) => r.json()).catch(() => null), loadTeam()]);
    if (r?.members) { setMembers(r.members); setInvites(r.invites); }
    setTeam(t);
  };
  useEffect(() => { load(); }, [s.workspace]); // eslint-disable-line react-hooks/exhaustive-deps
  const link = (token: string) => `${location.origin}/signup?invite=${token}`;
  const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  const testers = members.filter((m) => m.role === "tester");
  const waiting = invites.filter((i) => i.role === "tester");
  const product = s.cycle.product;

  async function act(body: object, done?: string) {
    setBusy(true);
    try {
      await post("/api/members", body);
      await load(); await refresh();
      if (done) toast(done);
      return true;
    } catch (e) { toast((e as Error).message); return false; } finally { setBusy(false); }
  }

  /** Invite everyone listed, one at a time, stopping at the plan's limit. */
  async function inviteAll() {
    setBusy(true);
    let sent = 0, joined = 0, linked: string | null = null;
    const left: string[] = [];
    for (const [i, email] of list.entries()) {
      try {
        const r = await post<{ joined?: boolean; token?: string; emailed?: boolean }>("/api/members", { action: "invite", email, role: "tester" });
        if (r.joined) joined++;
        else if (r.emailed) sent++;
        else if (r.token) linked = link(r.token);
      } catch (e) {
        left.push(...list.slice(i));
        if (!(e instanceof UpgradeError)) toast(`${email}: ${(e as Error).message}`);
        break;
      }
    }
    setEmails(left.join(", "));
    await load(); await refresh();
    setBusy(false);
    if (linked && list.length === 1) { await navigator.clipboard.writeText(linked).catch(() => {}); toast("Email isn’t set up here, so the invitation link is copied. Send it to them."); }
    else if (sent || joined || linked) toast([sent && `${sent} ${sent === 1 ? "invitation" : "invitations"} emailed`, joined && `${joined} already had accounts and joined`, linked && "copy each link from the list below"].filter(Boolean).join(", ") + ".");
  }

  const used = team?.usage.testers ?? 0;
  const cap = team?.plan.testers ?? null;
  return (
    <div className="stack-16">
      {/* The line keeps its place while the plan loads, so the invite box below doesn't jump. */}
      {!s.demo && (
        <div className="usage-row">
          {team ? <>
            <div className="row between small"><span><b>{used.toLocaleString("en-GB")}</b> of {lim(cap)} testers on {team.plan.name}, across the team</span>{team.admin && team.plan.id !== "enterprise" && <Link href="/settings/billing" className="link">{cap != null && used >= cap ? "Room for more" : "See plans"}</Link>}</div>
            {cap != null && <span className="progress"><i style={{ width: `${Math.min(100, (used / cap) * 100)}%`, background: used >= cap ? "var(--orange)" : undefined }} /></span>}
          </> : <>
            <div className="row between small"><span>&nbsp;</span></div>
            <span className="progress"><i style={{ width: 0 }} /></span>
          </>}
        </div>
      )}
      <div className="panel">
        <div className="invite-box">
          <span className="label">Invite testers to {product}</span>
          <div className="invite-row testers">
            <textarea className="textarea" rows={list.length > 1 ? 3 : 1} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="One or more emails" aria-label="Tester emails" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && list.length) { e.preventDefault(); inviteAll(); } }} />
            <button className="btn primary" disabled={busy || !list.length} onClick={inviteAll}>{busy ? <Dots /> : <UserPlus size={14} />}{list.length > 1 ? `Invite ${list.length}` : "Invite"}</button>
          </div>
          <p className="small muted">{team?.mail ? "Each person gets an email with a link to join." : "Email isn’t set up on this server yet, so you’ll copy each invitation link and send it yourself."} People who already have an account join straight away.</p>
        </div>
        <div className="lhead flat"><FlaskConical size={13} />Testers<span className="n">{testers.length}</span><span className="aside">They follow your scripts and send notes</span></div>
        {!testers.length && <p className="small muted pad">No testers have joined {product} yet.</p>}
        {testers.map((m) => (
          <div key={m.id} className="src-row member">
            <Avatar t={m} />
            <div style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>{m.name}{m.you && <span className="muted" style={{ fontWeight: 400 }}> · you</span>}</div><div className="small muted clip">{m.email}</div></div>
            <select className="select" value={m.role} disabled={busy || m.you} onChange={(e) => act({ action: "role", userId: m.id, role: e.target.value }, `${m.name} is now a ${e.target.value} in ${product}. They’re in Members now.`)} aria-label={`Role for ${m.name} in ${product}`}>
              <option value="tester">Tester</option><option value="developer">Developer</option><option value="manager">Manager</option>
            </select>
            <button className="icon-btn" disabled={busy || m.you} title={m.you ? "Ask another manager to remove you" : `Remove from ${product}`} onClick={() => confirm(`Remove ${m.name} from ${product}?`) && act({ action: "remove", userId: m.id }, `${m.name} removed.`)} aria-label={`Remove ${m.name}`}><Trash2 size={14} /></button>
          </div>
        ))}
        {waiting.length > 0 && <div className="lhead flat"><UserPlus size={13} />Waiting to join<span className="n">{waiting.length}</span></div>}
        {waiting.map((i) => (
          <div key={i.token} className="src-row member">
            <span className="avatar ph-ic"><UserPlus size={13} /></span>
            <div style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }} className="clip">{i.email}</div><div className="small muted">Invited to test</div></div>
            <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(link(i.token)); toast("Invitation link copied."); }}>Copy link</button>
            <button className="icon-btn" disabled={busy} title="Withdraw invitation" onClick={() => act({ action: "revoke", token: i.token }, "Invitation withdrawn.")} aria-label={`Withdraw the invitation for ${i.email}`}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      {!s.demo && <p className="small muted">Managers and developers are in <Link className="link" href="/settings/members">Members</Link>, with everyone’s access across your products.</p>}
      {s.demo && <SampleTesters s={s} />}
    </div>
  );
}

/** The demo's sample testers have no accounts; a manager acts as them to show the tester's side. */
function SampleTesters({ s }: { s: State }) {
  const { refresh, toast } = useStore();
  const [f, setF] = useState({ name: "", browser: "", os: "", device: "" });
  const [busy, setBusy] = useState(false);
  const samples = s.testers.filter((t) => !t.userId && t.id.startsWith("t_"));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const notes = (id: string) => s.feedback.filter((x) => x.testerId === id).length;
  async function act(body: object, done: string) {
    setBusy(true);
    try { await post("/api/people", body); await refresh(); toast(done); return true; } catch (e) { toast((e as Error).message); return false; } finally { setBusy(false); }
  }
  return (
    <div className="panel">
      <div className="lhead"><Users size={13} />Sample testers (demo)<span className="n">{samples.length}</span></div>
      {samples.map((t) => (
        <div key={t.id} className="src-row tester">
          <Avatar t={t} />
          <div style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>{t.name}</div><div className="small muted clip">{t.env.browser} · {t.env.os} · {t.env.device}</div></div>
          <span className="small muted">{notes(t.id)} {notes(t.id) === 1 ? "note" : "notes"}</span>
          <button className="icon-btn" disabled={busy || notes(t.id) > 0} title={notes(t.id) ? "They’ve sent notes, so they stay on the record" : "Remove"} onClick={() => act({ action: "remove", id: t.id }, `${t.name} removed.`)} aria-label={`Remove ${t.name}`}><Trash2 size={14} /></button>
        </div>
      ))}
      <div className="src-row add-tester">
        <input className="input" value={f.name} onChange={set("name")} placeholder="Name" aria-label="Name" />
        <input className="input" value={f.browser} onChange={set("browser")} placeholder="Browser" aria-label="Browser" />
        <input className="input" value={f.os} onChange={set("os")} placeholder="OS" aria-label="OS" />
        <input className="input" value={f.device} onChange={set("device")} placeholder="Device" aria-label="Device" />
        <button className="btn" disabled={busy || !f.name.trim()} onClick={async () => { if (await act({ action: "add", ...f }, `${f.name} added.`)) setF({ name: "", browser: "", os: "", device: "" }); }}>Add</button>
      </div>
    </div>
  );
}

type Draft = { id?: string; title: string; area: string; steps: { id?: string; action: string; expected: string }[] };

export function ScriptsTab({ s }: { s: State }) {
  const { refresh, toast } = useStore();
  const [list, setList] = useState<Draft[]>(() => s.scripts.map((x: Script) => ({ id: x.id, title: x.title, area: x.area, steps: x.steps.map((st) => ({ id: st.id, action: st.action, expected: st.expected })) })));
  const [busy, setBusy] = useState(false);
  const edit = (i: number, d: Partial<Draft>) => setList(list.map((x, j) => (j === i ? { ...x, ...d } : x)));
  const editStep = (i: number, k: number, d: Partial<Draft["steps"][number]>) => edit(i, { steps: list[i]!.steps.map((st, j) => (j === k ? { ...st, ...d } : st)) });

  return (
    <div className="stack-16">
      {!list.length && <div className="panel"><Empty title="No test scripts yet">A script is what testers follow: a few steps, each with what should happen. Add one below.</Empty></div>}
      {list.map((x, i) => (
        <div key={x.id ?? `new-${i}`} className="panel pad stack">
          <div className="grid-script">
            <label className="field"><span className="label">Script</span><input className="input" value={x.title} onChange={(e) => edit(i, { title: e.target.value })} placeholder="Sign up and create a project" /></label>
            <label className="field"><span className="label">Area</span><input className="input" value={x.area} onChange={(e) => edit(i, { area: e.target.value })} placeholder="Onboarding" /></label>
          </div>
          <div className="stack-6">
            {x.steps.map((st, k) => (
              <div key={st.id ?? `s-${k}`} className="step-edit">
                <span className="snum">{k + 1}</span>
                <input className="input" value={st.action} onChange={(e) => editStep(i, k, { action: e.target.value })} placeholder="What the tester does" aria-label={`Step ${k + 1}: what the tester does`} />
                <input className="input" value={st.expected} onChange={(e) => editStep(i, k, { expected: e.target.value })} placeholder="What should happen" aria-label={`Step ${k + 1}: what should happen`} />
                <button className="icon-btn" onClick={() => edit(i, { steps: x.steps.filter((_, j) => j !== k) })} aria-label="Remove step"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
          <div className="row wrap">
            <button className="btn sm" onClick={() => edit(i, { steps: [...x.steps, { action: "", expected: "" }] })}><Plus size={13} />Add step</button>
            <span className="spacer" />
            <button className="btn ghost sm" onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 size={13} />Remove script</button>
          </div>
        </div>
      ))}
      <div className="row wrap">
        <button className="btn" onClick={() => setList([...list, { title: "", area: "", steps: [{ action: "", expected: "" }] }])}><Plus size={14} />Add a script</button>
        <span className="spacer" />
        <button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await post("/api/scripts", { scripts: list }); await refresh(); toast("Scripts saved. Testers see them now."); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? <Dots /> : <Check size={14} />}Save scripts</button>
      </div>
    </div>
  );
}
