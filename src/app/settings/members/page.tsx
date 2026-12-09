"use client";
// The team's managers and developers, across every product: who they are, what
// they can do where, and who is asking to join. Testers have their own page per
// product (Settings › Testers); people who only test are shown here on request.
import "../../workspace.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Trash2, UserPlus, X } from "lucide-react";
import { Avatar, Dots, UpgradeError, ago, gbp, lim, post, useStore } from "../../ui";
import { NoProduct, SettingsHead } from "../parts";

type Role = "manager" | "tester" | "developer";
type Product = { id: string; name: string };
type Person = { id: string; name: string; email: string; roles: Record<string, Role>; admin: boolean; owner: boolean; you: boolean };
type Invite = { token: string; ws: string; email: string; role: Role; createdAt: string };
type Seats = {
  team: { name: string; demo: boolean; domain: string | null; joinPolicy: "off" | "request" };
  products: Product[];
  people: Person[];
  invites: Invite[];
  seats: {
    people: number; managers: number; developers: number; testers: number; invited: number; testerCount: number; testerCap: number | null; plan: string;
    managerCount: number; managersIncluded: number | null; extraManager: { monthly: number; yearly: number } | null; interval: "month" | "year" | null;
  };
  canEdit: string[];
  admin: boolean;
};
type Req = { id: string; name: string; email: string; note: string; at: string };

