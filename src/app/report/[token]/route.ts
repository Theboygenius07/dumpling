import { db } from "@/lib/docs";
import { CALL_WORDS, COVERAGE_MIN, DECISION_WORDS, changesSince, cycleLabel, readiness, type Call, type Problem, type Readiness, type Snapshot } from "@/lib/readiness";
import { marksOf } from "@/lib/runs";
import { read } from "@/lib/store";
import type { Signoff } from "@/lib/types";

export const dynamic = "force-dynamic";

// The read-only release report behind a share link, for a client or a
// stakeholder without an account. A plain document, outside the app: no
// sidebar, no sign-in, nothing to click but print. The manager can turn the
// link off at any time, and then it opens nothing.

const esc = (x: unknown) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London", timeZoneName: "short" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
const SEV_WORDS: Record<string, string> = { blocker: "Blocker", major: "Major", minor: "Minor", cosmetic: "Cosmetic" };
const RESULT_WORDS: Record<string, string> = { passed: "Passed", failed: "Failed", off: "Felt off", "not-run": "Not run" };
const STATUS_WORDS: Record<string, string> = { open: "Open", "in-progress": "In progress", reopened: "Reopened", fixed: "Fixed, awaiting retest", verified: "Verified" };
const TONE: Record<Call | Signoff["decision"], string> = { ready: "good", go: "good", risks: "warn", "go-with-risks": "warn", "not-ready": "bad", "no-go": "bad" };

const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow" };

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const link = /^[A-Za-z0-9_-]{16,64}$/.test(token) ? await db().get<{ ws: string }>("reports", token) : null;
  const s = link ? await read(link.ws) : null;
  if (!link || !s) return new Response(page("Report not found", `<main><h1>This link doesn’t open a report</h1><p class="muted">It may have been turned off. Ask the person who sent it for a new one.</p></main>`), { status: 404, headers });
  const r = readiness(s, await marksOf(link.ws, s));
  const latest = [...(s.signoffs ?? [])].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
  return new Response(page(`${s.cycle.product}: release report`, body(r, latest)), { headers });
}

function rows(list: Problem[], extra?: (p: Problem) => string) {
  return list.map((p) => `<div class="row"><span class="sev ${esc(p.severity)}">${esc(SEV_WORDS[p.severity])}</span><span class="id">${esc(p.id)}</span><span class="grow">${esc(p.title)}</span><span class="meta">${esc(extra ? extra(p) : STATUS_WORDS[p.status])}</span></div>`).join("");
}

function body(r: Readiness, latest: Signoff | null) {
  const changes = latest ? changesSince(latest.snapshot as Partial<Snapshot>, r.numbers) : [];
  const decision = latest
    ? `<section class="decision ${TONE[latest.decision]}">
        <div class="label">Release decision</div>
        <div class="call">${esc(DECISION_WORDS[latest.decision])}</div>
        <p>Signed off by <b>${esc(latest.name)}</b> on ${esc(when(latest.at))}.</p>
        <p class="note">${esc(latest.note)}</p>
        ${changes.length ? `<p class="muted">Since then: ${esc(changes.map((c) => c.text).join("; "))}.</p>` : `<p class="muted">Nothing has changed since.</p>`}
      </section>`
    : `<section class="decision"><div class="label">Release decision</div><div class="call">Not signed off yet</div><p class="muted">The team hasn’t made the call. The evidence so far is below.</p></section>`;
  const reasons = r.why.length ? `<ul>${r.why.map((w) => `<li class="${TONE[w.call]}">${esc(w.text)}</li>`).join("")}</ul>` : `<p>No blockers or majors open, ${r.numbers.stepsRun} of ${n(r.numbers.steps, "step")} run, and every note decided.</p>`;
  const x = r.numbers;
  const scripts = r.coverage.scripts.map((sc) => `<div class="row"><span class="grow"><b>${esc(sc.title)}</b> <span class="muted">· ${esc(sc.area)}</span></span><span class="cells">${sc.rows.map((st) => `<i class="${st.result}" title="Step ${st.n}: ${RESULT_WORDS[st.result]}"></i>`).join("")}</span><span class="meta">${sc.run} of ${sc.steps} run</span></div>`).join("");
  const { awaiting, reopened, verified } = r.retest;
  return `<main>
    <header><img src="/icon.svg" width="22" height="22" alt=""><b>dumpling</b><span class="grow"></span><span class="muted">Release report · ${esc(when(r.at))}</span></header>
    <div class="eyebrow">${esc(cycleLabel(r.product, r.cycle.name))} · ${esc(day(r.cycle.startedAt))} to ${esc(day(r.cycle.endsAt))}</div>
    <h1>Can we release?</h1>
    ${decision}
    <section><h2>The evidence today: ${esc(CALL_WORDS[r.call])}</h2>${reasons}</section>
    <section><h2>Open problems <span class="muted">${n(x.blockers, "blocker")} · ${n(x.majors, "major")} · ${n(x.minors, "minor")} · ${x.cosmetic} cosmetic</span></h2>${r.open.length ? rows(r.open) : `<p class="muted">No open problems.</p>`}</section>
    <section><h2>Fixes and retests <span class="muted">${awaiting.length} awaiting · ${reopened.length} reopened · ${verified.length} verified</span></h2>${rows([...reopened, ...awaiting, ...verified], (p) => `${STATUS_WORDS[p.status]}${p.retest ? `, ${p.retest.ok} of ${p.retest.asked} confirmed` : ""}`) || `<p class="muted">No fixes yet.</p>`}</section>
    <section><h2>Script coverage${x.steps ? ` <span class="muted">${x.stepsRun} of ${n(x.steps, "step")} run · ${x.passed} passed · ${x.failed} failed · ${x.off} felt off</span>` : ""}</h2>${scripts ? `${scripts}
      <p class="muted small">${n(r.coverage.testers.length, "tester")} took part. Each square is one step, showing its worst result: green passed, red failed, orange felt off, grey not run.</p>` : `<p class="muted">No test scripts yet.</p>`}</section>
    <section><h2>Still to decide</h2><p>${r.review.notes ? `${n(r.review.notes, "note")} waiting for the team to read.` : "Every note has been read and decided."} ${r.ideas ? `${n(r.ideas, "idea")} filed for later. Ideas never hold a release.` : ""}</p></section>
    <footer class="muted small">Read-only. Dumpling gathers the evidence with plain rules: any blocker open means Not ready; a major open, a blocker fixed but not retested, under ${Math.round(COVERAGE_MIN * 100)}% of steps run, or notes waiting means Ready with risks. A named person makes the decision.</footer>
  </main>`;
}

