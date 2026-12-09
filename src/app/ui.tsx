"use client";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { Analysis, Feedback, Group, Kind, Link, Severity, Store, Tester, Ticket } from "@/lib/types";

export type WorkspaceRef = { id: string; name: string; createdAt: string };
export type Me = { id: string; email: string; name: string; role: "manager" | "tester" | "developer"; testerId: string | null };
export type TeamSummary = {
  id: string; name: string; demo: boolean; plan: "free" | "team" | "business" | "enterprise"; planName: string;
  status: "none" | "trialing" | "active" | "past_due" | "canceled" | "incomplete";
  trialEnd: string | null; cancelAtPeriodEnd: boolean; admin: boolean;
  ai: { used: number; cap: number; reason: "ok" | "free" | "spent" | "nokey" };
  /** Join requests waiting for this person to review. */
  requests?: number;
};
export type Setup = { scripts: number; testers: number; connected: boolean; decided: number };
export type State = Store & { model: boolean; workspace: string; workspaces: WorkspaceRef[]; me: Me; demo: boolean; team: TeamSummary | null; setup?: Setup };

// ---------- one store, one poll, for the whole app ----------

type Ctx = {
  s: State | null;
  empty: boolean;
  me: Pick<Me, "id" | "email" | "name"> | null;
  workspaces: WorkspaceRef[];
  switchTo: (id: string) => Promise<void>;
  refresh: () => Promise<State | null>;
  testerId: string;
  setTesterId: (id: string) => void;
  toast: (msg: string) => void;
};
const StoreCtx = createContext<Ctx | null>(null);
/** Pages anyone can open without signing in; they don't poll the app's state. */
export const PUBLIC = /^\/(signin|signup|forgot|reset|pricing|terms|privacy)(\/|$)/;
let lastUpgrade = "";

/** Is this browser signed in? Asked before anything that needs a session, so a signed-out visit moves to sign-in without a failed request. Null if it couldn't tell. */
export async function signedIn(): Promise<boolean | null> {
  const r = await fetch("/api/auth/session", { cache: "no-store" }).catch(() => null);
  const j = r?.ok ? ((await r.json().catch(() => null)) as { signedIn?: boolean } | null) : null;
  return typeof j?.signedIn === "boolean" ? j.signedIn : null;
}
export const toSignIn = () => location.replace(`/signin?next=${encodeURIComponent(location.pathname)}`);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [s, setS] = useState<State | null>(null);
  const [empty, setEmpty] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceRef[]>([]);
  const [me, setMe] = useState<Ctx["me"]>(null);
  const [testerId, setTester] = useState("t_grace");
  const [msg, setMsg] = useState<string | null>(null);

  const known = useRef(false);
  const refresh = useCallback(async () => {
    const away = () => { if (location.pathname !== "/" && !PUBLIC.test(location.pathname)) toSignIn(); return null; };
    if (!known.current) {
      if ((await signedIn()) === false) return away();
      known.current = true;
    }
    const res = await fetch("/api/state", { cache: "no-store" }).catch(() => null);
    if (!res) return null;
    // The session ended elsewhere: go to sign-in, unless already on an account page.
    if (res.status === 401) { known.current = false; return away(); }
    const r = await res.json().catch(() => null);
    if (!r) return null;
    setMe(r.me ?? null);
    setWorkspaces(r.workspaces ?? []);
    if (r.empty) { setEmpty(true); setS(null); return null; }
    setEmpty(false);
    setS(r);
    return r as State;
  }, []);

  useEffect(() => {
    try { const saved = localStorage.getItem("dumpling.tester"); if (saved) setTester(saved); } catch {}
    if (location.pathname === "/" || PUBLIC.test(location.pathname)) return;
    refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3400);
    return () => clearTimeout(t);
  }, [msg]);

  const setTesterId = useCallback((id: string) => {
    setTester(id);
    try { localStorage.setItem("dumpling.tester", id); } catch {}
  }, []);

  const switchTo = useCallback(async (id: string) => {
    await fetch("/api/workspaces", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ select: id }) });
    await refresh();
  }, [refresh]);

  // Who you test as. In the demo a manager may act as one of the sample testers;
  // everyone else is always themselves; the server enforces the same rule.
  const acting = !!s && s.demo && s.me.role === "manager";
  const samples = s ? s.testers.filter((t) => !t.userId && t.id.startsWith("t_")) : [];
  const effectiveTester = !s ? testerId : acting ? (samples.some((t) => t.id === testerId) ? testerId : samples[0]?.id ?? s.me.testerId ?? "") : s.me.testerId ?? "";
  const value = useMemo(() => ({ s, empty, me, workspaces, switchTo, refresh, testerId: effectiveTester, setTesterId, toast: (m: string) => { if (m !== lastUpgrade) setMsg(m); } }), [s, empty, me, workspaces, switchTo, refresh, effectiveTester, setTesterId]);
  return (
    <StoreCtx.Provider value={value}>
      {children}
      {msg && (
        <div className="toast" role="status">
          <span className="tk"><Check size={14} strokeWidth={3} /></span>
          {msg}
        </div>
      )}
    </StoreCtx.Provider>
  );
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside StoreProvider");
  return c;
}

