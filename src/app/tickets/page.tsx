"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, RefreshCw, RotateCcw, Send, Sparkles } from "lucide-react";
import type { Ticket, Tracker } from "@/lib/types";
import { followUps, ticketMarkdown } from "@/lib/ticketText";
import { Avatar, Dots, Empty, Priority, SEV, Status, ago, fbOf, first, post, stepOf, testerOf, useStore, type State } from "../ui";
import { Captured } from "../review/Captured";
import "../sync.css";

type TStatus = Ticket["status"];
const WORDS: Record<TStatus, string> = { open: "Open", "in-progress": "In progress", fixed: "Fixed, being checked", verified: "Verified", reopened: "Reopened" };
const SHORT: Record<TStatus, string> = { open: "Open", "in-progress": "In progress", fixed: "Fixed", verified: "Verified", reopened: "Reopened" };
// The order a team works through them: what came back first, what's done last.
const ORDER: TStatus[] = ["reopened", "open", "in-progress", "fixed", "verified"];
const NAMES: Record<Tracker, string> = { github: "GitHub", jira: "Jira", linear: "Linear", azure: "Azure DevOps" };
const TRACKERS: Tracker[] = ["github", "jira", "linear", "azure"];

/** A ticket's status as a Linear-style circle; reopened gets its own red mark. */
function TicketStatus({ status, size = 14 }: { status: TStatus; size?: number }) {
  if (status === "reopened") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden className="tk-reopened">
        <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="7" cy="7" r="2" fill="currentColor" />
      </svg>
    );
  }
  return <Status kind={status === "open" ? "todo" : status === "in-progress" ? "progress" : status === "fixed" ? "review" : "done"} size={size} />;
}

type Conn = Record<Tracker, string | null> & { manager: boolean; syncedAt: string | null };

