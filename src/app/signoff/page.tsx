"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, CircleCheck, CircleX, Copy, Download, Link2, TriangleAlert } from "lucide-react";
import type { Signoff, Severity } from "@/lib/types";
import { CALL_WORDS, COVERAGE_MIN, DECISION_WORDS, cycleLabel, type Call, type Change, type Problem, type Readiness, type ScriptRow, type StepResult } from "@/lib/readiness";
import { Avatar, Dots, Empty, Priority, SEV, Wordmark, ago, post, useStore } from "../ui";
import "../signoff.css";

// Can we release? The evidence, Dumpling's reading of it by plain rules, and a
// named person's decision, kept with the numbers it was made on.

type Past = Signoff & { changes: Change[] };
type Since = { blockers: number; majors: number; tickets: number; notes: number; reopened: number } | null;
type Data = { readiness: Readiness; signoffs: Past[]; since: Since; canSign: boolean; share: { url: string; at: string } | null };

const STATUS_WORDS: Record<string, string> = { open: "Open", "in-progress": "In progress", reopened: "Reopened", fixed: "Fixed, awaiting retest", verified: "Verified" };
const RESULT_WORDS: Record<StepResult, string> = { passed: "Passed", failed: "Failed", off: "Felt off", "not-run": "Not run" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

function CallMark({ call, size = 16 }: { call: Call | Signoff["decision"]; size?: number }) {
  if (call === "ready" || call === "go") return <CircleCheck size={size} className="so-ic good" aria-hidden />;
  if (call === "risks" || call === "go-with-risks") return <TriangleAlert size={size} className="so-ic warn" aria-hidden />;
  return <CircleX size={size} className="so-ic bad" aria-hidden />;
}

export default function SignoffPage() {
  const { s, toast } = useStore();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const last = useRef({ sig: "", at: 0 });

  const load = useCallback(async () => {
    const res = await fetch("/api/signoff", { cache: "no-store" }).catch(() => null);
    if (!res) return;
    const j = await res.json().catch(() => null);
    if (!res.ok) { setErr(j?.message ?? "That didn’t load."); return; }
    setErr(null);
    setD(j);
  }, []);

  // The app's store polls every few seconds. Reload when something that moves the numbers changed, or every 15 seconds.
  const sig = s ? `${s.workspace}|${s.feedback.length}|${s.feedback.filter((f) => f.status === "new").length}|${s.tickets.map((t) => t.status).join(",")}|${s.groups.length}|${(s.signoffs ?? []).length}` : "";
  useEffect(() => {
    if (!sig) return;
    const t = Date.now();
    if (sig === last.current.sig && t - last.current.at < 15_000) return;
    last.current = { sig, at: t };
    load();
  }, [sig, s, load]);

  if (!s || (!d && !err)) return <div className="page loading"><Dots /></div>;
  if (!d) return <div className="page"><div className="panel"><Empty title="The sign-off didn’t open">{err}</Empty></div></div>;

  const r = d.readiness;
  const latest = d.signoffs[0] ?? null;
  const printed = when(new Date().toISOString());

  return (
    <div className="page w-lg so-page">
      <div className="so-print-head" aria-hidden>
        <Wordmark size={18} />
        <span className="grow" />
        <span>Release sign-off · printed {printed}</span>
      </div>

      <div className="head">
        <div>
          <div className="eyebrow">{cycleLabel(r.product, r.cycle.name)} · {day(r.cycle.startedAt)} to {day(r.cycle.endsAt)}</div>
          <h1>Can we release?</h1>
          <p>Everything this cycle found, in one place. Dumpling reads the evidence with plain rules. A named person makes the call, and it’s kept with the numbers it was made on.</p>
        </div>
        <div className="row head-aside so-actions">
          {d.canSign && <ShareButton share={d.share} onChange={(share) => setD({ ...d, share })} toast={toast} />}
          <button className="btn" onClick={() => print()}><Download size={14} />Download PDF</button>
        </div>
      </div>

      <div className="stack-16">
        {d.share && d.canSign && <ShareRow share={d.share} onChange={(share) => setD({ ...d, share })} toast={toast} />}
        {latest && <SinceLine latest={latest} since={d.since} />}

        <div className="panel pad so-reading">
          <div className="so-verdict">
            <CallMark call={r.call} size={22} />
            <div className="grow">
              <div className="label">Dumpling’s reading of the evidence</div>
              <div className={`so-call ${r.call}`}>{CALL_WORDS[r.call]}</div>
            </div>
          </div>
          {r.why.length ? (
            <ul className="so-reasons">
              {r.why.map((w) => <li key={w.text}><CallMark call={w.call} size={14} />{w.text}</li>)}
            </ul>
          ) : (
            <p className="so-clear">No blockers or majors open, {r.numbers.stepsRun} of {n(r.numbers.steps, "step")} run, and Review is clear.</p>
          )}
          {r.notes.length > 0 && (
            <>
              <div className="label so-sub">Worth knowing, not part of the call</div>
              <ul className="so-notes">{r.notes.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
          <p className="small muted so-rules">
            The rules: any blocker open or reopened means Not ready. A major open, a blocker fixed but not yet retested, under {Math.round(COVERAGE_MIN * 100)}% of steps run, or notes still in Review means Ready with risks. Otherwise, Ready. Ideas, minor and cosmetic problems never hold a release.
          </p>
        </div>

        <Problems r={r} />
        <Retests r={r} />
        <Coverage r={r} />
        <Review r={r} />

        {d.canSign ? <Decide r={r} me={s.me.name} onDone={load} toast={toast} /> : (
          <p className="small muted so-actions">Only a UAT manager can sign off. You’re seeing the same report they sign.</p>
        )}

        <History list={d.signoffs} />
        <SignatureBlock latest={latest} r={r} />
      </div>
    </div>
  );
}

// ---------- the sections ----------

function Section({ title, aside, children, className = "" }: { title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel so-sec ${className}`}>
      <div className="lhead so-head"><h3>{title}</h3>{aside && <span className="aside">{aside}</span>}</div>
      {children}
    </section>
  );
}

function ProblemRow({ p, extra }: { p: Problem; extra?: React.ReactNode }) {
  return (
    <Link href={`/tickets?id=${encodeURIComponent(p.id)}`} className="so-prow">
      <Priority sev={p.severity} />
      <span className="id">{p.id}</span>
      <span className="grow ttl">{p.title}</span>
      <span className="so-meta">{extra ?? STATUS_WORDS[p.status]}</span>
      <span className="so-meta so-wit">{n(p.witnesses, "tester")}</span>
    </Link>
  );
}

function Problems({ r }: { r: Readiness }) {
  const by: [Severity, number][] = [["blocker", r.numbers.blockers], ["major", r.numbers.majors], ["minor", r.numbers.minors], ["cosmetic", r.numbers.cosmetic]];
  return (
    <Section title="Open problems" aside={by.map(([k, v]) => `${k === "cosmetic" ? "Cosmetic" : `${SEV[k].label}s`} ${v}`).join(" · ")}>
      {r.open.length ? r.open.map((p) => <ProblemRow key={p.id} p={p} />) : <p className="so-none">No open problems. {r.numbers.tickets ? "Every ticket is fixed or verified." : "No tickets have been made this cycle."}</p>}
    </Section>
  );
}

function Retests({ r }: { r: Readiness }) {
  const { awaiting, reopened, verified } = r.retest;
  const progress = (p: Problem) => (p.retest ? `${p.retest.ok} of ${p.retest.asked} confirmed${p.retest.broken ? `, ${p.retest.broken} still broken` : ""}` : "Retest not asked yet");
  return (
    <Section title="Fixes and retests" aside={`${awaiting.length} awaiting · ${reopened.length} reopened · ${verified.length} verified`}>
      {!awaiting.length && !reopened.length && !verified.length ? (
        <p className="so-none">No fixes yet. When a ticket is marked fixed, the testers who saw it are asked to retest, and their answers land here.</p>
      ) : (
        <>
          {reopened.length > 0 && <div className="so-group">Reopened after a fix</div>}
          {reopened.map((p) => <ProblemRow key={p.id} p={p} extra={progress(p)} />)}
          {awaiting.length > 0 && <div className="so-group">Fixed, awaiting retest</div>}
          {awaiting.map((p) => <ProblemRow key={p.id} p={p} extra={progress(p)} />)}
          {verified.length > 0 && <div className="so-group">Verified by the testers who saw it</div>}
          {verified.map((p) => <ProblemRow key={p.id} p={p} extra={p.retest ? `${p.retest.ok} of ${p.retest.asked} confirmed` : "Verified"} />)}
        </>
      )}
    </Section>
  );
}

function Cells({ sc }: { sc: ScriptRow }) {
  return (
    <span className="so-cells" role="img" aria-label={`${sc.title}: ${sc.passed} passed, ${sc.failed} failed, ${sc.off} felt off, ${sc.notRun} not run`}>
      {sc.rows.map((st) => <i key={st.id} className={st.result} title={`Step ${st.n}: ${st.action}${/[.!?”"]$/.test(st.action) ? "" : "."} ${RESULT_WORDS[st.result]}${st.runs ? `, ${n(st.runs, "tester")}` : ""}`} />)}
    </span>
  );
}

function Coverage({ r }: { r: Readiness }) {
  const { scripts, testers } = r.coverage;
  const x = r.numbers;
  return (
    <Section title="Script coverage" aside={x.steps ? `${x.stepsRun} of ${n(x.steps, "step")} run · ${x.passed} passed · ${x.failed} failed · ${x.off} felt off` : undefined}>
      {r.empty.scripts ? (
        <p className="so-none">No test scripts yet, so there’s nothing to cover. <Link className="link" href="/settings/scripts">Write the first script</Link></p>
      ) : (
        <>
          {scripts.map((sc) => (
            <div key={sc.id} className="so-srow">
              <span className="grow so-sname"><b>{sc.title}</b><span className="muted"> · {sc.area}</span></span>
              <Cells sc={sc} />
              <span className="so-meta so-num">{sc.run} of {sc.steps} run</span>
              <span className="so-meta so-gap" title={sc.missingOn.length ? `Not run on ${sc.missingOn.join(", ")}` : undefined}>{sc.missingOn.length ? `Not run on ${sc.missingOn.join(", ")}` : sc.testers ? n(sc.testers, "tester") : "Nobody yet"}</span>
            </div>
          ))}
          <div className="so-legend small muted">
            <span><i className="passed" />Passed</span><span><i className="failed" />Failed</span><span><i className="off" />Felt off</span><span><i className="not-run" />Not run</span>
            <span className="grow" />
            <span>A step counts once any tester has run it. Its worst result shows.</span>
          </div>
          <div className="so-group">By tester</div>
          {r.empty.testers ? (
            <p className="so-none">No one has tested yet. <Link className="link" href="/settings/people">Invite testers</Link></p>
          ) : (
            testers.map((t) => (
              <div key={t.id} className="so-trow">
                <Avatar t={t} size="sm" />
                <span className="grow clip"><b>{t.name}</b><span className="muted"> · {t.setup}</span></span>
                <span className="so-meta so-num">{t.run} of {n(t.of, "step")}</span>
                <span className="so-meta so-num">{t.failed ? n(t.failed, "failure") : "No failures"}</span>
                <span className="so-meta so-age">{t.lastAt ? ago(t.lastAt) : "Not started"}</span>
              </div>
            ))
          )}
        </>
      )}
    </Section>
  );
}

function Review({ r }: { r: Readiness }) {
  return (
    <Section title="Still to decide">
      <div className="so-kv">
        <span>{r.review.notes ? `${n(r.review.notes, "note")} waiting in Review${r.review.maybeBlockers ? `, including ${n(r.review.maybeBlockers, "possible blocker")}` : ""}` : "Review is clear"}</span>
        {r.review.notes > 0 && <Link className="link so-actions" href="/review">Go to Review<ArrowUpRight size={12} /></Link>}
      </div>
      <div className="so-kv">
        <span>{r.ideas ? `${n(r.ideas, "idea")} in the backlog. Ideas never hold a release.` : "No ideas filed this cycle"}</span>
        {r.ideas > 0 && <Link className="link so-actions" href="/ideas">See ideas<ArrowUpRight size={12} /></Link>}
      </div>
    </Section>
  );
}

// ---------- the decision ----------

function Decide({ r, me, onDone, toast }: { r: Readiness; me: string; onDone: () => Promise<void>; toast: (m: string) => void }) {
  const [decision, setDecision] = useState<Signoff["decision"] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const goBlocked = decision === "go" && r.call !== "ready";
  const place: Record<Signoff["decision"], string> = {
    go: "What this rests on, e.g. “All 3 scripts passed on Chrome and Safari. Client confirmed on Friday’s call.”",
    "go-with-risks": "Name the risks you’re accepting and why, e.g. “CH-104 only affects Firefox, under 2% of users. Fix ships next week.”",
    "no-go": "What has to change before you’d say go, e.g. “CH-101 must be fixed and retested on Safari.”",
  };

  async function sign() {
    if (!decision) return;
    setBusy(true);
    setMsg(null);
    try {
      await post("/api/signoff", { decision, note });
      setDecision(null);
      setNote("");
      await onDone();
      toast(`Signed off: ${DECISION_WORDS[decision]}.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "That didn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel pad so-decide">
      <h3>Your call</h3>
      <p className="small muted" style={{ marginTop: 4 }}>Saved with your name, the time and the numbers above. A sign-off is never edited; a new one is added on top.</p>
      <div className="seg so-seg" role="radiogroup" aria-label="Decision">
        {(["go", "go-with-risks", "no-go"] as const).map((k) => (
          <button key={k} role="radio" aria-checked={decision === k} className={decision === k ? "on" : ""} onClick={() => { setDecision(k); setMsg(null); }}>
            <CallMark call={k} size={14} />{DECISION_WORDS[k]}
          </button>
        ))}
      </div>
      {goBlocked && <p className="small so-warn">Dumpling’s reading is {CALL_WORDS[r.call]}. To release anyway, choose Go with risks and name the risks you accept.</p>}
      {decision === "go-with-risks" && r.reasons.length > 0 && (
        <div className="so-accept">
          <span className="label">Add a risk to your note</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {r.reasons.map((x) => (
              <button key={x} className="chipbtn" onClick={() => setNote((v) => (v.trim() ? `${v.trim()}\nAccepting: ${x}.` : `Accepting: ${x}.`))}>{x}</button>
            ))}
          </div>
        </div>
      )}
      {decision && (
        <label className="field" style={{ marginTop: 16 }}>
          <span className="label">Note</span>
          <textarea className="textarea" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder={place[decision]} maxLength={2000} />
        </label>
      )}
      {msg && <p className="small so-warn" role="alert">{msg}</p>}
      <div className="row between wrap so-signrow">
        <span className="small muted">Signing as <b className="so-ink">{me}</b>, {when(new Date().toISOString())}</span>
        <button className="btn primary" disabled={!decision || goBlocked || note.trim().length < 3 || busy} onClick={sign}>
          {busy ? <Dots /> : <Check size={14} />}Sign off
        </button>
      </div>
    </section>
  );
}

function History({ list }: { list: Past[] }) {
  if (!list.length) return null;
  return (
    <Section title="Sign-off history" aside={n(list.length, "decision")}>
      {list.map((x, i) => {
        const snap = x.snapshot as { call?: Call; reasons?: string[] };
        return (
          <div key={x.id} className="so-hist">
            <div className="row wrap" style={{ gap: 8 }}>
              <CallMark call={x.decision} />
              <b>{DECISION_WORDS[x.decision]}</b>
              <span className="muted small">by {x.name}, {when(x.at)}</span>
              {i === 0 && <span className="pill sm">Latest</span>}
            </div>
            <p className="so-note">{x.note}</p>
            <div className="small muted">
              {snap.call && <>Dumpling’s reading then: {CALL_WORDS[snap.call]}{snap.reasons?.length ? ` (${snap.reasons.join("; ")})` : ""}. </>}
              {x.changes.length ? <>Since then: {x.changes.map((c, k) => <span key={c.key} className={c.better ? "so-better" : "so-worse"}>{k ? "; " : ""}{c.text}</span>)}.</> : "Nothing has changed since."}
            </div>
          </div>
        );
      })}
    </Section>
  );
}

function SinceLine({ latest, since }: { latest: Past; since: Since }) {
  const bits: string[] = [];
  if (since?.blockers) bits.push(n(since.blockers, "new blocker"));
  if (since?.majors) bits.push(n(since.majors, "new major"));
  if (since?.reopened) bits.push(n(since.reopened, "fix reopened", "fixes reopened"));
  const other = (since?.tickets ?? 0) - (since?.blockers ?? 0) - (since?.majors ?? 0);
  if (other > 0) bits.push(n(other, "other new ticket"));
  if (!bits.length && since?.notes) bits.push(n(since.notes, "new note"));
  const worse = !!(since?.blockers || since?.majors || since?.reopened);
  return (
    <div className={`so-since${worse ? " worse" : ""}`} role="status">
      <CallMark call={latest.decision} />
      <span>
        Signed off <b>{DECISION_WORDS[latest.decision]}</b> on {day(latest.at)} by {latest.name}.{" "}
        {bits.length ? <>{bits.join(", ")} since.</> : "Nothing new since."}
      </span>
    </div>
  );
}

/** Only on paper: who decided, what, when, and room for a client's countersignature. */
function SignatureBlock({ latest, r }: { latest: Past | null; r: Readiness }) {
  return (
    <section className="so-sign" aria-hidden>
      <h3>Decision</h3>
      {latest ? (
        <dl>
          <dt>Decision</dt><dd>{DECISION_WORDS[latest.decision]}</dd>
          <dt>Signed by</dt><dd>{latest.name}</dd>
          <dt>On</dt><dd>{when(latest.at)}</dd>
          <dt>Note</dt><dd className="so-pre">{latest.note}</dd>
          <dt>Evidence then</dt><dd>{CALL_WORDS[(latest.snapshot as { call?: Call }).call ?? r.call]}</dd>
        </dl>
      ) : <p>Not signed off yet. Dumpling’s reading today: {CALL_WORDS[r.call]}.</p>}
      <div className="so-lines">
        <div><span>Accepted by</span></div>
        <div><span>Signature</span></div>
        <div><span>Date</span></div>
      </div>
    </section>
  );
}

// ---------- sharing ----------

function ShareButton({ share, onChange, toast }: { share: Data["share"]; onChange: (s: Data["share"]) => void; toast: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (share) return null;
  return (
    <button className="btn" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const r = await post<{ share: Data["share"] }>("/api/signoff", { action: "share" });
        onChange(r.share);
        toast("Share link made. Anyone with it can read the report.");
      } catch (e) { toast(e instanceof Error ? e.message : "That didn’t work."); } finally { setBusy(false); }
    }}><Link2 size={14} />Share with a client</button>
  );
}

function ShareRow({ share, onChange, toast }: { share: NonNullable<Data["share"]>; onChange: (s: Data["share"]) => void; toast: (m: string) => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="panel pad so-share so-actions">
      <div className="grow">
        <div className="label">Read-only link, no account needed</div>
        <input className="input" readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
      </div>
      <button className="btn" onClick={async () => { await navigator.clipboard.writeText(share.url).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1600); }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}
      </button>
      <button className="btn ghost" onClick={async () => {
        const r = await post<{ share: Data["share"] }>("/api/signoff", { action: "unshare" }).catch(() => null);
        if (r) { onChange(r.share); toast("Link turned off. It no longer opens."); }
      }}>Turn off</button>
    </div>
  );
}