/** A plan limit was reached: the server says so with 402 and `upgrade: true`, and the app offers an upgrade. */
export type Limit = { kind: "testers" | "managers" | "workspaces" | "integrations" | "ai" | "export" | "api"; max: number; plan: string };
export class UpgradeError extends Error {
  constructor(message: string, public limit: Limit) { super(message); }
}
export const askUpgrade = (message: string, limit: Limit) => (lastUpgrade = message, dispatchEvent(new CustomEvent("dumpling:upgrade", { detail: { message, limit } })));

export async function post<T = unknown>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 402 && (j as { upgrade?: boolean }).upgrade) {
    const { message, limit } = j as { message: string; limit: Limit };
    askUpgrade(message, limit);
    throw new UpgradeError(message, limit);
  }
  if (!r.ok) throw new Error((j as { message?: string }).message ?? "Something went wrong. Try again.");
  return j as T;
}

// ---------- theme ----------

export type ThemePref = "light" | "dark" | "system";
export function applyTheme(pref: ThemePref) {
  try { localStorage.setItem("dumpling.theme", pref); } catch {}
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  dispatchEvent(new CustomEvent("dumpling:theme", { detail: pref }));
}
export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>("light");
  useEffect(() => {
    try { setPref((localStorage.getItem("dumpling.theme") as ThemePref) || "light"); } catch {}
    const on = (e: Event) => setPref((e as CustomEvent<ThemePref>).detail);
    addEventListener("dumpling:theme", on);
    // "System" follows the computer as it changes.
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const sys = () => { try { if (localStorage.getItem("dumpling.theme") === "system") document.documentElement.dataset.theme = mq.matches ? "dark" : "light"; } catch {} };
    mq.addEventListener("change", sys);
    return () => { removeEventListener("dumpling:theme", on); mq.removeEventListener("change", sys); };
  }, []);
  return [pref, applyTheme];
}

