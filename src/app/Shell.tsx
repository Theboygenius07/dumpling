"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, BadgeCheck, ChartColumn, Check, ChevronDown, ChevronsUpDown, FlaskConical, Inbox, Keyboard, Lightbulb, ListChecks, LogOut, Menu, Monitor, Moon, Plug, Plus, Settings, Sun, Ticket, X } from "lucide-react";
import { Avatar, Dots, DumplingMark, Wordmark, queue, useStore, useTheme, type State } from "./ui";
import { CommandMenu, GetStarted, PlanCard, SearchButton, SettingsNav, ShortcutSheet, UpgradeModal, useShortcuts } from "./chrome";
import { cycleOnly } from "@/lib/readiness";
import "./workspace.css";

type Role = "tester" | "manager" | "developer" | "workspace" | "anyone";
type Area = Role;
type Item = { href: string; label: string; icon: React.ReactNode; role: Role; n?: number; hot?: boolean };

function roleOf(path: string): Role {
  if (path.startsWith("/test") || path.startsWith("/notes")) return "tester";
  if (path.startsWith("/tickets")) return "developer";
  if (path.startsWith("/settings/account") || path.startsWith("/settings/appearance")) return "anyone" as Role;
  if (path.startsWith("/connect") || path.startsWith("/settings") || path.startsWith("/workspaces")) return "workspace";
  return "manager";
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const role = roleOf(path);
  const { s, empty, testerId } = useStore();
  // On a phone the sidebar is a drawer behind the top bar's menu button.
  const [nav, setNav] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { setNav(false); }, [path]);
  useEffect(() => {
    if (!nav) return;
    closeBtn.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setNav(false); menuBtn.current?.focus(); } };
    addEventListener("keydown", esc);
    document.documentElement.style.overflow = "hidden";
    return () => { removeEventListener("keydown", esc); document.documentElement.style.overflow = ""; };
  }, [nav]);
  const keys = useShortcuts(s?.me.role);
  const router = useRouter();
  // Signed in with no product: onboarding makes one. Settings stays open, so an
  // owner whose last product was deleted can still reach Account, Team and Billing.
  const noProductOk = path.startsWith("/workspaces") || path.startsWith("/settings");
  useEffect(() => { if (empty && !FULL.test(path) && !noProductOk) router.replace("/welcome"); }, [empty, path, router, noProductOk]);
  const overlays = (
    <>
      <UpgradeModal />
      {keys.menu && <CommandMenu onClose={() => keys.setMenu(false)} onShortcuts={() => keys.setSheet(true)} />}
      {keys.sheet && <ShortcutSheet role={s?.me.role} onClose={() => keys.setSheet(false)} />}
    </>
  );
  // The site, the voiceover recorder, sign-in and onboarding are full-screen, outside the app frame.
  if (path === "/" || FULL.test(path)) return <>{children}{!/^\/(pricing|terms|privacy|voice)/.test(path) && path !== "/" && overlays}</>;
  if (empty && !noProductOk) return <div className="loading" style={{ minHeight: "100vh" }}><Dots /></div>;
  const inSettings = path.startsWith("/settings");
  const demoGuide = !!s?.demo && s.me.role === "manager" && !inSettings;

  const mine = s?.feedback.filter((f) => f.testerId === testerId) ?? [];
  // A manager's question, or Dumpling asking them to check a fix.
  const questions = mine.filter((f) => f.messages.some((m) => m.question && !m.answered && (m.from === "manager" || !!m.retest))).length;
  const waiting = s ? queue(s).length : 0;
  const ideas = s?.groups.filter((g) => g.status === "idea" || (g.status === "open" && s.feedback.find((f) => f.id === g.memberIds[0])?.analysis?.kind === "idea")).length ?? 0;
  const fromApps = s?.feedback.filter((f) => f.source !== "tester").length ?? 0;

  const groups: { label: string; items: Item[] }[] = [
    { label: "Tester", items: [
      { href: "/test", label: "Run tests", icon: <FlaskConical size={15} />, role: "tester" },
      { href: "/notes", label: "My notes", icon: <Inbox size={15} />, role: "tester", n: questions || mine.length, hot: questions > 0 },
    ] },
    { label: "UAT manager", items: [
      { href: "/review", label: "Review", icon: <ListChecks size={15} />, role: "manager", n: waiting, hot: waiting > 0 },
      { href: "/ideas", label: "Ideas", icon: <Lightbulb size={15} />, role: "manager", n: ideas },
      { href: "/insights", label: "Insights", icon: <ChartColumn size={15} />, role: "manager" },
      { href: "/signoff", label: "Sign-off", icon: <BadgeCheck size={15} />, role: "developer" },
    ] },
    { label: "Developer", items: [
      { href: "/tickets", label: "Tickets", icon: <Ticket size={15} />, role: "developer", n: s?.tickets.length ?? 0 },
    ] },
    { label: "Product", items: [
      { href: "/connect", label: "Connect your app", icon: <Plug size={15} />, role: "workspace", n: fromApps || undefined },
      { href: "/settings", label: "Settings", icon: <Settings size={15} />, role: "workspace" },
    ] },
  ];
  // The interface shows each role what it can use; the server enforces the same rules.
  const can: Record<string, Role[]> = { Tester: ["manager", "tester"], "UAT manager": ["manager"], Developer: ["manager", "developer"], Product: ["manager"] };
  const myRole = s?.me.role ?? "manager";
  const shown = groups.filter((g) => can[g.label]!.includes(myRole as Role));
  const here = groups.flatMap((g) => g.items).find((i) => path.startsWith(i.href));
  const areaRoles: Record<Area, Role[]> = { tester: ["manager", "tester"], manager: ["manager"], developer: ["manager", "developer"], workspace: ["manager"], anyone: ["manager", "tester", "developer"] };
  const area: Area = role === "anyone" ? "anyone" : here?.role ?? role;
  const allowed = !s || areaRoles[area].includes(myRole as Role);

  return (
    <div className={`app${nav ? " nav-open" : ""}`}>
      <aside className="side" id="app-nav" aria-label="Main">
        <div className="side-top">
          <Link href="/insights" className="ws" aria-label="Dumpling, home"><Wordmark size={22} /></Link>
          <button ref={closeBtn} className="icon-btn side-close" onClick={() => { setNav(false); menuBtn.current?.focus(); }} aria-label="Close menu"><X size={18} /></button>
        </div>
        {inSettings ? <SettingsNav s={s} path={path} /> : (
          <>
            <WorkspaceSwitcher />
            <SearchButton />
            {shown.map((g) => (
              <div key={g.label}>
                <div className="sgroup">{g.label}</div>
                {g.items.map((i) => (
                  <Link key={i.href} href={i.href} className={`sitem ${path === i.href || (path.startsWith(i.href + "/") && !g.items.some((o) => o.href !== i.href && path.startsWith(o.href))) ? "on" : ""}`}>
                    {i.icon}{i.label}
                    {i.n != null && i.n > 0 && <span className={`n${i.hot ? " hot" : ""}`}>{i.n}</span>}
                  </Link>
                ))}
              </div>
            ))}
          </>
        )}
        <div className="side-foot">
          {s && !inSettings && <GetStarted s={s} />}
          {s && <PlanCard s={s} />}
          <Account />
        </div>
      </aside>
      {nav && <button className="scrim" aria-label="Close menu" tabIndex={-1} onClick={() => setNav(false)} />}
      <div className="main">
        <header className="ph">
          <button ref={menuBtn} className="icon-btn menu-btn" onClick={() => setNav(true)} aria-label="Open menu" aria-expanded={nav} aria-controls="app-nav"><Menu size={20} /></button>
          <span className="crumb">{inSettings ? <Settings size={15} /> : here?.icon}<span>{inSettings ? "Settings" : here?.label ?? "Dumpling"}</span></span>
          <span className="spacer" />
          <ThemeToggle />
          {s?.demo && s.me.role === "manager" ? <DemoSwitch view={view(role)} /> : <Viewing />}
        </header>
        {demoGuide && s && <DemoHint s={s} view={view(role)} path={path} />}
        <div className="content">
          {allowed ? children : (
            <div className="page panel"><div className="empty"><b>Not part of your role here</b><p className="small">You’re a {myRole} in {s?.cycle.product}. Ask a manager of {s?.cycle.product} if you need more.</p></div></div>
          )}
        </div>
      </div>
      {s && !inSettings && <TabBar path={path} items={tabsFor(myRole === "manager" ? view(role) : (myRole as View), groups)} onMore={() => setNav(true)} moreOpen={nav} />}
      {overlays}
    </div>
  );
}

