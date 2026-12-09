import type { Feedback, Group, Severity, Signoff, Store, Ticket, Verdict } from "./types";

// "Can we release?" Dumpling never answers that itself: a named person does, on
// the sign-off page. What it does is gather the evidence and say, with plain
// rules and no model, what that evidence suggests. Every rule is below, and the
// thresholds are named so they can be read and changed in one place.

/** Under this share of script steps run by at least one tester, a release carries a risk. */
export const COVERAGE_MIN = 0.8;
/** An open ticket at one of these severities means "Not ready". */
export const BLOCKING: Severity[] = ["blocker"];
/** An open ticket at one of these severities means "Ready with risks". */
export const RISKY: Severity[] = ["major"];
/** How many "not run on this browser" gaps to name before summing up the rest. */
export const ENV_GAPS_SHOWN = 3;

export type Call = "ready" | "risks" | "not-ready";
export const CALL_WORDS: Record<Call, string> = { ready: "Ready", risks: "Ready with risks", "not-ready": "Not ready" };
export const DECISION_WORDS: Record<Signoff["decision"], string> = { go: "Go", "go-with-risks": "Go with risks", "no-go": "No-go" };

/** A pass the tester pressed without writing a note. Kept beside the workspace, by tester and step. */
export type Marks = Record<string, Record<string, { v: Verdict; at: string }>>;

export type StepResult = "passed" | "failed" | "off" | "not-run";
export type StepRow = { id: string; n: number; action: string; result: StepResult; runs: number; failed: number };
export type ScriptRow = {
  id: string;
  title: string;
  area: string;
  steps: number;
  run: number;
  passed: number;
  failed: number;
  off: number;
  notRun: number;
  testers: number; // how many testers ran at least one step of it
  missingOn: string[]; // browsers some testers use, on which nobody ran this script
  rows: StepRow[];
};
export type TesterRow = { id: string; name: string; setup: string; run: number; of: number; passed: number; failed: number; off: number; lastAt: string | null };
export type Problem = { id: string; title: string; severity: Severity; status: Ticket["status"]; witnesses: number; createdAt: string; retest?: { asked: number; ok: number; broken: number } };

export type Numbers = {
  steps: number;
  stepsRun: number;
  passed: number;
  failed: number;
  off: number;
  blockers: number;
  majors: number;
  minors: number;
  cosmetic: number;
  untriaged: number;
  awaitingRetest: number;
  verified: number;
  reopened: number;
  ideas: number;
  tickets: number;
};

export type Readiness = {
  at: string;
  product: string;
  cycle: { name: string; startedAt: string; endsAt: string };
  call: Call;
  /** The reasons behind the call, worst first. Empty when Ready. */
  reasons: string[];
  /** The same reasons, each with the call it pushes towards. */
  why: { text: string; call: Call }[];
  /** Worth knowing, but not part of the call. */
  notes: string[];
  coverage: { share: number; scripts: ScriptRow[]; testers: TesterRow[] };
  open: Problem[]; // open, in progress or reopened, worst first
  retest: { awaiting: Problem[]; verified: Problem[]; reopened: Problem[] };
  review: { items: number; notes: number; maybeBlockers: number };
  ideas: number;
  numbers: Numbers;
  empty: { scripts: boolean; testers: boolean; runs: boolean };
};

const SEV_W: Record<Severity, number> = { blocker: 4, major: 3, minor: 2, cosmetic: 1 };
const OPEN: Ticket["status"][] = ["open", "in-progress", "reopened"];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const browserOf = (b: string) => b.split(" ")[0] || "Browser";