/** Money as the pricing shows it: £69, £57.50. */
export const gbp = (n: number) => `£${Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Limits arrive as JSON, where Infinity becomes null. */
export const lim = (n: number | null | undefined) => (n == null || n === Infinity ? "Unlimited" : n.toLocaleString("en-GB"));
export const daysUntil = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)) : 0);
export const dateWords = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "");

// ---------- words ----------

export const KIND: Record<Kind, string> = { bug: "Bug", idea: "Idea", question: "Question", praise: "Praise", unclear: "Unclear" };

export const EVIDENCE: Record<Analysis["evidence"], { label: string; tone: string; say: string }> = {
  strong: { label: "Enough to act on", tone: "good", say: "A developer could start on this." },
  some: { label: "Useful, one gap", tone: "info", say: "Good to go. One detail would help." },
  thin: { label: "Needs a little more", tone: "warn", say: "Not enough to act on yet. A kind question will help." },
};

export const SEV: Record<Severity, { label: string; tone: string; say: string }> = {
  blocker: { label: "Blocker", tone: "bug", say: "Stops the step entirely" },
  major: { label: "Major", tone: "warn", say: "Breaks part of the step" },
  minor: { label: "Minor", tone: "ghost", say: "Works, with a problem" },
  cosmetic: { label: "Cosmetic", tone: "ghost", say: "Looks wrong, works" },
};

/** How sure Dumpling is that two notes are one problem: words first, number second. */
export function linkLabel(l: Link) {
  if (l.human === "same") return { text: "You said: same problem", tone: "ink" };
  if (l.human === "different") return { text: "You said: different", tone: "ink" };
  if (l.testerSaid) return { text: "Tester confirmed it’s the same", tone: "good" };
  if (l.verdict === "same" && l.score >= 0.85) return { text: "Very likely the same", tone: "good" };
  if (l.verdict === "same" && l.score >= 0.68) return { text: "Likely the same", tone: "good" };
  if (l.verdict === "related") return { text: "Related, probably not the same", tone: "info" };
  if (l.verdict === "different") return { text: "Probably different", tone: "ghost" };
  return { text: "Not sure, your call", tone: "warn" };
}

const TONE: Record<string, string> = { good: "var(--green)", info: "var(--accent)", warn: "var(--orange)", bug: "var(--red)", ghost: "var(--text-3)", ink: "var(--text)" };

export function Meter({ value, tone = "info", width = 64 }: { value: number; tone?: string; width?: number }) {
  return (
    <span className="meter" title={`${Math.round(value * 100)} out of 100`}>
      <span className="track" style={{ width }}><i style={{ width: `${Math.round(value * 100)}%`, background: TONE[tone] ?? TONE.info }} /></span>
      <b>{Math.round(value * 100)}%</b>
    </span>
  );
}

export function sureWords(c: number) {
  return c >= 0.9 ? "Very sure" : c >= 0.75 ? "Fairly sure" : c >= 0.55 ? "Unsure" : "Guessing";
}

/** Linear-style priority glyph, driven by severity. */
export function Priority({ sev, size = 14 }: { sev: Severity; size?: number }) {
  if (sev === "blocker") {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14" aria-label="Blocker">
        <rect x="1" y="1" width="12" height="12" rx="3" fill="var(--orange)" />
        <rect x="6.25" y="3.5" width="1.5" height="4.5" rx="0.75" fill="#fff" />
        <circle cx="7" cy="10" r="0.9" fill="#fff" />
      </svg>
    );
  }
  const on = sev === "major" ? 3 : sev === "minor" ? 2 : 1;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-label={SEV[sev].label}>
      {[0, 1, 2].map((i) => <rect key={i} x={1.5 + i * 4} y={9 - i * 3} width="3" height={4 + i * 3} rx="1" fill={i < on ? "var(--text-2)" : "var(--border-3)"} />)}
    </svg>
  );
}

/** Linear-style status circle. */
export function Status({ kind, size = 14 }: { kind: "todo" | "progress" | "review" | "done" | "idea" | "known"; size?: number }) {
  const c = { todo: "var(--text-3)", progress: "var(--yellow)", review: "var(--green)", done: "var(--accent)", idea: "var(--violet)", known: "var(--green)" }[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="5.6" fill="none" stroke={c} strokeWidth="1.6" strokeDasharray={kind === "idea" ? "2 1.6" : undefined} />
      {kind === "progress" && <path d="M7 3.4 A3.6 3.6 0 0 1 7 10.6 Z" fill={c} />}
      {kind === "review" && <path d="M7 3.4 A3.6 3.6 0 1 1 3.4 7 L7 7 Z" fill={c} />}
      {(kind === "done" || kind === "known") && <><circle cx="7" cy="7" r="5.6" fill={c} /><path d="M4.6 7.1l1.7 1.7 3.2-3.4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></>}
    </svg>
  );
}

export const NOTE_ICON: Record<Feedback["status"], "todo" | "progress" | "review" | "done" | "idea"> = {
  new: "todo", asked: "progress", ticketed: "done", idea: "idea", answered: "done", thanked: "done",
};

export function Dots() {
  return <span className="dots" aria-label="Thinking"><i /><i /><i /></span>;
}

/* The mark: a xiaolongbao seen from the side. Its pleats twist up into one knot,
   the way many testers' notes fold into one case. Drawn on a 32-unit grid. */
const BODY = "M16 7.6C24.4 7.6 30 14 30 20.2C30 24.3 27.3 26.8 23.2 26.8H8.8C4.7 26.8 2 24.3 2 20.2C2 14 7.6 7.6 16 7.6Z";
const KNOT = "M13.6 9C13.9 6.4 14.8 4.6 16 4.6C17.2 4.6 18.1 6.4 18.4 9Z";
const PLEATS = ["M15.9 8.3L14.6 8.6L13.4 9L12.2 9.5L11.1 10.1L10 10.8L9.1 11.7L8.2 12.6L7.4 13.7A0.95 0.95 0 0 0 9 14.7L9 14.7L9.6 13.7L10.3 12.7L11 11.9L11.8 11.1L12.7 10.4L13.8 9.8L14.9 9.3L16.1 8.9Z","M15.8 8.4L15 9.1L14.2 9.9L13.5 10.8L13 11.7L12.5 12.7L12.1 13.7L11.8 14.8L11.7 16A0.95 0.95 0 0 0 13.5 16L13.5 16L13.6 15L13.7 14.1L13.9 13.1L14.1 12.2L14.5 11.3L15 10.5L15.5 9.6L16.2 8.8Z","M15.7 8.6L15.7 9.5L15.7 10.4L15.8 11.4L15.9 12.4L16 13.4L16.2 14.5L16.4 15.6L16.7 16.7A0.95 0.95 0 0 0 18.5 16.1L18.5 16.1L18.1 15.1L17.8 14.1L17.4 13.1L17.1 12.1L16.9 11.2L16.7 10.3L16.5 9.4L16.3 8.6Z","M15.9 8.8L16.7 9.5L17.6 10.1L18.4 10.9L19.2 11.7L19.9 12.5L20.6 13.5L21.3 14.5L22 15.5A0.95 0.95 0 0 0 23.6 14.5L23.6 14.5L22.7 13.4L21.9 12.4L21 11.5L20 10.7L19.1 10L18.1 9.4L17.1 8.8L16.1 8.4Z"];

export function DumplingMark({ size = 22 }: { size?: number }) {
  const id = "dm" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden fill="currentColor">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        <rect width="32" height="32" fill="#fff" />
        {PLEATS.map((d) => <path key={d} d={d} fill="#000" />)}
      </mask>
      <g mask={`url(#${id})`}><path d={BODY} /><path d={KNOT} /></g>
    </svg>
  );
}