/** A phone's places for the role in view: a tester runs tests and reads their notes; a manager
    reviews, sorts ideas, reads insights and signs off; a developer works tickets. */
function tabsFor(v: View, groups: { label: string; items: Item[] }[]): Item[] {
  const all = groups.flatMap((g) => g.items);
  const pick = (...hrefs: string[]) => hrefs.map((h) => all.find((i) => i.href === h)).filter(Boolean) as Item[];
  return v === "tester" ? pick("/test", "/notes") : v === "developer" ? pick("/tickets", "/signoff") : pick("/review", "/ideas", "/insights", "/signoff");
}

/** On a phone the sidebar's places for this role sit along the bottom, under the thumb;
    everything else is one tap away behind More. */
function TabBar({ path, items, onMore, moreOpen }: { path: string; items: Item[]; onMore: () => void; moreOpen: boolean }) {
  return (
    <nav className="tabbar" aria-label="Places">
      {items.map((i) => {
        const on = path === i.href || path.startsWith(i.href + "/");
        return (
          <Link key={i.href} href={i.href} className="tab" aria-current={on ? "page" : undefined}>
            <span className="tab-ic">{i.icon}{i.n != null && i.n > 0 && i.hot ? <b className="tab-n">{i.n}</b> : null}</span>
            <span className="tab-l">{i.label}</span>
          </Link>
        );
      })}
      <button type="button" className="tab" onClick={onMore} aria-expanded={moreOpen} aria-controls="app-nav">
        <span className="tab-ic"><Menu size={22} strokeWidth={1.9} /></span>
        <span className="tab-l">More</span>
      </button>
    </nav>
  );
}