export default function TicketsPage() {
  const { s, refresh, toast } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  const [conn, setConn] = useState<Conn | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [synced, setSynced] = useState<string | null>(null);
  const asked = useRef(false);

  // A link (or the command menu) can open one ticket: /tickets?id=CH-12
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id");
    if (id) { setSel(id); requestAnimationFrame(() => document.getElementById("issue")?.scrollIntoView({ block: "start" })); }
  }, []);

  const sync = useCallback(async (force: boolean) => {
    if (force) setSyncing(true);
    try {
      const r = await post<{ skipped: boolean; at: string | null; moved: string[]; errors: string[] }>("/api/tickets/sync", { force });
      if (r.at) setSynced(r.at);
      if (r.moved.length) await refresh();
      if (force) toast(r.skipped ? "Synced a moment ago." : r.errors.length ? r.errors[0]! : r.moved.length ? `${r.moved.length} ${r.moved.length === 1 ? "ticket" : "tickets"} moved: ${r.moved.join(", ")}.` : "Up to date.");
    } catch (e) {
      if (force) toast((e as Error).message);
    } finally { setSyncing(false); }
  }, [refresh, toast]);

  // Where tickets can go, and, on opening the page, a quiet check of where the sent ones are.
  const ready = !!s;
  useEffect(() => {
    if (!ready) return;
    fetch("/api/tickets/push").then((r) => (r.ok ? r.json() : null)).then((c: Conn | null) => {
      setConn(c);
      if (c?.syncedAt) setSynced(c.syncedAt);
      if (c && TRACKERS.some((t) => c[t]) && !asked.current) { asked.current = true; void sync(false); }
    }).catch(() => {});
  }, [sync, ready]);

  if (!s) return <div className="page loading"><Dots /></div>;
  const tickets = [...s.tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const t = tickets.find((x) => x.id === sel) ?? tickets[0];
  const linked = conn && TRACKERS.some((x) => conn[x]);
  const groups = ORDER.map((st) => ({ st, list: tickets.filter((x) => (x.status ?? "open") === st) })).filter((g) => g.list.length);

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>Tickets</h1>
          <p>Each one approved by a person, with every tester who saw it. When a fix lands, the people who found it check it again.</p>
        </div>
        {linked && (
          <div className="head-aside sync-meta">
            <span className="small muted">{synced ? `Synced ${ago(synced)}` : "Not synced yet"}</span>
            <button className="btn sm" disabled={syncing} onClick={() => sync(true)}>{syncing ? <Dots /> : <RefreshCw size={13} />}Sync now</button>
          </div>
        )}
      </div>
      {!tickets.length ? (
        <div className="panel"><Empty title="No tickets yet">Tickets appear here when the UAT manager approves one. <Link href="/review" className="link">Go to Review</Link></Empty></div>
      ) : (
        <>
          <div className="list">
            {groups.map((g, gi) => (
              <div key={g.st}>
                <div className={`lhead${gi ? " flat" : ""}`}><TicketStatus status={g.st} />{SHORT[g.st]}<span className="n">{g.list.length}</span>{g.st === "fixed" && <span className="aside">Waiting for the people who saw it</span>}</div>
                {g.list.map((x) => (
                  <button key={x.id} className={`lrow ${t?.id === x.id ? "on" : ""}`} aria-current={t?.id === x.id} onClick={() => {
                    setSel(x.id);
                    // On a phone the ticket sits under the list: bring it into view.
                    if (matchMedia("(max-width: 1024px)").matches) requestAnimationFrame(() => document.getElementById("issue")?.scrollIntoView({ block: "start" }));
                  }}>
                    <Priority sev={x.severity} />
                    <span className="id">{x.id}</span>
                    <TicketStatus status={x.status ?? "open"} />
                    <span className="ttl clip">{x.title}</span>
                    <span className="avatars">{x.witnessIds.slice(0, 6).map((id) => <Avatar key={id} t={testerOf(s, fbOf(s, id)?.testerId ?? "")} size="sm" />)}</span>
                    <span className="age">{ago(x.createdAt)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          {t && <Issue key={t.id} s={s} t={t} conn={conn} />}
        </>
      )}
    </div>
  );
}

const markdown = (s: State, t: Ticket) => `## ${t.id}: ${t.title}\n${ticketMarkdown(s, t, location.origin)}`;

/** Who was asked to check the fix, and what they said. People from an app's widget can't be asked here. */
function witnessesOf(s: State, t: Ticket) {
  const seen = new Set<string>();
  const ask: { testerId: string; name: string }[] = [];
  let cannot = 0;
  for (const id of t.witnessIds) {
    const f = fbOf(s, id);
    if (!f || seen.has(f.testerId)) continue;
    seen.add(f.testerId);
    if (f.source === "tester") ask.push({ testerId: f.testerId, name: testerOf(s, f.testerId)?.name ?? "A tester" });
    else cannot++;
  }
  return { ask, cannot };
}

function Issue({ s, t, conn }: { s: State; t: Ticket; conn: Conn | null }) {
  const { toast } = useStore();
  const [copied, setCopied] = useState(false);
  const w = t.witnessIds.map((id) => fbOf(s, id)!).filter(Boolean);
  const browsers = [...new Set(w.map((f) => testerOf(s, f.testerId)?.env.browser))];
  const step = w[0] ? stepOf(s, w[0]) : null;
  const manager = t.approvedBy.split(" (")[0]!;
  const asker = s.manager.split(" (")[0] || manager;
  const status = t.status ?? "open";
  return (
    <div className="issue" id="issue">
      <section className="issue-body stack-16">
        <div className="row between wrap">
          <span className="small muted" style={{ fontWeight: 500 }}>{t.id}</span>
          <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(markdown(s, t)); setCopied(true); toast("Copied. Paste it into your tracker."); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <Check size={13} /> : <Copy size={13} />}Copy as Markdown
          </button>
        </div>
        <h1>{t.title}</h1>
        {(t.retest || status === "fixed") && <Retest s={s} t={t} />}
        <div>
          <h3 style={{ marginBottom: 12 }}>Steps to reproduce</h3>
          <ol className="ol">{t.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
        </div>
        <div className="ea">
          <div><div className="label" style={{ color: "var(--good)" }}>Expected</div><p>{t.expected}</p></div>
          <div><div className="label" style={{ color: "var(--bug)" }}>What happened</div><p>{t.actual}</p></div>
        </div>
        {t.notes && <div><h3 style={{ marginBottom: 8 }}>Notes</h3><p style={{ color: "var(--text-2)" }}>{t.notes}</p></div>}
        <div className="hr" />
        <div>
          <h3 style={{ marginBottom: 16 }}>Activity</h3>
          <div className="activity">
            {w.map((f) => {
              const p = testerOf(s, f.testerId);
              return (
                <div key={f.id} className="act-row">
                  <Avatar t={p} />
                  <div>
                    <div className="small"><b style={{ fontWeight: 500 }}>{p?.name}</b> <span className="muted">reported it · {p?.env.browser} · {p?.env.os} · {p?.env.device} · {ago(f.at)}</span></div>
                    <div className="quote">{f.text}</div>
                    {followUps(f).map(({ q, a }) => (
                      <div key={a.id} className="qa">
                        {q && <p><span className="muted">{q.from === "manager" ? asker : "Dumpling"} asked:</span> {q.text}</p>}
                        <p><span className="muted">{first(p)} {q ? "answered" : "added"}:</span> {a.text}</p>
                      </div>
                    ))}
                    <Captured f={f} />
                  </div>
                </div>
              );
            })}
            <div className="act-row">
              <span className="hmark round"><Sparkles size={13} /></span>
              <div className="small act-line"><b style={{ fontWeight: 500 }}>Dumpling</b> <span className="muted">drafted this ticket from {w.length} {w.length === 1 ? "report" : "reports"}</span></div>
            </div>
            <div className="act-row">
              <Avatar t={{ name: manager }} />
              <div className="small act-line"><b style={{ fontWeight: 500 }}>{manager}</b> <span className="muted">approved it{t.edited.length ? ` and changed the ${t.edited.join(", ")}` : " as drafted"} · {ago(t.createdAt)}</span></div>
            </div>
            {(t.history ?? []).map((h, i) => (
              <div key={i} className="act-row">
                <span className="tk-hist-icon"><TicketStatus status={h.to} /></span>
                <div className="small act-line"><b style={{ fontWeight: 500 }}>{h.by}</b> <span className="muted">{historyWords(h)} · {ago(h.at)}</span></div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <aside className="issue-side">
        <div className="prop"><span>Status</span><span className="row"><TicketStatus status={status} />{WORDS[status]}</span></div>
        <Move t={t} role={s.me.role} />
        <div className="prop"><span>Priority</span><span className="row"><Priority sev={t.severity} />{SEV[t.severity].label}</span></div>
        <div className="prop top"><span>Why</span><span className="small" style={{ color: "var(--text-2)" }}>{t.severityWhy}</span></div>
        <div className="hr" />
        <div className="prop"><span>Reported by</span><span className="row"><span className="avatars">{w.slice(0, 5).map((f) => <Avatar key={f.id} t={testerOf(s, f.testerId)} size="sm" />)}</span>{w.length}</span></div>
        <div className="prop top"><span>Seen on</span><span className="row wrap" style={{ gap: 4 }}>{browsers.map((b) => <span key={b} className="pill">{b}</span>)}</span></div>
        {step?.script && <div className="prop top"><span>Found in</span><span className="small">{step.label}</span></div>}
        <div className="hr" />
        <div className="prop"><span>Approved by</span><span className="row"><Avatar t={{ name: manager }} size="sm" />{manager}</span></div>
        <div className="prop"><span>Drafted by</span><span className="row"><Sparkles size={13} color="var(--accent)" />Dumpling</span></div>
        <SendTo t={t} conn={conn} />
      </aside>
    </div>
  );
}

function historyWords(h: NonNullable<Ticket["history"]>[number]) {
  // "GitHub marked it fixed", not "GitHub marked it fixed in GitHub".
  const from = h.via && h.via !== "dumpling" && h.by !== NAMES[h.via] ? ` in ${NAMES[h.via]}` : "";
  if (h.to === "fixed") return `marked it fixed${from}`;
  if (h.to === "in-progress") return `started on it${from}`;
  if (h.to === "verified") return h.via === "dumpling" ? "confirmed the fix" : `marked it verified${from}`;
  if (h.to === "reopened") return `reopened it${from}`;
  return `moved it back to open${from}`;
}

/** The fix, checked by the people who found it: who's confirmed, who's still seeing it, who hasn't answered. */
function Retest({ s, t }: { s: State; t: Ticket }) {
  const { ask, cannot } = witnessesOf(s, t);
  const results = t.retest?.results ?? {};
  const yes = ask.filter((p) => results[p.testerId]?.ok).length;
  const no = ask.filter((p) => results[p.testerId] && !results[p.testerId]!.ok).length;
  const status = t.status ?? "open";
  const line =
    status === "reopened" ? `Still broken for ${no} ${no === 1 ? "person" : "people"}. Back with the team.`
    : status === "verified" ? (yes ? `Verified: ${yes} of ${ask.length} confirmed the fix.` : "Verified by a manager.")
    : ask.length ? `${yes} of ${ask.length} confirmed so far.`
    : "Nobody who saw it can be asked here, so a manager decides.";
  return (
    <div className={`retest ${status}`}>
      <div className="retest-head">
        <b>Checked again by the people who saw it</b>
        <span className="small muted">{t.retest ? `Asked ${ago(t.retest.askedAt)}` : ""}</span>
      </div>
      <p className="small">{line}</p>
      {ask.length > 0 && (
        <ul className="retest-list">
          {ask.map((p) => {
            const r = results[p.testerId];
            return (
              <li key={p.testerId}>
                <Avatar t={{ name: p.name }} size="sm" />
                <span className="nm">{p.name}</span>
                <span className={`rs ${r ? (r.ok ? "ok" : "no") : ""}`}>{r ? (r.ok ? <><Check size={12} />Fixed for them</> : <><RotateCcw size={12} />Still broken</>) : status === "reopened" ? "Asked again after the next fix" : "Not answered yet"}</span>
                {r?.note && <span className="note-line">“{r.note}”</span>}
              </li>
            );
          })}
        </ul>
      )}
      {cannot > 0 && <p className="small muted">{cannot === 1 ? "1 more person" : `${cannot} more people`} reported it through your app’s widget or a connected tool, so they can’t be asked here. You decide for them.</p>}
    </div>
  );
}

/** Move a ticket on. Developers start and fix; a manager can also verify without the testers, or reopen. */
function Move({ t, role }: { t: Ticket; role: string }) {
  const { refresh, toast } = useStore();
  const [busy, setBusy] = useState<TStatus | null>(null);
  const status = t.status ?? "open";
  const manager = role === "manager";
  const can: { to: TStatus; label: string; primary?: boolean; confirm?: string }[] = [];
  if (status === "open" || status === "reopened") can.push({ to: "in-progress", label: "Start" });
  if (status === "open" || status === "in-progress" || status === "reopened") can.push({ to: "fixed", label: "Mark fixed", primary: true });
  if (status === "fixed" && manager) can.push({ to: "verified", label: "Mark verified", confirm: "Mark it verified without waiting for everyone who saw it? This goes in the decision log." });
  if ((status === "fixed" || status === "verified") && manager) can.push({ to: "reopened", label: "Reopen", confirm: "Reopen it? The linked issues are reopened too." });
  if (!can.length) return null;

  async function go(to: TStatus, ask?: string) {
    if (ask && !confirm(ask)) return;
    setBusy(to);
    try {
      await post("/api/tickets/status", { ticketId: t.id, to });
      await refresh();
      toast(to === "fixed" ? "Marked fixed. The people who saw it are asked to check again." : `${t.id} is ${SHORT[to].toLowerCase()}.`);
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <div className="prop"><span /><span className="row wrap tk-move">
      {can.map((c) => (
        <button key={c.to} className={`btn sm${c.primary ? " primary" : ""}`} disabled={!!busy} onClick={() => go(c.to, c.confirm)}>{busy === c.to ? <Dots /> : c.label}</button>
      ))}
    </span></div>
  );
}

/** Send the ticket on, or show where it went and where it is there. A ticket is sent at most once per place. */
function SendTo({ t, conn }: { t: Ticket; conn: Conn | null }) {
  const { refresh, toast } = useStore();
  const [busy, setBusy] = useState<Tracker | null>(null);
  const targets = TRACKERS.filter((x) => t.pushed?.[x] || conn?.[x]);
  if (!conn && !targets.length) return null;

  async function send(target: Tracker) {
    setBusy(target);
    try {
      const r = await post<{ ref: string; url: string }>("/api/tickets/push", { ticketId: t.id, target });
      await refresh();
      toast(`Sent to ${NAMES[target]} as ${r.ref}.`);
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <>
      <div className="hr" />
      {targets.map((x) => {
        const done = t.pushed?.[x];
        return (
          <div key={x} className={`prop${done ? " top" : ""}`}>
            <span>{NAMES[x]}</span>
            {done ? (
              <span className="tk-remote">
                <a className="link row" style={{ gap: 4 }} href={done.url} target="_blank" rel="noreferrer">{done.ref}<ArrowUpRight size={12} /></a>
                {(done.state || done.syncedAt) && <span className="small muted">{done.state ?? ""}{done.state && done.syncedAt ? " · " : ""}{done.syncedAt ? `checked ${ago(done.syncedAt)}` : ""}</span>}
              </span>
            ) : (
              <button className="btn sm" disabled={!!busy} onClick={() => send(x)}>{busy === x ? <Dots /> : <Send size={12} />}Send to {conn?.[x]}</button>
            )}
          </div>
        );
      })}
      {!targets.length && conn?.manager && (
        <div className="prop"><span>Send to</span><Link href="/settings/integrations" className="link small">Connect a tracker</Link></div>
      )}
    </>
  );
}