/** The logo: the mark on its chilli tile, then the name in the display face. */
export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: Math.round(size * 0.82) }}>
      <span className="ws-mark" style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}><DumplingMark size={Math.round(size * 0.8)} /></span>
      dumpling
    </span>
  );
}

/** Dumpling's character, for empty and quiet moments. Outlined dough, a face, nothing more. */
export type Mood = "look" | "happy" | "sleep";
const PLEAT_LINES = ["M16 8.6Q10.8 9.8 8.2 14.2", "M16 8.6Q12.8 11.6 12.6 16", "M16 8.6Q16.2 12 17.6 16.4", "M16 8.6Q19.8 10.6 22.8 15"];
export function Bun({ mood = "look", size = 64 }: { mood?: Mood; size?: number }) {
  const eyes = mood === "sleep"
    ? <><path d="M10.9 19.4Q12.2 20.8 13.5 19.4" /><path d="M18.5 19.4Q19.8 20.8 21.1 19.4" /></>
    : mood === "happy"
      ? <><path d="M10.9 20.4Q12.2 18.9 13.5 20.4" /><path d="M18.5 20.4Q19.8 18.9 21.1 20.4" /></>
      : <><circle cx="12.2" cy="19.6" r="1.05" fill="currentColor" stroke="none" /><circle cx="19.8" cy="19.6" r="1.05" fill="currentColor" stroke="none" /></>;
  return (
    <svg className={`bun bun-${mood}`} viewBox="0 0 32 32" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={KNOT} className="bun-dough" />
      <path d={BODY} className="bun-dough" />
      {PLEAT_LINES.map((d) => <path key={d} d={d} strokeWidth="0.75" />)}
      <ellipse cx="9.4" cy="22" rx="1.6" ry="0.9" className="bun-cheek" stroke="none" />
      <ellipse cx="22.6" cy="22" rx="1.6" ry="0.9" className="bun-cheek" stroke="none" />
      {eyes}
      {mood !== "sleep" && <path d="M15 21.9Q16 22.9 17 21.9" />}
      {mood === "sleep" && <path d="M24.4 4.2H27L24.4 7H27M28.2 1.6H29.8L28.2 3.4H29.8" strokeWidth="0.7" />}
    </svg>
  );
}

export function Empty({ title, children, mood = "look" }: { title: string; children?: React.ReactNode; mood?: Mood }) {
  return (
    <div className="empty">
      <Bun mood={mood} />
      <b>{title}</b>
      {children && <p className="small">{children}</p>}
    </div>
  );
}

