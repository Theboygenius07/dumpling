"use client";
// Onboarding: from a new account to a team that can start testing, one quiet
// question at a time, as Linear does it. Every step but the first two can wait.
// A reload part-way through carries on at the same step, and someone who already
// runs a team (an owner whose last product was deleted) starts at its next product.
import "../workspace.css";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, FlaskConical, ListChecks, Plug, Plus, Trash2 } from "lucide-react";
import { Bun, Dots, Wordmark, UpgradeError, gbp, lim, post, signedIn, toSignIn, useStore } from "../ui";
import { Seg, choosePlan, loadTeam, priceOf, type TeamInfo } from "../chrome";
import { contactHref } from "@/lib/contact";

type Step = { action: string; expected: string };
const TEMPLATES: { id: string; title: string; area: string; blurb: string; steps: Step[] }[] = [
  { id: "signup", title: "Sign up and get started", area: "Onboarding", blurb: "A new user's first 5 minutes", steps: [
    { action: "Open the app and create an account with your work email", expected: "You land on the welcome screen, signed in" },
    { action: "Follow the setup steps until they’re done", expected: "Each step saves and the next one opens" },
    { action: "Do the main thing the app is for, once", expected: "It works, and you can see the result" },
    { action: "Sign out, then sign back in", expected: "Everything you did is still there" },
  ] },
  { id: "checkout", title: "Buy something", area: "Checkout", blurb: "Basket to confirmation", steps: [
    { action: "Find a product and add it to your basket", expected: "The basket shows it at the right price" },
    { action: "Go to checkout and enter a delivery address", expected: "The address is accepted and delivery options appear" },
    { action: "Pay with the test card 4242 4242 4242 4242", expected: "You see a confirmation with an order number" },
    { action: "Open your order history", expected: "The new order is listed" },
  ] },
  { id: "invite", title: "Invite a teammate", area: "Collaboration", blurb: "Sharing works end to end", steps: [
    { action: "Find where to invite people", expected: "There’s a clear way to invite someone" },
    { action: "Invite a second email address you can open", expected: "An invitation email arrives" },
    { action: "Accept the invitation from that email", expected: "The new person joins and sees the shared work" },
  ] },
  { id: "blank", title: "Start from scratch", area: "General", blurb: "Write your own steps", steps: [{ action: "", expected: "" }] },
];

const STEPS = ["Team", "Product", "Script", "Testers", "Plan"];
type TeamRef = { id: string; name: string; products: number };
type JoinInfo = { work: boolean; domain: string | null; suggestedName: string | null; team: TeamRef | null; request: { id: string; team: string; at: string } | null; own: TeamRef | null };
type Script = { title: string; area: string; steps: Step[] };
type Invited = { email: string; link: string | null; emailed: boolean };

// Where someone is in setting up a product, kept in this browser for a day or until they finish.
type Progress = { ws: string; step: number; product: string; own: TeamRef | null; tpl: string; script: Script; invited: Invited[]; at?: number };
const KEY = "dumpling.onboarding";
const loadProgress = (): Progress | null => {
  try { const x = JSON.parse(localStorage.getItem(KEY) ?? "null") as Progress | null; return x && Date.now() - (x.at ?? 0) < 86_400_000 ? x : null; } catch { return null; }
};
const saveProgress = (x: Progress) => { try { localStorage.setItem(KEY, JSON.stringify({ ...x, at: Date.now() })); } catch {} };
const clearProgress = () => { try { localStorage.removeItem(KEY); } catch {} };
const homeOf = (role?: string) => (role === "tester" ? "/test" : role === "developer" ? "/tickets" : "/review");
/** A plan picked on the pricing page, waiting since sign-up. */
const wantedPlan = (): { plan: "team" | "business"; interval: "month" | "year" | null } | null => {
  try {
    const w = JSON.parse(sessionStorage.getItem("dumpling.plan") ?? "null");
    return w?.plan === "team" || w?.plan === "business" ? { plan: w.plan, interval: w.interval === "month" || w.interval === "year" ? w.interval : null } : null;
  } catch { return null; }
};