/** One click between light and dark, from any page. "System" stays in Settings › Appearance. */
function ThemeToggle() {
  const [pref, setPref] = useTheme();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, [pref]);
  return (
    <button className="icon-btn theme-btn" onClick={() => setPref(dark ? "light" : "dark")} aria-label={dark ? "Switch to light" : "Switch to dark"} title={dark ? "Light" : "Dark"}>
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

const FULL = /^\/(voice|signin|signup|forgot|reset|welcome|pricing|terms|privacy)(\/|$)/;
/** The site's own pages, where "Try the live demo" lives. */

function WorkspaceSwitcher() {
  const { s, workspaces, switchTo, refresh } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, [open]);
  if (!s) return null;
  // The product is named on the line above, so the cycle drops it: "chalk beta · UAT cycle 1" reads "beta · UAT cycle 1".
  const only = cycleOnly(s.cycle.product, s.cycle.name);
  const lead = `${s.cycle.product.trim().toLowerCase()} `;
  const sub = only !== s.cycle.name || lead.length < 2 || !s.cycle.name.toLowerCase().startsWith(lead) ? only : s.cycle.name.slice(lead.length).trim() || s.cycle.name;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="cyc" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="Switch product">
        <span className="ws-prod">{s.cycle.product.slice(0, 1).toUpperCase()}</span>
        <span className="cyc-text">
          <span className="cyc-name">{s.cycle.product}</span>
          <span className="cyc-sub"><i /><span className="clip">{sub}</span></span>
        </span>
        <ChevronsUpDown size={14} className="muted" />
      </button>
      {open && (
        <div className="menu down" role="menu">
          <div className="menu-label">Products</div>
          {workspaces.map((w) => (
            <button key={w.id} role="menuitem" className={w.id === s.workspace ? "on" : ""} onClick={async () => { setOpen(false); if (w.id !== s.workspace) { await switchTo(w.id); router.push("/insights"); } }}>
              <span className="ws-prod sm">{w.name.slice(0, 1).toUpperCase()}</span>
              <span className="grow clip" style={{ fontWeight: 500 }}>{w.name}</span>
              {w.id === s.workspace && <Check size={14} />}
            </button>
          ))}
          <div className="hr" />
          <button role="menuitem" onClick={() => { setOpen(false); router.push("/workspaces/new"); }}><Plus size={14} /><span>New product</span></button>
          {!workspaces.some((w) => w.id === "ws_chalk" || w.id.startsWith("ws_demo_")) && (
            <button role="menuitem" onClick={async () => { setOpen(false); await fetch("/api/seed", { method: "POST" }); await refresh(); router.push("/insights"); }}><DumplingMark size={14} /><span>Open the chalk demo</span></button>
          )}
        </div>
      )}
    </div>
  );
}

/** Closes a menu on a click outside it. */
function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("mousedown", on);
    addEventListener("keydown", esc);
    return () => { removeEventListener("mousedown", on); removeEventListener("keydown", esc); };
  }, [open, close]);
  return ref;
}

const isGuest = (email: string) => email.endsWith("@demo.dumpling");