// ---------- people ----------

// Avatar hues, Linear-like: saturated but soft, white initials stay legible.
const HUES = ["#D9622B", "#D4483A", "#2F9E6A", "#8E6CE0", "#D2558A", "#1E96B0", "#C77A12"];
export function Avatar({ t, size }: { t?: Pick<Tester, "name">; size?: "sm" | "lg" }) {
  const name = t?.name ?? "?";
  const i = name.split(/\s+/).filter((p) => /^[A-Za-z]/.test(p)).map((p) => p[0]).slice(0, 2).join("");
  const h = HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  return <span className={`avatar${size ? ` ${size}` : ""}`} style={{ background: h }} aria-hidden>{i}</span>;
}

export const first = (t?: Pick<Tester, "name">) => t?.name.split(" ")[0] ?? "Someone";

export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

// ---------- lookups ----------

export function stepOf(s: State, f: Pick<Feedback, "scriptId" | "stepId">) {
  const script = s.scripts.find((x) => x.id === f.scriptId);
  const step = script?.steps.find((x) => x.id === f.stepId);
  return { script, step, label: script ? `${script.title}${step ? ` · Step ${step.n}` : ""}` : "General feedback" };
}

export const testerOf = (s: State, id: string) => s.testers.find((t) => t.id === id);
export const fbOf = (s: State, id: string) => s.feedback.find((f) => f.id === id);
export const groupOf = (s: State, f: Feedback): Group | undefined => s.groups.find((g) => g.id === f.groupId);
export const linksOf = (s: State, id: string) => s.links.filter((l) => l.a === id || l.b === id).sort((x, y) => y.score - x.score);
export const otherEnd = (l: Link, id: string) => (l.a === id ? l.b : l.a);
export const family = (k?: Kind) => (k === "bug" || k === "unclear" ? "bug" : k === "idea" ? "idea" : null);

// ---------- the review queue ----------

export type Item =
  | { type: "group"; id: string; g: Group; members: Feedback[]; family: "bug" | "idea"; title: string }
  | { type: "known"; id: string; g: Group; t: Ticket; fresh: Feedback[]; title: string }
  | { type: "single"; id: string; f: Feedback; title: string };

const SEV_W: Record<Severity, number> = { blocker: 4, major: 3, minor: 2, cosmetic: 1 };
export const topSeverity = (fs: Feedback[]) => fs.map((f) => f.analysis?.severity ?? "minor").sort((a, b) => SEV_W[b] - SEV_W[a])[0] ?? "minor";

export function queue(s: State): Item[] {
  const items: (Item & { rank: number })[] = [];
  for (const g of s.groups) {
    const members = g.memberIds.map((id) => fbOf(s, id)!).filter(Boolean);
    const fresh = members.filter((f) => f.status === "new");
    if (!fresh.length) continue;
    if (g.status === "ticketed") {
      const t = s.tickets.find((x) => x.id === g.ticketId);
      if (t) items.push({ type: "known", id: g.id, g, t, fresh, title: t.title, rank: 60 });
      continue;
    }
    if (g.status !== "open") continue;
    const fam = family(members[0]?.analysis?.kind) ?? "bug";
    const sev = SEV_W[topSeverity(members)];
    const thin = members.every((f) => f.analysis?.evidence === "thin");
    items.push({ type: "group", id: g.id, g, members, family: fam, title: g.draft?.title ?? g.title, rank: fam === "bug" ? sev * 10 + members.length * 4 - (thin ? 15 : 0) : 8 + members.length });
  }
  for (const f of s.feedback) {
    if (f.status !== "new" || f.groupId) continue;
    items.push({ type: "single", id: f.id, f, title: `“${f.text}”`, rank: f.analysis?.kind === "question" ? 6 : 3 });
  }
  return items.sort((a, b) => b.rank - a.rank);
}

export const NOTE_STATUS: Record<Feedback["status"], { label: string; tone: string }> = {
  new: { label: "With the team", tone: "info" },
  asked: { label: "Question for you", tone: "warn" },
  ticketed: { label: "Became a ticket", tone: "good" },
  idea: { label: "In the ideas backlog", tone: "idea" },
  answered: { label: "Answered", tone: "good" },
  thanked: { label: "Passed to the team", tone: "praise" },
};
