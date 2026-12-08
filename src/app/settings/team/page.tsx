"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Crown, Plus, Trash2 } from "lucide-react";
import { Avatar, Dots, lim, post, useStore } from "../../ui";
import { loadTeam, type TeamInfo } from "../../chrome";
import { SettingsHead } from "../parts";

type Member = { id: string; name: string; email: string; role: string };

export default function TeamPage() {
  const { s, refresh, toast, switchTo } = useStore();
  const router = useRouter();
  const [t, setT] = useState<TeamInfo | null>(null);
  const [name, setName] = useState("");
  const [managers, setManagers] = useState<Member[]>([]);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [x, m] = await Promise.all([loadTeam(), fetch("/api/members").then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    setT(x);
    if (x) setName(x.team.name);
    setManagers((m?.members ?? []).filter((y: Member) => y.role === "manager"));
  };
  useEffect(() => { load(); }, [s?.workspace]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s || !t) return <div className="page loading"><Dots /></div>;
  const owner = t.team.ownerId;
  const candidates = managers.filter((m) => !t.admins.some((a) => a.id === m.id));
  async function save(body: object, done: string) {
    setBusy(true);
    try { await post("/api/team", body); await load(); await refresh(); toast(done); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  }
  const locked = !t.admin || t.team.demo;
  return (
    <div className="page w-md">
      <SettingsHead title="Team">The company behind your products. A team holds the plan and its admins look after billing.</SettingsHead>
      <div className="stack-16">
        <section className="panel pad stack-16">
          <label className="field"><span className="label">Team name</span>
            <div className="row"><input className="input" value={name} disabled={locked} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={locked || busy || !name.trim() || name === t.team.name} onClick={() => save({ name }, "Team renamed.")}>Save</button></div>
          </label>
        </section>

        <section className="panel">
          <div className="lhead flat">Products<span className="n">{t.workspaces.length} of {lim(t.plan.workspaces)}</span><span className="aside"><Link href="/workspaces/new" className="link"><Plus size={12} /> New product</Link></span></div>
          {t.workspaces.map((w) => (
            <div key={w.id} className="src-row connector">
              <div className="row gap-12"><span className="ws-prod sm">{w.name.slice(0, 1).toUpperCase()}</span><b style={{ fontWeight: 500 }}>{w.name}</b>{w.id === s.workspace && <span className="pill sm">You’re here</span>}</div>
              {w.id !== s.workspace && <button className="btn sm" onClick={async () => { await switchTo(w.id); router.push("/review"); }}>Open</button>}
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="lhead flat">Admins<span className="n">{t.admins.length}</span><span className="aside">Admins change the plan and billing</span></div>
          {t.admins.map((a) => (
            <div key={a.id} className="src-row tester">
              <Avatar t={a} />
              <div style={{ minWidth: 0 }}><div style={{ fontWeight: 500 }}>{a.name}</div><div className="small muted clip">{a.email}</div></div>
              {a.id === owner ? <span className="pill sm"><Crown size={11} />Owner</span> : <span />}
              <button className="icon-btn" disabled={locked || busy || a.id === owner} title={a.id === owner ? "The owner stays an admin" : "Remove admin"} onClick={() => save({ removeAdmin: a.id }, `${a.name} is no longer an admin.`)} aria-label={`Remove ${a.name} as admin`}><Trash2 size={14} /></button>
            </div>
          ))}
          {!locked && (
            <div className="src-row connector">
              {candidates.length ? (
                <>
                  <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Make a manager an admin"><option value="">Make a manager of {s.cycle.product} an admin…</option>{candidates.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.email}</option>)}</select>
                  <button className="btn" disabled={!pick || busy} onClick={() => save({ addAdmin: pick }, "Admin added.")}>Add admin</button>
                </>
              ) : <span className="small muted">To add an admin, first make them a manager in People.</span>}
            </div>
          )}
        </section>
        {locked && <p className="small muted">{t.team.demo ? "The demo’s team can’t be changed." : "Only the team’s admins can change this."}</p>}
      </div>
    </div>
  );
}