function Account() {
  const { s, me } = useStore();
  const router = useRouter();
  const [theme, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  if (!me) return null;
  // A demo visitor has no account of their own: the row is the demo, not a person.
  const guest = isGuest(me.email);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-label">{guest ? "Your own copy of the demo" : me.email}</div>
          {guest
            ? <button role="menuitem" onClick={() => { setOpen(false); router.push("/signup"); }}><ArrowRight size={14} /><span>Start your own team</span></button>
            : <button role="menuitem" onClick={() => { setOpen(false); router.push("/settings/account"); }}><Settings size={14} /><span>Account settings</span></button>}
          <div className="menu-theme" role="radiogroup" aria-label="Theme">
            {([["light", <Sun key="l" size={14} />, "Light"], ["dark", <Moon key="d" size={14} />, "Dark"], ["system", <Monitor key="s" size={14} />, "System"]] as const).map(([v, ic, l]) => (
              <button key={v} role="radio" aria-checked={theme === v} className={theme === v ? "on" : ""} onClick={() => setTheme(v)} title={`${l} theme`}>{ic}<span>{l}</span></button>
            ))}
          </div>
          <button role="menuitem" onClick={() => { setOpen(false); dispatchEvent(new KeyboardEvent("keydown", { key: "?" })); }}><Keyboard size={14} /><span className="grow">Keyboard shortcuts</span><kbd className="kbd">?</kbd></button>
          <div className="hr" />
          <button role="menuitem" onClick={async () => { await fetch("/api/auth/signout", { method: "POST" }); location.href = guest ? "/" : "/signin"; }}><LogOut size={14} /><span>{guest ? "Leave the demo" : "Sign out"}</span></button>
        </div>
      )}
      <button className="me-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        {guest ? <span className="avatar ph-ic"><DumplingMark size={15} /></span> : <Avatar t={me} />}
        <span className="grow">
          <div className="nm clip">{guest ? "Live demo" : me.name}</div>
          <div className="sb">{guest ? "Nothing here is real" : s ? `${s.me.role[0]!.toUpperCase()}${s.me.role.slice(1)} · ${s.cycle.product}` : "Signed in"}</div>
        </span>
        <ChevronsUpDown size={14} className="muted" />
      </button>
    </div>
  );
}

/** Who you are, top right. Outside the demo, a label: you, and your role here. */
function Viewing() {
  const { s } = useStore();
  if (!s) return null;
  return (
    <span className="viewing" title={`${s.me.name} · ${s.me.role}`}>
      <Avatar t={s.me} size="sm" /><span className="v-long">{s.me.name} · {s.me.role}</span><span className="v-short">{s.me.name.split(" ")[0]}</span>
    </span>
  );
}

type View = "manager" | "tester" | "developer";
/** Whose view a page shows: testers run tests, developers work tickets, managers everything else. */
const view = (role: Role): View => (role === "tester" || role === "developer" ? role : "manager");
type Who = { key: string; name: string; long: string; sub: string; view: View; href: string; tester?: string };

/** The demo's people: its UAT manager, each sample tester, and the developers. */
function demoPeople(s: State): Who[] {
  const manager = s.manager.split(" (")[0]!;
  const testers = s.testers.filter((x) => !x.userId && x.id.startsWith("t_") && x.id !== "t_field");
  return [
    { key: "manager", name: manager, long: `${manager} · UAT manager`, sub: "UAT manager: reviews and decides", view: "manager", href: "/review" },
    ...testers.map((t) => ({ key: t.id, name: t.name, long: `${t.name} · tester`, sub: `Tester · ${t.env.browser} on ${t.env.os}`, view: "tester" as View, href: "/test", tester: t.id })),
    { key: "developer", name: "Dev team", long: "Dev team · developer", sub: "Developer: fixes tickets", view: "developer", href: "/tickets" },
  ];
}

/**
 * In the demo, the one place that says whose view this is, and switches it:
 * the UAT manager's, any sample tester's, or the developers'.
 */
function DemoSwitch({ view }: { view: View }) {
  const { s, testerId, setTesterId } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  if (!s) return null;
  const people = demoPeople(s);
  const now = view === "tester" ? people.find((p) => p.tester === testerId) ?? people.find((p) => p.view === "tester") : view === "developer" ? people.find((p) => p.key === "developer") : people[0];
  if (!now) return null;
  return (
    <div ref={ref} className="viewing-wrap">
      <button className="viewing viewing-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={`Viewing as ${now.long}. Change whose view this is.`}>
        <Avatar t={now} size="sm" /><span className="v-long">Viewing as {now.long}</span><span className="v-short">{now.name.split(" ")[0]}</span><ChevronDown size={13} className="muted" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-label">See the demo as</div>
          {people.map((p) => (
            <button key={p.key} role="menuitem" className={p.key === now.key ? "on" : ""} onClick={() => {
              setOpen(false);
              if (p.tester) setTesterId(p.tester);
              if (p.view !== view) router.push(p.href);
            }}>
              <Avatar t={p} size="sm" />
              <span className="grow"><div style={{ fontWeight: 500 }}>{p.name}</div><div className="label">{p.sub}</div></span>
              {p.key === now.key && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One plain line of what to try next in the demo, for the view you're in. */
function DemoHint({ s, view, path }: { s: State; view: View; path: string }) {
  const manager = s.manager.split(" (")[0]!.split(" ")[0]!;
  return (
    <p className="demo-hint">
      {view === "tester" ? <>Try this: say how a step went, then switch to {manager} at the top right to see your note arrive.</>
        : view === "developer" ? <>Try this: mark a ticket fixed, then switch to a tester at the top right to retest it.</>
        : <>Try this: decide a case in {path === "/review" ? "Review" : <Link className="link" href="/review">Review</Link>}, then switch to a tester at the top right to see what they hear back.</>}
    </p>
  );
}
