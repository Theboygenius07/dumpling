"use client";
// The app's chrome beyond the sidebar: the command menu (⌘K), keyboard
// shortcuts, the upgrade prompt that appears when a plan limit is reached, the
// plan card and the "Get started" list. Linear's and Notion's grammar: one
// quiet surface at a time, everything reachable from the keyboard.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, BadgeCheck, ChartColumn, Check, CircleCheck, CornerDownLeft, CreditCard, FlaskConical, Inbox, Keyboard, LayoutGrid, Lightbulb,
  ListChecks, LogOut, Monitor, Moon, Plug, Plus, Search, Settings, Sun, Ticket, TriangleAlert, UserPlus, Users, X,
} from "lucide-react";
import { Avatar, DumplingMark, applyTheme, daysUntil, dateWords, gbp, lim, post, queue, useStore, type Limit, type State } from "./ui";
import { contactHref } from "@/lib/contact";

// ---------- shortcuts ----------

export type Nav = { key: string; href: string; label: string; icon: React.ReactNode; roles: ("manager" | "tester" | "developer")[] };
export const NAV: Nav[] = [
  { key: "r", href: "/review", label: "Review", icon: <ListChecks size={15} />, roles: ["manager"] },
  { key: "b", href: "/review/board", label: "Review board", icon: <LayoutGrid size={15} />, roles: ["manager"] },
  { key: "d", href: "/ideas", label: "Ideas", icon: <Lightbulb size={15} />, roles: ["manager"] },
  { key: "i", href: "/insights", label: "Insights", icon: <ChartColumn size={15} />, roles: ["manager"] },
  { key: "o", href: "/signoff", label: "Release sign-off", icon: <BadgeCheck size={15} />, roles: ["manager", "developer"] },
  { key: "t", href: "/tickets", label: "Tickets", icon: <Ticket size={15} />, roles: ["manager", "developer"] },
  { key: "e", href: "/test", label: "Run tests", icon: <FlaskConical size={15} />, roles: ["manager", "tester"] },
  { key: "n", href: "/notes", label: "My notes", icon: <Inbox size={15} />, roles: ["manager", "tester"] },
  { key: "c", href: "/connect", label: "Connect your app", icon: <Plug size={15} />, roles: ["manager"] },
  { key: "s", href: "/settings", label: "Settings", icon: <Settings size={15} />, roles: ["manager"] },
  { key: "p", href: "/settings/billing", label: "Plan and billing", icon: <CreditCard size={15} />, roles: ["manager"] },
];

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

/** ⌘K opens the command menu, ? lists the shortcuts, G then a letter goes somewhere. */
export function useShortcuts(role: string | undefined) {
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  const gAt = useRef(0);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setMenu((m) => !m); setSheet(false); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector("[aria-modal='true']")) return;
      if (e.key === "?") { e.preventDefault(); setSheet(true); return; }
      if (e.key === "/") { e.preventDefault(); setMenu(true); return; }
      if (e.key.toLowerCase() === "g") { gAt.current = Date.now(); return; }
      if (Date.now() - gAt.current < 1200) {
        const n = NAV.find((x) => x.key === e.key.toLowerCase() && (!role || x.roles.includes(role as Nav["roles"][number])));
        gAt.current = 0;
        if (n) { e.preventDefault(); router.push(n.href); }
      }
    };
    addEventListener("keydown", on);
    const open = () => setMenu(true);
    addEventListener("dumpling:command", open);
    return () => { removeEventListener("keydown", on); removeEventListener("dumpling:command", open); };
  }, [role, router]);
  return { menu, setMenu, sheet, setSheet };
}

export const Keys = ({ k }: { k: string[] }) => <span className="keys">{k.map((x, i) => <kbd key={i} className="kbd">{x}</kbd>)}</span>;
const mod = () => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl");

/** A modal surface: focus moves in, Escape and the backdrop close it, focus returns after. */
function Modal({ label, onClose, className, children }: { label: string; onClose: () => void; className?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("input, button, a, [tabindex]");
    first?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    addEventListener("keydown", esc, true);
    document.documentElement.style.overflow = "hidden";
    return () => { removeEventListener("keydown", esc, true); document.documentElement.style.overflow = ""; back?.focus?.(); };
  }, [onClose]);
  return (
    <div className="modal-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className={`modal ${className ?? ""}`} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  );
}