function page(title: string, inner: string) {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><style>${CSS}</style></head><body>${inner}</body></html>`;
}

const CSS = `
:root { --bg: #fff; --sub: #faf8f5; --text: #1c1914; --text-2: #565049; --text-3: #6c665e; --border: rgba(48,36,20,.12); --green: #2f9e6a; --red: #d6453b; --orange: #df7a24; --grey: #e6e1d9; --warn-soft: #fdf2e7; --bad-soft: #fcebea; --good-soft: #eaf6ef; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg: #161412; --sub: #1c1a17; --text: #f3eee7; --text-2: #b5aea4; --text-3: #8f887e; --border: rgba(255,244,228,.13); --grey: #2e2a26; --warn-soft: #2a1f14; --bad-soft: #2a1716; --good-soft: #14241b; } }
@media print { :root { --bg: #fff; --sub: #faf8f5; --text: #1c1914; --text-2: #4a453f; --text-3: #6c665e; --border: rgba(48,36,20,.18); --grey: #e6e1d9; --warn-soft: #fdf2e7; --bad-soft: #fcebea; --good-soft: #eaf6ef; } @page { size: A4; margin: 16mm 14mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } section, .row { break-inside: avoid; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 14px/1.5 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
main { max-width: 820px; margin: 0 auto; padding: 32px 24px 64px; }
header { display: flex; align-items: center; gap: 8px; padding-bottom: 12px; margin-bottom: 28px; border-bottom: 1px solid var(--border); font-size: 13px; }
header img { border-radius: 6px; }
header b { font-size: 16px; letter-spacing: -.02em; }
.grow { flex: 1; min-width: 0; }
.muted { color: var(--text-3); font-weight: 400; }
.small { font-size: 12px; }
.eyebrow, .label { font-size: 12px; font-weight: 500; color: var(--text-3); }
h1 { margin: 6px 0 20px; font-size: 30px; line-height: 1.15; letter-spacing: -.035em; }
h2 { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; margin: 0 0 8px; font-size: 15px; letter-spacing: -.01em; }
h2 .muted { font-size: 12px; }
section { margin-top: 24px; }
.decision { margin-top: 0; padding: 18px 20px; border-radius: 12px; background: var(--sub); box-shadow: inset 0 0 0 1px var(--border); }
.decision.good { background: var(--good-soft); } .decision.warn { background: var(--warn-soft); } .decision.bad { background: var(--bad-soft); }
.decision .call { margin: 2px 0 8px; font-size: 26px; font-weight: 650; letter-spacing: -.03em; }
.decision p { margin: 4px 0; }
.note { white-space: pre-wrap; }
ul { margin: 0; padding: 0; list-style: none; }
li { position: relative; padding: 6px 0 6px 18px; border-top: 1px solid var(--border); font-weight: 500; }
li:first-child { border-top: 0; }
li::before { content: ""; position: absolute; left: 0; top: 13px; width: 8px; height: 8px; border-radius: 50%; background: var(--text-3); }
li.bad::before { background: var(--red); } li.warn::before { background: var(--orange); } li.good::before { background: var(--green); }
.row { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 6px 0; border-top: 1px solid var(--border); }
.id { width: 64px; flex: none; color: var(--text-3); font-size: 13px; font-variant-numeric: tabular-nums; }
.sev { width: 72px; flex: none; font-size: 12px; font-weight: 600; color: var(--text-2); }
.sev.blocker { color: var(--red); } .sev.major { color: var(--orange); }
.meta { flex: none; font-size: 13px; color: var(--text-3); text-align: right; }
.cells { display: inline-flex; gap: 3px; flex: none; }
.cells i { width: 11px; height: 11px; border-radius: 3px; background: var(--grey); }
.cells i.passed { background: var(--green); } .cells i.failed { background: var(--red); } .cells i.off { background: var(--orange); }
footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid var(--border); }
@media (max-width: 600px) { .row { flex-wrap: wrap; } .row .grow { flex-basis: 100%; order: 3; } }
`;