const ROLE_NAME: Record<Role, string> = { manager: "Manager", tester: "Tester", developer: "Developer" };
const plural = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : one === "person" ? "people" : `${one}s`}`;

export default function MembersPage() {
  const { s, empty, refresh, toast } = useStore();
  const [d, setD] = useState<Seats | null>(null);
  const [allTesters, setAllTesters] = useState(false);
  const [reqs, setReqs] = useState<{ requests: Req[]; products: Product[]; reviewer: boolean } | null>(null);
  const [myDomain, setMyDomain] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [a, b, t] = await Promise.all([
      fetch("/api/seats", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/requests", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/team", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    setD(a); setReqs(b); setMyDomain(t?.myDomain ?? null);
  };
  useEffect(() => { if (s) load(); }, [s?.workspace]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(url: string, body: object, done?: string) {
    setBusy(true);
    try { await post(url, body); await load(); await refresh(); if (done) toast(done); return true; }
    catch (e) { if (!(e instanceof UpgradeError)) toast((e as Error).message); return false; }
    finally { setBusy(false); }
  }

  if (empty) return <NoProduct title="Members" />;
  if (!s || !d) return <div className="page loading"><Dots /></div>;
  const { seats } = d;
  const editable = new Set(d.canEdit);
  const locked = d.team.demo;
  // Managers and developers first; people who only test live under each product's Testers.
  const team = d.people.filter((m) => m.owner || m.admin || m.you || Object.values(m.roles).some((r) => r !== "tester"));
  const onlyTest = d.people.filter((m) => !team.includes(m));
  const shown = allTesters ? d.people : team;
  const teamInvites = d.invites.filter((i) => i.role !== "tester");

  return (
    <div className="page w-lg">
      <SettingsHead title="Members">{d.team.name}’s managers and developers, across every product. Managers use the team’s seats, one each however many products they manage. Developers are free. Testers are invited from each product’s Testers page.</SettingsHead>
      <div className="stack-16">
        <section className="panel">
          <div className="seats-line">
            <span><b>{plural(seats.people, "person")}</b></span>
            <span>{plural(seats.managers, "manager")}</span>
            <span>{plural(seats.developers, "developer")}</span>
            <span>{plural(seats.testers, "tester")}</span>
            {seats.invited > 0 && <span>{plural(seats.invited, "invitation")} waiting</span>}
          </div>
          <div className="seat-meters">
            <SeatMeter label="Manager seats" used={seats.managerCount} cap={seats.managersIncluded}
              note={seats.managersIncluded == null ? `Unlimited on ${seats.plan}` : seats.extraManager
                ? seats.managerCount > seats.managersIncluded
                  ? `${seats.managerCount - seats.managersIncluded} extra at ${gbp(seats.interval === "year" ? seats.extraManager.yearly : seats.extraManager.monthly)} a month each`
                  : `${seats.managersIncluded} included, then ${gbp(seats.extraManager.monthly)} a month each`
                : `${seats.plan} includes ${seats.managersIncluded}`} />
            <SeatMeter label="Testers" used={seats.testerCount} cap={seats.testerCap} note={seats.testerCap == null ? `Free and unlimited on ${seats.plan}` : `${seats.plan} includes ${lim(seats.testerCap)}`} />
            <SeatMeter label="Developers" used={seats.developers} cap={null} note="Always free" />
          </div>
        </section>

        {reqs?.reviewer && reqs.requests.length > 0 && <Requests reqs={reqs.requests} products={reqs.products} busy={busy} act={act} team={d.team.name} />}

        <JoinByDomain d={d} myDomain={myDomain} busy={busy} locked={locked} act={act} />

        {!locked && editable.size > 0 && <InviteBox products={d.products.filter((p) => editable.has(p.id))} busy={busy} act={act} />}

        <section className="panel">
          <div className="lhead flat">{allTesters ? "Everyone" : "Managers and developers"}<span className="n">{shown.length}</span><span className="aside">Managers decide · developers fix · testers test</span></div>
          <div className="mem-table">
            <table>
              <thead><tr><th scope="col">Person</th>{d.products.map((p) => <th key={p.id} scope="col">{p.name}</th>)}<th scope="col"><span className="sr">Remove</span></th></tr></thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="who">
                        <Avatar t={m} />
                        <div style={{ minWidth: 0 }}>
                          <div className="clip"><b>{m.name}</b>{m.owner ? <span className="tag">Owner</span> : m.admin ? <span className="tag">Admin</span> : null}{m.you && <span className="tag">you</span>}</div>
                          <div className="small muted clip">{m.email}</div>
                        </div>
                      </div>
                    </td>
                    {d.products.map((p) => {
                      const r = m.roles[p.id] ?? "";
                      if (locked || !editable.has(p.id) || m.you) return <td key={p.id}>{r ? ROLE_NAME[r] : <span className="none">No access</span>}</td>;
                      return (
                        <td key={p.id}>
                          <select className="select" value={r} disabled={busy} aria-label={`${m.name} in ${p.name}`}
                            onChange={(e) => {
                              const role = (e.target.value || null) as Role | null;
                              if (!role && !confirm(`Remove ${m.name} from ${p.name}?`)) return;
                              act("/api/seats", { action: "role", userId: m.id, ws: p.id, role }, role ? `${m.name} is now a ${role} in ${p.name}.` : `${m.name} removed from ${p.name}.`);
                            }}>
                            <option value="">No access</option><option value="tester">Tester</option><option value="developer">Developer</option><option value="manager">Manager</option>
                          </select>
                        </td>
                      );
                    })}
                    <td className="end">
                      {d.admin && !locked && !m.you && !m.owner && (
                        <button className="icon-btn" disabled={busy} aria-label={`Remove ${m.name} from ${d.team.name}`} title={`Remove from every product`}
                          onClick={() => confirm(`Remove ${m.name} from every product in ${d.team.name}?`) && act("/api/seats", { action: "remove", userId: m.id }, `${m.name} removed.`)}><Trash2 size={14} /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {onlyTest.length > 0 && (
            <div className="mem-more">
              <span>{allTesters ? "Including" : "Not shown:"} {plural(onlyTest.length, "person")} who only {onlyTest.length === 1 ? "tests" : "test"}. Invite and manage testers in <Link className="link" href="/settings/people">Testers</Link>.</span>
              <span className="spacer" />
              <button className="btn ghost sm" onClick={() => setAllTesters(!allTesters)} aria-pressed={allTesters}>{allTesters ? "Hide them" : "Show them here"}</button>
            </div>
          )}
          {(allTesters ? d.invites : teamInvites).length > 0 && (
            <>
              <div className="lhead flat"><UserPlus size={13} />Invited, not joined yet<span className="n">{(allTesters ? d.invites : teamInvites).length}</span></div>
              {(allTesters ? d.invites : teamInvites).map((i) => (
                <div key={i.token} className="src-row member">
                  <span className="avatar ph-ic"><UserPlus size={13} /></span>
                  <div style={{ minWidth: 0 }}><div className="clip" style={{ fontWeight: 500 }}>{i.email}</div><div className="small muted">{ROLE_NAME[i.role]} in {d.products.find((p) => p.id === i.ws)?.name ?? "a product"} · {ago(i.createdAt)}</div></div>
                  <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(`${location.origin}/signup?invite=${i.token}`); toast("Invitation link copied."); }}>Copy link</button>
                  {editable.has(i.ws) && !locked ? <button className="icon-btn" disabled={busy} aria-label={`Withdraw the invitation for ${i.email}`} onClick={() => act("/api/seats", { action: "revoke", token: i.token }, "Invitation withdrawn.")}><Trash2 size={14} /></button> : <span />}
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

type Act = (url: string, body: object, done?: string) => Promise<boolean>;

/** Over the included seats is fine on a paid plan (they're billed), so the bar fills, it doesn't warn. */
function SeatMeter({ label, used, cap, note }: { label: string; used: number; cap: number | null; note: string }) {
  return (
    <div className="seat-meter">
      <span className="label">{label}</span>
      <b>{used.toLocaleString("en-GB")}{cap != null && <small> of {lim(cap)}</small>}</b>
      {cap != null && <span className="progress"><i style={{ width: `${Math.min(100, (used / Math.max(cap, 1)) * 100)}%` }} /></span>}
      <span className="small muted">{note}</span>
    </div>
  );
}

function Requests({ reqs, products, busy, act, team }: { reqs: Req[]; products: Product[]; busy: boolean; act: Act; team: string }) {
  return (
    <section className="panel" aria-labelledby="req-h">
      <div className="lhead flat" id="req-h">Asking to join<span className="n">{reqs.length}</span><span className="aside">Nobody joins {team} on their email alone</span></div>
      {reqs.map((r) => <Request key={r.id} r={r} products={products} busy={busy} act={act} />)}
    </section>
  );
}

function Request({ r, products, busy, act }: { r: Req; products: Product[]; busy: boolean; act: Act }) {
  const [role, setRole] = useState<Role>("tester");
  const [into, setInto] = useState<string[]>(products.length === 1 ? [products[0]!.id] : []);
  const flip = (id: string) => setInto((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  return (
    <div className="req">
      <div className="req-top">
        <Avatar t={r} />
        <div style={{ minWidth: 0 }}><div className="clip" style={{ fontWeight: 500 }}>{r.name}</div><div className="small muted clip">{r.email}</div></div>
        <span className="small muted">{ago(r.at)}</span>
      </div>
      {r.note && <p className="req-note">{r.note}</p>}
      <div className="req-pick">
        <span className="label">Let them in as</span>
        <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label={`Role for ${r.name}`}>
          <option value="tester">a tester</option><option value="developer">a developer</option><option value="manager">a manager</option>
        </select>
        <span className="label">in</span>
        {products.map((p) => (
          <label key={p.id} className="prod-check"><input type="checkbox" checked={into.includes(p.id)} onChange={() => flip(p.id)} />{p.name}</label>
        ))}
      </div>
      <div className="req-actions">
        <button className="btn ghost sm" disabled={busy} onClick={() => act("/api/requests", { id: r.id, approve: false }, `Declined. ${r.name.split(" ")[0]} has been told.`)}><X size={13} />Decline</button>
        <button className="btn primary sm" disabled={busy || !into.length} onClick={() => act("/api/requests", { id: r.id, approve: true, role, workspaces: into }, `${r.name} joined as a ${role}.`)}><Check size={13} />Let them in</button>
      </div>
    </div>
  );
}

function JoinByDomain({ d, myDomain, busy, locked, act }: { d: Seats; myDomain: string | null; busy: boolean; locked: boolean; act: Act }) {
  const on = d.team.joinPolicy === "request" && !!d.team.domain;
  const domain = d.team.domain ?? myDomain;
  return (
    <section className="panel">
      <div className="domain-row">
        <div>
          <b style={{ fontWeight: 550 }}>{domain ? `Let people at @${domain} ask to join` : "Joining by company email"}</b>
          <p className="small muted">
            {on
              ? `Anyone who signs up with an @${domain} address sees ${d.team.name} and can ask to join. A manager lets each one in and picks their role and products.`
              : domain
                ? "Teammates who sign up with their work email find this team and ask to join. You approve each one."
                : "This needs an admin who signed up with a company address. Until then, invite people by email."}
          </p>
        </div>
        {d.admin && !locked && (on || myDomain) && (
          <button className={`btn${on ? "" : " primary"}`} disabled={busy} onClick={() => act("/api/team", { joinByDomain: !on }, on ? "Joining by domain is off." : `People at @${myDomain} can now ask to join.`)}>
            {on ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
    </section>
  );
}

function InviteBox({ products, busy, act }: { products: Product[]; busy: boolean; act: Act }) {
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<Role>("developer");
  const [into, setInto] = useState<string[]>(products.map((p) => p.id).slice(0, 1));
  const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  async function go() {
    for (const email of list) if (!(await act("/api/seats", { action: "invite", email, role, workspaces: into }))) return;
    setEmails("");
  }
  return (
    <section className="panel">
      <div className="invite-box">
        <span className="label">Invite managers and developers</span>
        <div className="invite-row">
          <textarea className="textarea" rows={list.length > 1 ? 3 : 1} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="One or more emails" aria-label="Emails to invite" />
          <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role"><option value="developer">as developers</option><option value="manager">as managers</option></select>
          <button className="btn primary" disabled={busy || !list.length || !into.length} onClick={go}>{busy ? <Dots /> : <UserPlus size={14} />}{list.length > 1 ? `Invite ${list.length}` : "Invite"}</button>
        </div>
        {products.length > 1 && (
          <div className="req-pick">
            <span className="label">To</span>
            {products.map((p) => (
              <label key={p.id} className="prod-check"><input type="checkbox" checked={into.includes(p.id)} onChange={() => setInto((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} />{p.name}</label>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