// ---------- the command menu ----------

type Cmd = { id: string; group: string; label: string; sub?: string; icon: React.ReactNode; keys?: string[]; run: () => void | Promise<void>; words?: string };

/** Letters of the query in order; earlier, word-start and unbroken matches score higher. */
function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) return 100 - at + (at === 0 || t[at - 1] === " " ? 40 : 0);
  let i = 0, s = 0, last = -2;
  for (let j = 0; j < t.length && i < q.length; j++) {
    if (t[j] === q[i]) { s += j === last + 1 ? 6 : j === 0 || t[j - 1] === " " ? 4 : 1; last = j; i++; }
  }
  return i === q.length ? s : 0;
}

export function CommandMenu({ onClose, onShortcuts }: { onClose: () => void; onShortcuts: () => void }) {
  const { s, workspaces, switchTo } = useStore();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const role = s?.me.role ?? "manager";
  const go = useCallback((href: string) => () => { onClose(); router.push(href); }, [onClose, router]);

  const cmds = useMemo<Cmd[]>(() => {
    const out: Cmd[] = [];
    for (const n of NAV) if (n.roles.includes(role)) out.push({ id: `nav:${n.href}`, group: "Go to", label: n.label, icon: n.icon, keys: ["G", n.key.toUpperCase()], run: go(n.href) });
    if (role === "manager") {
      out.push(
        { id: "a:invite", group: "Do", label: "Invite testers", sub: `To ${s?.cycle.product ?? "this product"}`, icon: <UserPlus size={15} />, run: go("/settings/people"), words: "add tester people" },
        { id: "a:members", group: "Do", label: "Invite managers or developers", sub: "Your team", icon: <Users size={15} />, run: go("/settings/members"), words: "add team member developer manager people" },
        { id: "a:script", group: "Do", label: "Write a test script", icon: <ListChecks size={15} />, run: go("/settings/scripts"), words: "steps scenario" },
        { id: "a:ws", group: "Do", label: "New product", sub: "Test another product", icon: <Plus size={15} />, run: go("/workspaces/new"), words: "product create workspace" },
        { id: "a:plan", group: "Do", label: s?.team?.plan === "free" ? "Upgrade plan" : "Change plan", icon: <CreditCard size={15} />, run: go("/settings/billing"), words: "billing pricing subscription invoice" },
      );
    }
    if (s && role !== "tester") {
      for (const t of [...s.tickets].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
        out.push({ id: `t:${t.id}`, group: "Tickets", label: t.title, sub: t.id, icon: <Ticket size={15} />, run: go(`/tickets?id=${encodeURIComponent(t.id)}`) });
      }
    }
    if (s && role === "manager") {
      for (const it of queue(s).slice(0, 40)) {
        out.push({ id: `c:${it.id}`, group: "Waiting for review", label: it.title.replace(/^“|”$/g, ""), icon: <ListChecks size={15} />, run: go(`/review?case=${encodeURIComponent(it.id)}`) });
      }
    }
    for (const w of workspaces) {
      if (w.id === s?.workspace) continue;
      out.push({ id: `w:${w.id}`, group: "Products", label: `Switch to ${w.name}`, icon: <span className="ws-prod sm">{w.name.slice(0, 1).toUpperCase()}</span>, run: async () => { onClose(); await switchTo(w.id); router.push(role === "tester" ? "/test" : "/review"); } });
    }
    out.push(
      { id: "p:light", group: "Preferences", label: "Light theme", icon: <Sun size={15} />, run: () => { applyTheme("light"); onClose(); }, words: "appearance colour mode" },
      { id: "p:dark", group: "Preferences", label: "Dark theme", icon: <Moon size={15} />, run: () => { applyTheme("dark"); onClose(); }, words: "appearance colour mode night" },
      { id: "p:system", group: "Preferences", label: "Match my computer’s theme", icon: <Monitor size={15} />, run: () => { applyTheme("system"); onClose(); }, words: "appearance system auto" },
      { id: "p:keys", group: "Preferences", label: "Keyboard shortcuts", icon: <Keyboard size={15} />, keys: ["?"], run: () => { onClose(); onShortcuts(); } },
      { id: "p:account", group: "Preferences", label: "Account settings", icon: <Settings size={15} />, run: go("/settings/account"), words: "password name profile" },
      { id: "p:out", group: "Preferences", label: "Sign out", icon: <LogOut size={15} />, run: async () => { await fetch("/api/auth/signout", { method: "POST" }); location.href = "/signin"; }, words: "log out" },
    );
    return out;
  }, [s, role, workspaces, go, onClose, onShortcuts, router, switchTo]);

  const shown = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const scored = cmds.map((c) => ({ c, v: Math.max(score(qq, c.label), score(qq, `${c.sub ?? ""} ${c.words ?? ""}`) * 0.6) })).filter((x) => x.v > 0);
    if (qq) scored.sort((a, b) => b.v - a.v);
    // Without a query, long lists (tickets, cases) show their first few.
    const per: Record<string, number> = {};
    return scored.filter(({ c }) => qq || (per[c.group] = (per[c.group] ?? 0) + 1) <= (c.group === "Go to" || c.group === "Do" || c.group === "Preferences" ? 20 : 4)).map((x) => x.c);
  }, [cmds, q]);

  useEffect(() => setAt(0), [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);

  const groups: { name: string; items: { c: Cmd; i: number }[] }[] = [];
  shown.forEach((c, i) => {
    const g = q ? "Results" : c.group;
    (groups.find((x) => x.name === g) ?? (groups.push({ name: g, items: [] }), groups[groups.length - 1]!)).items.push({ c, i });
  });

  return (
    <Modal label="Command menu" onClose={onClose} className="cmdk">
      <div className="cmdk-in">
        <Search size={16} className="muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search or jump to…"
          aria-label="Search commands"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmdk-list"
          aria-activedescendant={shown[at] ? `cmd-${at}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(shown.length - 1, a + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
            if (e.key === "Enter") { e.preventDefault(); shown[at]?.run(); }
          }}
        />
        <kbd className="kbd">esc</kbd>
      </div>
      <div className="cmdk-list" id="cmdk-list" role="listbox" ref={list}>
        {!shown.length && <div className="cmdk-empty">Nothing matches “{q}”.</div>}
        {groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="cmdk-group">{g.name}</div>
            {g.items.map(({ c, i }) => (
              <div key={c.id} id={`cmd-${i}`} data-i={i} role="option" aria-selected={i === at} className={`cmdk-item${i === at ? " on" : ""}`} onMouseMove={() => setAt(i)} onClick={() => c.run()}>
                <span className="cmdk-ic">{c.icon}</span>
                <span className="grow clip">{c.label}{c.sub && <span className="cmdk-sub">{c.sub}</span>}</span>
                {c.keys && <Keys k={c.keys} />}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="cmdk-foot"><span><Keys k={["↑", "↓"]} />to move</span><span><kbd className="kbd"><CornerDownLeft size={11} /></kbd>to open</span><span className="spacer" /><span><Keys k={[mod(), "K"]} />anywhere</span></div>
    </Modal>
  );
}

export function ShortcutSheet({ onClose, role }: { onClose: () => void; role?: string }) {
  const rows: [string, string[]][] = [
    ["Search or jump to anything", [mod(), "K"]],
    ["Also opens search", ["/"]],
    ["This list", ["?"]],
    ...NAV.filter((n) => !role || n.roles.includes(role as Nav["roles"][number])).map((n) => [`Go to ${n.label.toLowerCase()}`, ["G", n.key.toUpperCase()]] as [string, string[]]),
    ["Close a menu or panel", ["esc"]],
  ];
  return (
    <Modal label="Keyboard shortcuts" onClose={onClose} className="sheet">
      <div className="modal-head"><h2>Keyboard shortcuts</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
      <div className="sheet-rows">{rows.map(([what, k]) => <div key={what} className="sheet-row"><span>{what}</span><Keys k={k} /></div>)}</div>
    </Modal>
  );
}

// ---------- plans, as the client sees them ----------

export type PlanInfo = { id: "free" | "team" | "business" | "enterprise"; name: string; blurb: string; monthly: number | null; yearly: number | null; testers: number | null; managers: number | null; extraManager: { monthly: number; yearly: number } | null; workspaces: number | null; aiNotes: number; integrations: boolean; api: boolean; auditExport: boolean; support: string; features: string[] };
export type TeamInfo = {
  team: { id: string; name: string; demo: boolean; plan: PlanInfo["id"]; interval: "month" | "year" | null; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; trialEnd: string | null; billingEmail: string | null; ownerId: string | null };
  plan: PlanInfo; plans: PlanInfo[];
  usage: { testers: number; managers: number; extraManagers: number; workspaces: number; aiNotes: number; month: string };
  workspaces: { id: string; name: string }[]; admins: { id: string; name: string; email: string }[];
  admin: boolean; billing: "stripe" | "sandbox" | "off"; mail: boolean; ai: boolean;
  invoices: { id: string; at: string; amount: number; currency: string; status: string; url: string | null; number: string | null }[];
};
export async function loadTeam(): Promise<TeamInfo | null> {
  return fetch("/api/team", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}
export const NEXT_PLAN: Record<string, PlanInfo["id"]> = { free: "team", team: "business", business: "enterprise", enterprise: "enterprise" };
export const priceOf = (p: PlanInfo, interval: "month" | "year") => (interval === "year" ? p.yearly : p.monthly);

/** Start Checkout (or, in the sandbox, change the plan at once) and go where the server says. */
export async function choosePlan(plan: PlanInfo["id"], interval: "month" | "year") {
  const { url } = await post<{ url: string }>("/api/billing/checkout", { plan, interval });
  location.href = url;
}

export function UpgradeModal() {
  const [ask, setAsk] = useState<{ message: string; limit: Limit } | null>(null);
  const [info, setInfo] = useState<TeamInfo | null>(null);
  const [interval, setIv] = useState<"month" | "year">("year");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => { setAsk((e as CustomEvent).detail); setErr(null); loadTeam().then(setInfo); };
    addEventListener("dumpling:upgrade", on);
    return () => removeEventListener("dumpling:upgrade", on);
  }, []);
  const close = useCallback(() => { setAsk(null); setInfo(null); setBusy(false); }, []);
  if (!ask) return null;
  const nextId = NEXT_PLAN[ask.limit.plan] ?? "team";
  const next = info?.plans.find((p) => p.id === nextId);
  const price = next ? priceOf(next, interval) : null;
  const title = { testers: "Room for more testers", managers: "Room for more managers", workspaces: "Test another product", integrations: "Send tickets to your tracker", ai: "Let AI read every note", export: "Export the decision log", api: "Bring in feedback from your other tools" }[ask.limit.kind];
  // Without payments switched on, a paid plan starts with a conversation, and staying put is always fine.
  const off = info?.billing === "off" && info.admin && !info.team.demo && nextId !== "enterprise";
  return (
    <Modal label={title} onClose={close} className="upgrade">
      <div className="modal-head"><span className="up-mark"><DumplingMark size={16} /></span><span className="grow" /><button className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button></div>
      <h2>{title}</h2>
      <p className="up-msg">{ask.message}</p>
      {off && <p className="up-msg">Paid plans are opened by contacting us for now. Write to us and we’ll set {info!.team.name} up.</p>}
      {!info ? <div className="up-card"><span className="dots"><i /><i /><i /></span></div> : next && (
        <div className="up-card">
          <div className="row between"><b>{next.name}</b>{next.monthly != null && <Seg value={interval} onChange={setIv} />}</div>
          <div className="up-price">{price != null ? <>{gbp(price)}<small> a month{interval === "year" ? ", billed yearly" : ""}</small></> : <>Talk to us</>}</div>
          <ul className="up-facts">
            <li><Check size={13} />{lim(next.workspaces)} {next.workspaces === 1 ? "product" : "products"}, {next.managers == null ? "unlimited managers" : `${next.managers} managers included`}</li>
            <li><Check size={13} />{next.aiNotes.toLocaleString("en-GB")} AI-read notes a month</li>
            {next.testers === Infinity || next.testers == null ? <li><Check size={13} />Unlimited testers, so invite everyone</li> : null}
            {next.integrations && <li><Check size={13} />Two-way GitHub, Jira, Linear and Azure DevOps</li>}
            {next.auditExport && <li><Check size={13} />Export the decision log</li>}
          </ul>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="up-actions">
        {info && !info.admin ? (
          <p className="small muted">Only an admin of {info.team.name} can change the plan{info.admins[0] ? `: ask ${info.admins[0].name}` : ""}.</p>
        ) : info?.team.demo ? (
          <p className="small muted">This is the demo, so its plan can’t change. <Link className="link" href="/signup" onClick={close}>Start your own team</Link> to try it.</p>
        ) : nextId === "enterprise" ? (
          <a className="btn primary lg" href={contactHref("Dumpling Enterprise")}>Talk to us <ArrowRight size={14} /></a>
        ) : off ? (
          <a className="btn primary lg" href={contactHref(`Dumpling ${next?.name ?? "Team"} for ${info!.team.name}`)}>Talk to us <ArrowRight size={14} /></a>
        ) : (
          <button className="btn primary lg" disabled={!info || busy} onClick={async () => {
            setBusy(true); setErr(null);
            try { await choosePlan(nextId, interval); } catch (e) { setErr((e as Error).message); setBusy(false); }
          }}>{busy ? <span className="dots"><i /><i /><i /></span> : <>{info?.team.status === "none" ? "Start 14-day free trial" : `Upgrade to ${next?.name ?? "Team"}`} <ArrowRight size={14} /></>}</button>
        )}
        {off
          ? <button className="btn ghost lg" onClick={close}>Stay on {info!.plan.name}</button>
          : <Link href="/settings/billing" className="btn ghost lg" onClick={close}>Compare plans</Link>}
      </div>
    </Modal>
  );
}

export function Seg<T extends string>({ value, onChange, options = [["month", "Monthly"], ["year", "Yearly"]] as unknown as [T, string][] }: { value: T; onChange: (v: T) => void; options?: [T, string][] }) {
  return (
    <div className="seg mini" role="radiogroup">
      {options.map(([v, l]) => <button key={v} role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

// ---------- sidebar: the plan, and getting started ----------

export function PlanCard({ s }: { s: State }) {
  const t = s.team;
  if (!t || t.demo || s.me.role !== "manager") return null;
  const ai = t.ai.cap > 0 ? Math.min(1, t.ai.used / t.ai.cap) : 0;
  let line: React.ReactNode, cta: string, tone = "";
  if (t.status === "past_due") { line = <><TriangleAlert size={13} />The last payment failed</>; cta = "Update card"; tone = "warn"; }
  else if (t.status === "trialing") { line = <>{t.planName} trial · {daysUntil(t.trialEnd)} {daysUntil(t.trialEnd) === 1 ? "day" : "days"} left</>; cta = "Plan"; }
  else if (t.cancelAtPeriodEnd) { line = <>{t.planName} ends soon</>; cta = "Resume"; }
  else if (t.plan === "free") { line = <>Free plan</>; cta = "Upgrade"; }
  else { line = <>{t.planName} plan</>; cta = "Billing"; }
  return (
    <Link href="/settings/billing" className={`plan-card ${tone}`}>
      <span className="row between"><span className="plan-line">{line}</span><span className="plan-cta">{cta}</span></span>
      {t.ai.cap > 0 && (
        <span className="plan-ai" title={t.ai.reason === "nokey" ? "AI isn’t set up on this server, so notes are read with rules." : undefined}>
          <span className="row between"><span>AI notes</span><span>{t.ai.used.toLocaleString("en-GB")} of {t.ai.cap.toLocaleString("en-GB")}</span></span>
          <span className="progress"><i style={{ width: `${ai * 100}%`, background: ai > 0.9 ? "var(--orange)" : undefined }} /></span>
        </span>
      )}
    </Link>
  );
}

export function GetStarted({ s }: { s: State }) {
  const key = `dumpling.started.${s.workspace}`;
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(true);
  useEffect(() => { try { setHidden(localStorage.getItem(key) === "hide"); } catch { setHidden(false); } }, [key]);
  if (hidden || s.demo || s.me.role !== "manager" || !s.setup) return null;
  const steps = [
    { done: s.setup.scripts > 0, label: "Write a test script", href: "/settings/scripts" },
    { done: s.setup.testers > 0, label: "Invite your testers", href: "/settings/people" },
    { done: s.setup.connected, label: "Connect your app", href: "/connect" },
    { done: s.setup.decided > 0, label: "Review your first case", href: "/review" },
  ];
  const n = steps.filter((x) => x.done).length;
  if (n === steps.length) return null;
  return (
    <div className="started">
      <button className="started-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="grow">Get started</span><span className="muted">{n} of {steps.length}</span>
      </button>
      <span className="progress"><i style={{ width: `${(n / steps.length) * 100}%` }} /></span>
      {open && (
        <div className="started-list">
          {steps.map((x) => (
            <Link key={x.label} href={x.href} className={`started-item${x.done ? " done" : ""}`}>
              {x.done ? <CircleCheck size={15} /> : <span className="ring" />}<span>{x.label}</span>
            </Link>
          ))}
          <button className="started-hide" onClick={() => { try { localStorage.setItem(key, "hide"); } catch {} setHidden(true); }}>Hide this</button>
        </div>
      )}
    </div>
  );
}

/**
 * Settings has its own sidebar, as in Linear: the product, the team, and you.
 * Someone with no product still sees their team's pages if they administer one.
 */
export function SettingsNav({ s, path }: { s: State | null; path: string }) {
  const { empty, me } = useStore();
  const [team, setTeam] = useState<{ name: string; admin: boolean } | null>(null);
  useEffect(() => {
    if (!empty) return;
    loadTeam().then((t) => setTeam(t ? { name: t.team.name, admin: t.admin } : null));
  }, [empty]);
  const manager = s?.me.role === "manager";
  const item = (href: string, label: string, icon: React.ReactNode) => (
    <Link key={href} href={href} className={`sitem ${path === href ? "on" : ""}`}>{icon}{label}</Link>
  );
  return (
    <>
      <Link href={empty ? "/welcome" : manager ? "/review" : s?.me.role === "developer" ? "/tickets" : "/test"} className="sitem back"><ArrowRight size={15} style={{ transform: "rotate(180deg)" }} />Back to Dumpling</Link>
      {manager && s && (
        <>
          <div className="sgroup clip">{s.cycle.product}</div>
          {item("/settings", "General", <Settings size={15} />)}
          {item("/settings/people", "Testers", <FlaskConical size={15} />)}
          {item("/settings/scripts", "Test scripts", <ListChecks size={15} />)}
          {item("/settings/integrations", "Integrations", <Plug size={15} />)}
          <div className="sgroup clip">{s.team?.name ?? "Team"}</div>
          {item("/settings/team", "Team", <Users size={15} />)}
          <Link key="/settings/members" href="/settings/members" className={`sitem ${path === "/settings/members" ? "on" : ""}`}><UserPlus size={15} />Members{(s.team?.requests ?? 0) > 0 && <span className="n hot">{s.team!.requests}</span>}</Link>
          {item("/settings/billing", "Plan and billing", <CreditCard size={15} />)}
        </>
      )}
      {empty && team?.admin && (
        <>
          <div className="sgroup clip">{team.name}</div>
          {item("/settings/team", "Team", <Users size={15} />)}
          {item("/settings/billing", "Plan and billing", <CreditCard size={15} />)}
        </>
      )}
      <div className="sgroup">You</div>
      {item("/settings/account", "Account", <Avatar t={s?.me ?? me ?? { name: "You" }} size="sm" />)}
      {item("/settings/appearance", "Appearance", <Sun size={15} />)}
    </>
  );
}

export function SearchButton() {
  // Pages are rendered before anyone visits, with no keyboard to ask about, so this
  // starts as "Ctrl" and switches to "⌘" once it's running on a Mac.
  const [key, setKey] = useState("Ctrl");
  useEffect(() => setKey(mod()), []);
  return (
    <button className="search-btn" onClick={() => dispatchEvent(new Event("dumpling:command"))}>
      <Search size={14} /><span className="grow">Search</span><Keys k={[key, "K"]} />
    </button>
  );
}

export { dateWords };