// A cycle's name often starts with the product's ("Orbit Pay · UAT cycle 1"),
// so the product is named once wherever the two are shown together.
const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The product's name as a whole word anywhere in a cycle's name. */
const named = (product: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escRe(product)}(?![\\p{L}\\p{N}])`, "iu");

/**
 * The cycle's name without the product's in front: "Orbit Pay · UAT cycle 1"
 * becomes "UAT cycle 1". Only when a separator follows, so "chalk beta · UAT
 * cycle 1" for the product "chalk" stays whole.
 */
export function cycleOnly(product: string, name: string): string {
  const p = product.trim();
  const m = p ? name.match(new RegExp(`^${escRe(p)}\\s*(?:[·:|–—-]\\s*|$)`, "iu")) : null;
  if (!m) return name;
  return name.slice(m[0].length).trim() || name;
}

/** The product and the cycle, with the product named once: "Orbit Pay · UAT cycle 1". */
export function cycleLabel(product: string, name: string): string {
  const p = product.trim();
  const c = name.trim();
  if (!p) return c;
  if (!c) return p;
  if (named(p).test(c)) return c;
  return `${p} · ${c}`;
}

/** Each tester's latest result on each step: notes first, then passes pressed without one. The newest wins. */
export function latestMarks(s: Store, marks: Marks = {}): Marks {
  const steps = new Set(s.scripts.flatMap((sc) => sc.steps.map((st) => st.id)));
  const out: Marks = {};
  const put = (t: string, step: string, v: Verdict, at: string) => {
    if (!steps.has(step)) return;
    const row = (out[t] ??= {});
    const was = row[step];
    if (!was || was.at <= at) row[step] = { v, at };
  };
  for (const f of s.feedback) if (f.source === "tester" && f.stepId) put(f.testerId, f.stepId, f.verdict, f.at);
  for (const [t, row] of Object.entries(marks)) for (const [step, m] of Object.entries(row)) put(t, step, m.v, m.at);
  return out;
}

const resultOf = (v: Verdict | undefined): StepResult => (!v ? "not-run" : v === "failed" ? "failed" : v === "off" ? "off" : "passed");

function problemOf(t: Ticket, testerOf: Map<string, string>): Problem {
  const res = Object.values(t.retest?.results ?? {});
  const witnesses = new Set(t.witnessIds.map((id) => testerOf.get(id) ?? id)).size;
  return {
    id: t.id,
    title: t.title,
    severity: t.severity,
    status: t.status,
    witnesses,
    createdAt: t.createdAt,
    ...(t.retest ? { retest: { asked: Math.max(res.length, witnesses), ok: res.filter((r) => r.ok).length, broken: res.filter((r) => !r.ok).length } } : {}),
  };
}

const worstFirst = (a: Problem, b: Problem) => SEV_W[b.severity] - SEV_W[a.severity] || a.createdAt.localeCompare(b.createdAt);

/** The same rule as the Review queue: a case or a loose note with something still new in it. */
function reviewOf(s: Store) {
  const byId = new Map(s.feedback.map((f) => [f.id, f]));
  let items = 0;
  let maybeBlockers = 0;
  for (const g of s.groups) {
    const members = g.memberIds.map((id) => byId.get(id)).filter(Boolean) as Feedback[];
    if (!members.some((f) => f.status === "new")) continue;
    if (g.status === "ticketed") { if (s.tickets.some((t) => t.id === g.ticketId)) items++; continue; }
    if (g.status !== "open") continue;
    items++;
    if (isBugGroup(g, members) && members.some((f) => f.analysis?.severity === "blocker")) maybeBlockers++;
  }
  for (const f of s.feedback) if (f.status === "new" && !f.groupId) items++;
  return { items, notes: s.feedback.filter((f) => f.status === "new").length, maybeBlockers };
}

const isBugGroup = (_g: Group, members: Feedback[]) => {
  const k = members[0]?.analysis?.kind;
  return !k || k === "bug" || k === "unclear";
};

export function readiness(s: Store, marks: Marks = {}): Readiness {
  const latest = latestMarks(s, marks);
  const allSteps = s.scripts.flatMap((sc) => sc.steps);

  // Who is testing: anyone with an account here as a tester, or anyone who has run a step.
  const scripted = s.testers.filter((t) => t.userId || latest[t.id]);
  const browsers = new Map<string, string[]>(); // browser -> tester ids
  for (const t of scripted) {
    const b = browserOf(t.env.browser);
    browsers.set(b, [...(browsers.get(b) ?? []), t.id]);
  }

  const scripts: ScriptRow[] = s.scripts.map((sc) => {
    const rows: StepRow[] = sc.steps.map((st) => {
      const vs = scripted.map((t) => latest[t.id]?.[st.id]?.v).filter(Boolean) as Verdict[];
      const results = vs.map(resultOf);
      const result: StepResult = !vs.length ? "not-run" : results.includes("failed") ? "failed" : results.includes("off") ? "off" : "passed";
      return { id: st.id, n: st.n, action: st.action, result, runs: vs.length, failed: results.filter((r) => r === "failed").length };
    });
    const ran = scripted.filter((t) => sc.steps.some((st) => latest[t.id]?.[st.id]));
    const missingOn = browsers.size < 2 ? [] : [...browsers.entries()].filter(([, ids]) => !ids.some((id) => ran.some((t) => t.id === id))).map(([b]) => b);
    return {
      id: sc.id,
      title: sc.title,
      area: sc.area,
      steps: rows.length,
      run: rows.filter((r) => r.result !== "not-run").length,
      passed: rows.filter((r) => r.result === "passed").length,
      failed: rows.filter((r) => r.result === "failed").length,
      off: rows.filter((r) => r.result === "off").length,
      notRun: rows.filter((r) => r.result === "not-run").length,
      testers: ran.length,
      missingOn,
      rows,
    };
  });

  const testers: TesterRow[] = scripted
    .map((t) => {
      const mine = Object.values(latest[t.id] ?? {});
      const rs = mine.map((m) => resultOf(m.v));
      return {
        id: t.id,
        name: t.name,
        setup: [t.env.browser, t.env.os].filter((x) => x && x !== "\u2014").join(" on "),
        run: mine.length,
        of: allSteps.length,
        passed: rs.filter((r) => r === "passed").length,
        failed: rs.filter((r) => r === "failed").length,
        off: rs.filter((r) => r === "off").length,
        lastAt: mine.reduce<string | null>((m, x) => (!m || x.at > m ? x.at : m), null),
      };
    })
    .sort((a, b) => b.run - a.run || a.name.localeCompare(b.name));

  const steps = allSteps.length;
  const stepsRun = scripts.reduce((n, x) => n + x.run, 0);
  const share = steps ? stepsRun / steps : 0;

  const testerOf = new Map(s.feedback.map((f) => [f.id, f.testerId]));
  const problems = s.tickets.map((t) => problemOf(t, testerOf));
  const open = problems.filter((p) => OPEN.includes(p.status)).sort(worstFirst);
  const awaiting = problems.filter((p) => p.status === "fixed").sort(worstFirst);
  const verified = problems.filter((p) => p.status === "verified").sort(worstFirst);
  const reopened = problems.filter((p) => p.status === "reopened").sort(worstFirst);
  const count = (sev: Severity) => open.filter((p) => p.severity === sev).length;

  const review = reviewOf(s);
  const ideas = s.groups.filter((g) => g.status === "idea" || (g.status === "open" && s.feedback.find((f) => f.id === g.memberIds[0])?.analysis?.kind === "idea")).length;

  // ---------- the call ----------
  const reasons: { w: number; text: string; call: Call }[] = [];
  const blocking = open.filter((p) => BLOCKING.includes(p.severity));
  const risky = open.filter((p) => RISKY.includes(p.severity));
  const reopenedBlocking = blocking.filter((p) => p.status === "reopened").length;

  if (!stepsRun && !s.tickets.length) reasons.push({ w: 100, call: "not-ready", text: steps ? "Nothing has been tested yet" : "There are no test scripts yet, so nothing has been tested" });
  if (blocking.length)
    reasons.push({ w: 90, call: "not-ready", text: `${plural(blocking.length, "blocker")} open${!reopenedBlocking ? "" : blocking.length === 1 ? ", reopened after a fix" : `, ${reopenedBlocking} of them reopened after a fix`}` });
  if (risky.length) reasons.push({ w: 70, call: "risks", text: `${plural(risky.length, "major problem")} open` });
  const blockerAwaiting = awaiting.filter((p) => BLOCKING.includes(p.severity)).length;
  if (blockerAwaiting) reasons.push({ w: 65, call: "risks", text: `${plural(blockerAwaiting, "blocker")} fixed but not yet retested` });
  if (steps && stepsRun && share < COVERAGE_MIN)
    reasons.push({ w: 60, call: "risks", text: `${stepsRun} of ${steps} steps run (${Math.round(share * 100)}%), under the ${Math.round(COVERAGE_MIN * 100)}% bar` });
  if (review.notes)
    reasons.push({ w: 50, call: "risks", text: `${plural(review.notes, "note")} still waiting in Review${review.maybeBlockers ? `, including ${plural(review.maybeBlockers, "possible blocker")}` : ""}` });

  const notes: string[] = [];
  const gaps = scripts.flatMap((x) => x.missingOn.map((b) => `${x.title} not run by anyone on ${b}`));
  notes.push(...gaps.slice(0, ENV_GAPS_SHOWN));
  if (gaps.length > ENV_GAPS_SHOWN) notes.push(`${plural(gaps.length - ENV_GAPS_SHOWN, "more script and browser gap")}`);
  const majorAwaiting = awaiting.filter((p) => !BLOCKING.includes(p.severity)).length;
  if (majorAwaiting) notes.push(`${plural(majorAwaiting, "other fix", "other fixes")} waiting for a retest`);
  const minorOpen = count("minor") + count("cosmetic");
  const holds = (n: number) => (n === 1 ? "which doesn’t hold a release" : "which don’t hold a release");
  if (minorOpen) notes.push(`${plural(minorOpen, "minor or cosmetic problem")} open, ${holds(minorOpen)}`);
  if (ideas) notes.push(`${plural(ideas, "idea")} in the backlog, ${holds(ideas)}`);

  reasons.sort((a, b) => b.w - a.w);
  const call: Call = reasons.some((r) => r.call === "not-ready") ? "not-ready" : reasons.length ? "risks" : "ready";

  const numbers: Numbers = {
    steps,
    stepsRun,
    passed: scripts.reduce((n, x) => n + x.passed, 0),
    failed: scripts.reduce((n, x) => n + x.failed, 0),
    off: scripts.reduce((n, x) => n + x.off, 0),
    blockers: count("blocker"),
    majors: count("major"),
    minors: count("minor"),
    cosmetic: count("cosmetic"),
    untriaged: review.notes,
    awaitingRetest: awaiting.length,
    verified: verified.length,
    reopened: reopened.length,
    ideas,
    tickets: s.tickets.length,
  };

  return {
    at: new Date().toISOString(),
    product: s.cycle.product,
    cycle: { name: s.cycle.name, startedAt: s.cycle.startedAt, endsAt: s.cycle.endsAt },
    call,
    reasons: reasons.map((r) => r.text),
    why: reasons.map((r) => ({ text: r.text, call: r.call })),
    notes,
    coverage: { share, scripts, testers },
    open,
    retest: { awaiting, verified, reopened },
    review,
    ideas,
    numbers,
    empty: { scripts: !s.scripts.length, testers: !scripted.length, runs: !stepsRun },
  };
}

// ---------- what changed ----------

/** The numbers a sign-off keeps, so a later reader sees what it was decided on. */
export type Snapshot = Numbers & { call: Call; reasons: string[] };
export const snapshotOf = (r: Readiness): Snapshot => ({ ...r.numbers, call: r.call, reasons: r.reasons });

/** Words for each number, and whether more of it is good news. */
const WATCH: { key: keyof Numbers; one: string; many: string; good: "up" | "down" }[] = [
  { key: "blockers", one: "blocker open", many: "blockers open", good: "down" },
  { key: "majors", one: "major open", many: "majors open", good: "down" },
  { key: "reopened", one: "fix reopened", many: "fixes reopened", good: "down" },
  { key: "untriaged", one: "note in Review", many: "notes in Review", good: "down" },
  { key: "awaitingRetest", one: "fix awaiting retest", many: "fixes awaiting retest", good: "down" },
  { key: "verified", one: "fix verified", many: "fixes verified", good: "up" },
  { key: "stepsRun", one: "step run", many: "steps run", good: "up" },
  { key: "failed", one: "step failing", many: "steps failing", good: "down" },
  { key: "minors", one: "minor open", many: "minors open", good: "down" },
  { key: "tickets", one: "ticket", many: "tickets", good: "up" },
];

export type Change = { key: keyof Numbers; from: number; to: number; text: string; better: boolean };

export function changesSince(then: Partial<Numbers> | null | undefined, now: Numbers): Change[] {
  if (!then) return [];
  const out: Change[] = [];
  for (const w of WATCH) {
    const a = Number(then[w.key] ?? 0);
    const b = now[w.key];
    if (a === b) continue;
    out.push({ key: w.key, from: a, to: b, better: (b > a) === (w.good === "up"), text: `${a} to ${b} ${b === 1 ? w.one : w.many}` });
  }
  return out;
}

/** "Signed off on 3 Dec, 2 new blockers since": problems that arrived after the latest sign-off. */
export function sinceSignoff(s: Store, last: Signoff | null) {
  if (!last) return null;
  const after = (iso: string) => iso > last.at;
  const tickets = s.tickets.filter((t) => after(t.createdAt) && t.status !== "verified");
  return {
    blockers: tickets.filter((t) => BLOCKING.includes(t.severity)).length,
    majors: tickets.filter((t) => RISKY.includes(t.severity)).length,
    tickets: tickets.length,
    notes: s.feedback.filter((f) => after(f.at) && f.verdict !== "worked").length,
    reopened: s.tickets.filter((t) => t.status === "reopened" && (t.history ?? []).some((h) => h.to === "reopened" && after(h.at))).length,
  };
}