export default function Welcome() {
  const { me, refresh, toast } = useStore();
  const [step, setStep] = useState(-1); // -1 while checking whether onboarding is needed
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [team, setTeam] = useState("");
  const [p, setP] = useState({ product: "", productAbout: "", productUrl: "" });
  const [tpl, setTpl] = useState("signup");
  const [script, setScript] = useState<Script>({ title: TEMPLATES[0]!.title, area: TEMPLATES[0]!.area, steps: TEMPLATES[0]!.steps });
  const [emails, setEmails] = useState("");
  const [invited, setInvited] = useState<Invited[]>([]);
  // The product made at step 2, and the team it belongs to when that team already existed.
  const [ws, setWs] = useState<string | null>(null);
  const [own, setOwn] = useState<TeamRef | null>(null);
  const [info, setInfo] = useState<TeamInfo | null>(null);
  const [plan, setPlan] = useState<"free" | "team" | "business">("free");
  const [iv, setIv] = useState<"month" | "year">("year");
  const first = useRef<HTMLInputElement>(null);
  // Someone whose company is already here can ask to join it instead of starting a second team.
  const [join, setJoin] = useState<JoinInfo | null>(null);
  const [gate, setGate] = useState<"join" | "wait" | null>(null);
  const [note, setNote] = useState("");
  const [byDomain, setByDomain] = useState(true);

  useEffect(() => {
    (async () => {
      if ((await signedIn()) === false) { toSignIn(); return; }
      const r = await fetch("/api/state", { cache: "no-store" });
      if (r.status === 401) { toSignIn(); return; }
      const j = await r.json().catch(() => null);
      const want = wantedPlan();
      if (want) { setPlan(want.plan); if (want.interval) setIv(want.interval); }
      if (j && !j.empty) {
        // Part-way through setting up this product: carry on at the same step.
        const saved = loadProgress();
        if (saved && saved.ws === j.workspace && j.me?.role === "manager" && saved.step >= 2 && saved.step <= 4) {
          setWs(saved.ws); setOwn(saved.own); setP((x) => ({ ...x, product: saved.product })); setTpl(saved.tpl); setScript(saved.script); setInvited(saved.invited);
          setStep(saved.step);
          return;
        }
        // Everyone else who is already in a product (an invited tester, a returning manager) skips onboarding.
        location.href = homeOf(j.me?.role);
        return;
      }
      clearProgress();
      const ji: JoinInfo | null = await fetch("/api/join", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (ji) {
        setJoin(ji);
        // They already run a team: its next product, never a request to join it.
        if (ji.own) { setOwn(ji.own); setStep(1); return; }
        if (ji.suggestedName) setTeam(ji.suggestedName);
        if (ji.request) setGate("wait");
        else if (ji.team && !new URLSearchParams(location.search).has("new")) setGate("join");
      }
      setStep(0);
    })().catch(() => setStep(0));
  }, []);
  useEffect(() => { if (me && !team) setTeam(""); }, [me, team]);
  useEffect(() => { setErr(null); requestAnimationFrame(() => first.current?.focus()); if (step === 4 && !info) loadTeam().then(setInfo); }, [step, info]);
  useEffect(() => {
    if (step === 5) clearProgress();
    else if (ws && step >= 2 && step <= 4) saveProgress({ ws, step, product: p.product, own, tpl, script, invited });
  }, [ws, step, p.product, own, tpl, script, invited]);
  // The plan step: a team that already pays has nothing to choose, and without
  // payments switched on, nothing starts a trial.
  useEffect(() => {
    if (step !== 4 || !info) return;
    if (info.plan.id !== "free") setStep(5);
    else if (info.billing === "off") setPlan("free");
  }, [step, info]);

  useEffect(() => {
    if (gate !== "wait") return;
    const id = setInterval(async () => {
      const j = await fetch("/api/state", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      if (j && !j.empty) location.href = homeOf(j.me?.role);
    }, 10_000);
    return () => clearInterval(id);
  }, [gate]);

  const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  async function guard(fn: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await fn(); } catch (e) { if (!(e instanceof UpgradeError)) setErr((e as Error).message); } finally { setBusy(false); }
  }

  const next = {
    0: () => setStep(1),
    1: () => guard(async () => {
      const made = await post<{ id: string }>("/api/workspaces", own ? { ...p, team: own.id } : { ...p, teamName: team.trim() || undefined, joinByDomain: !!join?.work && byDomain });
      setWs(made.id);
      await refresh();
      setStep(2);
    }),
    2: () => guard(async () => {
      await post("/api/scripts", { scripts: [{ title: script.title, area: script.area, steps: script.steps.filter((x) => x.action.trim()) }] });
      setStep(3);
    }),
    3: () => guard(async () => {
      const out: typeof invited = [];
      for (const email of list) {
        const r = await post<{ token?: string; emailed?: boolean }>("/api/members", { action: "invite", email, role: "tester" });
        out.push({ email, emailed: !!r.emailed, link: r.token ? `${location.origin}/signup?invite=${r.token}` : null });
      }
      setInvited((x) => [...x, ...out]);
      setEmails("");
      if (out.every((x) => x.emailed || !x.link)) setStep(4);
    }),
    4: () => guard(async () => {
      try { sessionStorage.removeItem("dumpling.plan"); } catch {}
      if (plan === "free") { setStep(5); return; }
      clearProgress();
      await choosePlan(plan, iv);
    }),
  } as Record<number, () => void>;

  const off = info?.billing === "off";
  const canNext =
    step === 0 ? true
    : step === 1 ? !!p.product.trim()
    : step === 2 ? !!script.title.trim() && script.steps.some((x) => x.action.trim())
    : step === 3 ? list.length > 0
    : true;

  if (step === -1) return <div className="onb"><div className="loading" style={{ minHeight: "100vh" }}><Dots /></div></div>;

  return (
    <div className="onb">
      <header className="onb-bar">
        <span className="onb-logo"><Wordmark size={26} /></span>
        {step < 5 && !gate ? <div className="onb-progress" aria-label={`Step ${step + 1} of ${STEPS.length}`}>{STEPS.map((x, i) => <i key={x} className={i < step ? "done" : i === step ? "on" : ""} title={x} />)}</div> : <span />}
        <span className="onb-bar-end">
          {own && <Link className="link quiet" href="/settings/team">Settings</Link>}
          <button className="link quiet" onClick={async () => { await fetch("/api/auth/signout", { method: "POST" }); location.href = "/signin"; }}>Sign out</button>
        </span>
      </header>

      {gate === "join" && join?.team && (
        <form className="onb-in" onSubmit={(e) => { e.preventDefault(); guard(async () => { await post("/api/join", { action: "request", team: join.team!.id, note }); setJoin({ ...join, request: { id: "", team: join.team!.name, at: new Date().toISOString() } }); setGate("wait"); }); }}>
          <span className="onb-kicker">Welcome{me ? `, ${me.name.split(" ")[0]}` : ""}</span>
          <h1>{join.team.name} is already on Dumpling</h1>
          <p className="onb-sub">People at @{join.domain} can ask to join. A manager at {join.team.name} reviews every request and chooses what you can see{join.team.products > 1 ? ` across its ${join.team.products} products` : ""}.</p>
          <label className="field"><span className="label">A note for them <span className="muted">(optional)</span></span>
            <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="I’m on the payments squad and testing the new checkout." />
          </label>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="onb-actions">
            <button type="button" className="btn ghost" onClick={() => setGate(null)} disabled={busy}>Start a separate team</button>
            <span className="spacer" />
            <button className="btn primary lg" disabled={busy}>{busy ? <Dots /> : <>Ask to join {join.team.name} <ArrowRight size={14} /></>}</button>
          </div>
        </form>
      )}

      {gate === "wait" && join?.request && (
        <div className="onb-in">
          <div className="onb-done">
            <Bun mood="look" size={72} />
            <h1>Waiting for {join.request.team}</h1>
            <p className="onb-sub">A manager there will let you in and choose your role. {join.work ? "We’ll email you as soon as they do." : ""} This page moves on by itself.</p>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="onb-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => guard(async () => { await post("/api/join", { action: "cancel" }); setJoin({ ...join, request: null }); setGate(join.team ? "join" : null); })}>Cancel the request</button>
            <span className="spacer" />
            <button type="button" className="btn" disabled={busy} onClick={() => guard(async () => { await post("/api/join", { action: "cancel" }); setJoin({ ...join, request: null }); setGate(null); })}>Start a separate team instead</button>
          </div>
        </div>
      )}

      {!gate && <form className="onb-in" onSubmit={(e) => { e.preventDefault(); if (canNext && !busy) next[step]?.(); }}>
        {step === 0 && (
          <>
            <span className="onb-kicker">Welcome{me ? `, ${me.name.split(" ")[0]}` : ""}</span>
            <h1>What’s your team called?</h1>
            <p className="onb-sub">Usually your company’s name. A team holds your plan and every product you test.</p>
            <input ref={first} className="input lg" value={team} onChange={(e) => setTeam(e.target.value)} placeholder={me ? `${me.name.split(" ")[0]}’s team` : "Acme"} aria-label="Team name" maxLength={60} />
            {join?.work && join.domain && (
              <label className="check-row">
                <input type="checkbox" checked={byDomain} onChange={(e) => setByDomain(e.target.checked)} />
                <span><b>Let people at @{join.domain} ask to join</b><span className="small muted">Teammates who sign up with their work email find this team. A manager approves each one and picks what they can see.</span></span>
              </label>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <span className="onb-kicker">{own ? own.name : "Your product"}</span>
            <h1>{own ? "What are you testing next?" : "What are you testing?"}</h1>
            <p className="onb-sub">{own ? `Add the next product for ${own.name}. Dumpling reads every note with it in mind.` : "Dumpling reads every note with this in mind. You can test more products later."}</p>
            <div className="stack-16">
              <label className="field"><span className="label">Product name</span><input ref={first} className="input lg" value={p.product} onChange={(e) => setP({ ...p, product: e.target.value })} placeholder="Ledgerly" maxLength={40} /></label>
              <label className="field"><span className="label">What it is, in a few words</span><input className="input" value={p.productAbout} onChange={(e) => setP({ ...p, productAbout: e.target.value })} placeholder="a bookkeeping app for small shops" maxLength={120} /></label>
              <label className="field"><span className="label">Where testers open it <span className="muted">(optional)</span></span><input className="input" value={p.productUrl} onChange={(e) => setP({ ...p, productUrl: e.target.value })} placeholder="https://staging.ledgerly.app" /></label>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <span className="onb-kicker">The first test script</span>
            <h1>What should testers try?</h1>
            <p className="onb-sub">A few steps, each with what should happen. Testers say how each one went, in their own words.</p>
            <div className="tpls" role="radiogroup" aria-label="Start from">
              {TEMPLATES.map((t) => (
                <button type="button" key={t.id} role="radio" aria-checked={tpl === t.id} className={`tpl${tpl === t.id ? " on" : ""}`} onClick={() => { setTpl(t.id); setScript({ title: t.id === "blank" ? "" : t.title, area: t.area, steps: t.steps.map((x) => ({ ...x })) }); }}>
                  <b>{t.title}</b><span>{t.blurb}</span>
                </button>
              ))}
            </div>
            <div className="onb-script">
              <input ref={first} className="title-input" value={script.title} onChange={(e) => setScript({ ...script, title: e.target.value })} placeholder="Name this script" aria-label="Script name" />
              {script.steps.map((st, k) => (
                <div key={k} className="step-edit">
                  <span className="snum">{k + 1}</span>
                  <input className="input" value={st.action} onChange={(e) => setScript({ ...script, steps: script.steps.map((x, j) => (j === k ? { ...x, action: e.target.value } : x)) })} placeholder="What the tester does" aria-label={`Step ${k + 1}: what the tester does`} />
                  <input className="input" value={st.expected} onChange={(e) => setScript({ ...script, steps: script.steps.map((x, j) => (j === k ? { ...x, expected: e.target.value } : x)) })} placeholder="What should happen" aria-label={`Step ${k + 1}: what should happen`} />
                  <button type="button" className="icon-btn" disabled={script.steps.length < 2} onClick={() => setScript({ ...script, steps: script.steps.filter((_, j) => j !== k) })} aria-label={`Remove step ${k + 1}`}><Trash2 size={14} /></button>
                </div>
              ))}
              <button type="button" className="btn sm ghost" onClick={() => setScript({ ...script, steps: [...script.steps, { action: "", expected: "" }] })}><Plus size={13} />Add a step</button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <span className="onb-kicker">Your testers</span>
            <h1>Who’s testing {p.product || "it"}?</h1>
            <p className="onb-sub">Paste their emails. They’ll follow your script and every note they send is read by a person. Free includes 25 testers; paid plans, as many as you like.</p>
            <textarea ref={first as unknown as React.Ref<HTMLTextAreaElement>} className="textarea" rows={4} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder={"amara@company.com, leo@company.com"} aria-label="Tester emails" />
            {invited.length > 0 && (
              <div className="onb-invited">
                {invited.map((x) => (
                  <div key={x.email} className="row between">
                    <span className="row gap-12 small"><Check size={14} className="ok" />{x.email}</span>
                    {x.emailed ? <span className="small muted">Emailed</span> : x.link ? <button type="button" className="btn sm" onClick={async () => { await navigator.clipboard.writeText(x.link!); toast("Link copied."); }}><ClipboardCheck size={13} />Copy their link</button> : <span className="small muted">Joined</span>}
                  </div>
                ))}
                {invited.some((x) => !x.emailed && x.link) && <p className="small muted">Email isn’t set up on this server yet, so send each link yourself. They’re also in Settings, under Testers.</p>}
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <span className="onb-kicker">Your plan</span>
            <h1>{off ? "Start on Free" : "Start free, or try Team for 14 days"}</h1>
            <p className="onb-sub">{off ? "Paid plans are opened by contacting us for now. Free works in the meantime, and moving up later keeps everything." : "Paid plans have unlimited testers and developers; managers are seats. Change plan any time."}</p>
            <div className="row end"><Seg value={iv} onChange={setIv} /></div>
            {!info ? <div className="loading" style={{ minHeight: 160 }}><Dots /></div> : (
              <div className="onb-plans" role="radiogroup" aria-label="Plan">
                {info.plans.filter((x) => x.id !== "enterprise").map((x) => {
                  const pr = priceOf(x, iv);
                  return (
                    <button type="button" key={x.id} role="radio" aria-checked={plan === x.id} className={`onb-plan${plan === x.id ? " on" : ""}`} onClick={() => setPlan(x.id as typeof plan)}>
                      <span className="row between"><b>{x.name}</b><span className="radio" /></span>
                      <span className="onb-price">{pr ? <>{gbp(pr)}<small>/mo</small></> : "£0"}</span>
                      <span className="small muted">{lim(x.testers)} testers · {lim(x.managers)} managers · {lim(x.workspaces)} {x.workspaces === 1 ? "product" : "products"}</span>
                      <span className="small muted">{x.aiNotes ? `AI reads ${x.aiNotes.toLocaleString("en-GB")} notes a month` : "Notes read with plain rules"}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {step === 5 && (
          <div className="onb-done">
            <span className="tick lg"><Check size={20} strokeWidth={3} /></span>
            <h1>{p.product || "Your product"} is ready to test</h1>
            <p className="onb-sub">Here’s where to go next. The list also sits in your sidebar until it’s done.</p>
            <div className="onb-next">
              <Link href="/review" className="onb-row"><ListChecks size={16} /><span className="grow"><b>Review notes as they arrive</b><span>Duplicates fold into one case. You decide each one.</span></span><ArrowRight size={14} /></Link>
              <Link href="/test" className="onb-row"><FlaskConical size={16} /><span className="grow"><b>Try your script as a tester</b><span>See exactly what your testers will see.</span></span><ArrowRight size={14} /></Link>
              <Link href="/connect" className="onb-row"><Plug size={16} /><span className="grow"><b>Add the feedback button to your app</b><span>One line of code. Real users’ notes join the same queue.</span></span><ArrowRight size={14} /></Link>
            </div>
          </div>
        )}

        {err && <p className="err" role="alert">{err}</p>}

        {step < 5 && (
          <div className="onb-actions">
            {step > 0 && step !== 2 && !(step === 1 && own) ? <button type="button" className="btn ghost" onClick={() => setStep(step === 3 ? 2 : step - 1)} disabled={busy}><ArrowLeft size={14} />Back</button> : <span />}
            <span className="spacer" />
            {step === 4 && off ? (
              // Without payments, a paid plan starts with a conversation; Free is always there.
              plan === "free"
                ? <button className="btn primary lg" disabled={busy}>Continue on Free <ArrowRight size={14} /></button>
                : <>
                    <button type="button" className="btn ghost" onClick={() => setStep(5)}>Continue on Free</button>
                    <a className="btn primary lg" href={contactHref(`Dumpling ${plan === "team" ? "Team" : "Business"}${info?.team.name ? ` for ${info.team.name}` : ""}`)}>Talk to us <ArrowRight size={14} /></a>
                  </>
            ) : (
              <>
                {step >= 2 && <button type="button" className="btn ghost" onClick={() => setStep(step === 4 ? 5 : step + 1)} disabled={busy}>{step === 4 ? "Decide later" : invited.length && step === 3 ? "Continue" : "Skip for now"}</button>}
                <button className="btn primary lg" disabled={!canNext || busy}>
                  {busy ? <Dots /> : step === 1 ? <>Create {p.product.trim() || "product"} <ArrowRight size={14} /></> : step === 3 ? <>Invite {list.length > 1 ? list.length : ""} {list.length === 1 ? "tester" : "testers"} <ArrowRight size={14} /></> : step === 4 ? (plan === "free" ? <>Continue on Free <ArrowRight size={14} /></> : <>Start 14-day trial <ArrowRight size={14} /></>) : <>Continue <ArrowRight size={14} /></>}
                </button>
              </>
            )}
          </div>
        )}
        {step === 5 && <div className="onb-actions"><span className="spacer" /><Link href="/review" className="btn primary lg">Open Dumpling <ArrowRight size={14} /></Link></div>}
      </form>}
    </div>
  );
}
