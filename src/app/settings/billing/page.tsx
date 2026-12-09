"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, CreditCard, FlaskConical, Receipt, TriangleAlert } from "lucide-react";
import { Dots, dateWords, daysUntil, gbp, lim, post, useStore } from "../../ui";
import { Seg, choosePlan, loadTeam, priceOf, type PlanInfo, type TeamInfo } from "../../chrome";
import { NoTeam, SettingsHead } from "../parts";
import { contactHref } from "@/lib/contact";

const ORDER: PlanInfo["id"][] = ["free", "team", "business", "enterprise"];
const nextMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString(); };

export default function BillingPage() {
  const { s, empty, refresh, toast } = useStore();
  const [t, setT] = useState<TeamInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [interval, setIv] = useState<"month" | "year">("year");
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const load = async () => {
    const x = await loadTeam();
    setT(x);
    setLoaded(true);
    if (x) { setEmail(x.team.billingEmail ?? ""); if (x.team.interval) setIv(x.team.interval); }
  };
  useEffect(() => {
    // Wait until the session is known, so a signed-out visit goes quietly to sign in.
    if (!s && !empty) return;
    load();
    // Back from Checkout.
    const q = new URLSearchParams(location.search).get("checkout");
    if (q === "done") toast("Your plan is updated.");
    if (q === "cancelled") toast("Checkout closed. Nothing changed.");
    if (q) history.replaceState(null, "", "/settings/billing");
  }, [s?.workspace, empty]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loaded && !t) return <NoTeam title="Plan and billing" />;
  if (!t) return <div className="page loading"><Dots /></div>;
  const { team, plan, usage, billing } = t;
  const can = t.admin && !team.demo && billing !== "off";
  // Without payments switched on, an admin changes plan by talking to us.
  const talk = t.admin && !team.demo && billing === "off";
  const rank = (id: string) => ORDER.indexOf(id as PlanInfo["id"]);

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try { await fn(); await load(); await refresh(); if (done) toast(done); } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  }
  const portal = () => run("portal", async () => { const { url } = await post<{ url: string }>("/api/billing/portal", {}); location.href = url; });
  const sandbox = (action: string, done: string) => run(action, () => post("/api/billing/sandbox", { action }), done);

  // What the current plan line says.
  // The plan's price plus any manager seats beyond those it includes.
  const seat = plan.extraManager ? (team.interval === "year" ? plan.extraManager.yearly : plan.extraManager.monthly) : 0;
  const base = priceOf(plan, team.interval ?? "month");
  const price = base == null ? null : base + seat * (usage.extraManagers ?? 0);
  const seatsNote = usage.extraManagers ? `, with ${usage.extraManagers} extra ${usage.extraManagers === 1 ? "manager" : "managers"}` : "";
  const statusChip =
    team.status === "trialing" ? <span className="pill sm info"><span className="dot" />Trial · {daysUntil(team.trialEnd)} days left</span>
    : team.status === "past_due" ? <span className="pill sm warn"><TriangleAlert size={11} />Payment failed</span>
    : team.cancelAtPeriodEnd ? <span className="pill sm warn"><span className="dot" />Ends {dateWords(team.currentPeriodEnd)}</span>
    : plan.id !== "free" ? <span className="pill sm good"><span className="dot" />Active</span> : null;
  const line =
    team.demo ? "The demo runs on the Team plan, so you can try everything."
    : plan.id === "free" ? "Free for up to 25 testers and 1 product. Notes are read with plain rules."
    : team.status === "trialing" ? `Free until ${dateWords(team.trialEnd)}, then ${gbp(price ?? 0)} a month${seatsNote}${team.interval === "year" ? `, billed yearly at ${gbp((price ?? 0) * 12)}` : ""}.`
    : team.cancelAtPeriodEnd ? `${plan.name} stays on until ${dateWords(team.currentPeriodEnd)}, then ${team.name} moves to Free and keeps everything.`
    : price != null ? `${gbp(price)} a month${seatsNote}${team.interval === "year" ? `, billed yearly at ${gbp(price * 12)}` : ""}${team.currentPeriodEnd ? ` · Renews ${dateWords(team.currentPeriodEnd)}` : ""}.`
    : "Billed yearly, by invoice.";

  return (
    <div className="page w-lg">
      <SettingsHead title="Plan and billing">{team.demo ? "Plans for teams running UAT on Dumpling." : `${team.name} is on ${plan.name}. Plans cover every product in the team. You pay for products, AI-read notes and manager seats; testers and developers are free.`}</SettingsHead>

      {team.status === "past_due" && can && (
        <div className="banner warn"><TriangleAlert size={15} /><span className="grow">The last payment didn’t go through. Update the card to keep {plan.name}; Stripe will try again over the next few days.</span>{billing === "stripe" ? <button className="btn sm" onClick={portal}>Update card</button> : <button className="btn sm" onClick={() => sandbox("pay", "Payment went through.")}>Pay now</button>}</div>
      )}

      <section className="bill-now panel">
        <div className="bill-plan">
          <div className="row gap-12 wrap"><span className="bill-name">{plan.name}</span>{statusChip}</div>
          <p className="small muted">{line}</p>
        </div>
        <div className="row wrap">
          {can && billing === "stripe" && team.status !== "none" && plan.id !== "free" && <button className="btn" disabled={!!busy} onClick={portal}>{busy === "portal" ? <Dots /> : <CreditCard size={14} />}Manage billing<ArrowUpRight size={13} /></button>}
          {can && billing === "sandbox" && plan.id !== "free" && (team.cancelAtPeriodEnd
            ? <button className="btn" disabled={!!busy} onClick={() => sandbox("resume", `${plan.name} will carry on.`)}>Keep {plan.name}</button>
            : <button className="btn ghost" disabled={!!busy} onClick={() => confirm(`Cancel ${plan.name}? It stays on until the end of this period, then ${team.name} moves to Free.`) && sandbox("cancel", `${plan.name} ends on ${dateWords(team.currentPeriodEnd)}.`)}>Cancel plan</button>)}
        </div>
      </section>

      <section className="meters">
        <Meter label="Testers" used={usage.testers} cap={plan.testers} hint={plan.testers == null ? "Unlimited on your plan, and developers are always free." : "People with the tester role, and invitations waiting, across every product."} />
        <Meter label="Managers" soft={!!plan.extraManager} used={usage.managers} cap={plan.managers} hint={plan.managers == null ? "Unlimited on your plan." : plan.extraManager ? (usage.extraManagers > 0 ? `${usage.extraManagers} beyond the ${plan.managers} included, at ${gbp(team.interval === "year" ? plan.extraManager.yearly : plan.extraManager.monthly)} a month each.` : `${plan.managers} included. Each one after that is ${gbp(plan.extraManager.monthly)} a month.`) : `Free includes ${plan.managers}. Upgrade for more.`} />
        <Meter label="Products" used={usage.workspaces} cap={plan.workspaces} hint="Each product has its own testers, scripts and notes." />
        <Meter label="AI-read notes this month" used={usage.aiNotes} cap={plan.aiNotes || null} zero={plan.aiNotes === 0} hint={plan.aiNotes === 0 ? "Free reads notes with plain rules. Paid plans let the model read them." : `Resets on ${dateWords(nextMonth())}. After that, notes are read with rules until the month turns.`} />
      </section>

      <div className="row between wrap bill-plans-head">
        <h2>Plans</h2>
        <div className="row gap-12"><span className="small muted">Yearly saves 2 months</span><Seg value={interval} onChange={setIv} /></div>
      </div>
      {talk && <p className="small muted bill-talk">Paid plans are opened by contacting us for now. <a className="link" href={contactHref(`Dumpling plans for ${team.name}`)}>Write to us</a> and we’ll set {team.name} up. Everything stays as it is on {plan.name} until then.</p>}
      <section className="plans">
        {t.plans.map((p) => {
          const here = p.id === plan.id && (p.id === "free" || team.interval === interval || p.id === "enterprise");
          const pr = priceOf(p, interval);
          const up = rank(p.id) > rank(plan.id);
          let action: React.ReactNode;
          if (team.demo) action = <Link href="/signup" className="btn block">Start your own team</Link>;
          else if (here) action = <button className="btn block" disabled><Check size={14} />Current plan</button>;
          else if (p.id === "enterprise") action = <a className="btn block" href={contactHref("Dumpling Enterprise")}>Talk to us</a>;
          else if (talk) action = <a className={`btn block${up ? " primary" : ""}`} href={contactHref(`Dumpling ${p.name} for ${team.name}`)}>Talk to us</a>;
          else if (!can) action = <button className="btn block" disabled title="Only the team’s admins can change the plan">{up ? "Upgrade" : "Switch"}</button>;
          else if (p.id === "free") action = billing === "stripe"
            ? <button className="btn ghost block" disabled={!!busy} onClick={portal}>Switch to Free</button>
            : <button className="btn ghost block" disabled={!!busy || team.cancelAtPeriodEnd} onClick={() => confirm(`Move to Free at the end of this period? You’ll keep your data; plans above Free stop working then.`) && sandbox("cancel", `${plan.name} ends on ${dateWords(team.currentPeriodEnd)}.`)}>{team.cancelAtPeriodEnd ? "Moving to Free" : "Switch to Free"}</button>;
          else action = (
            <button className={`btn block ${up ? "primary" : ""}`} disabled={!!busy} onClick={() => run(p.id, () => choosePlan(p.id, interval))}>
              {busy === p.id ? <Dots /> : team.status === "none" && up ? "Start 14-day trial" : p.id === plan.id ? `Switch to ${interval === "year" ? "yearly" : "monthly"}` : up ? `Upgrade to ${p.name}` : `Switch to ${p.name}`}
            </button>
          );
          return (
            <div key={p.id} className={`plan${here ? " here" : ""}${p.id === "team" ? " pick" : ""}`}>
              <div className="row between"><b className="plan-name">{p.name}</b>{p.id === "team" && !here && <span className="plan-tag">Most teams</span>}{here && <span className="plan-tag on">Yours</span>}</div>
              <div className="plan-price">{pr == null ? <>Custom</> : pr === 0 ? <>£0</> : <>{gbp(pr)}<small>/mo</small></>}</div>
              <p className="plan-sub">{p.id === "enterprise" ? "From £599 a month, billed yearly" : pr ? (interval === "year" ? `${gbp(pr * 12)} billed yearly` : "Billed monthly") : "Free forever"}</p>
              {action}
              <ul className="plan-list">{p.features.map((f) => <li key={f}><Check size={13} />{f}</li>)}</ul>
            </div>
          );
        })}
      </section>

      {!team.demo && (
        <div className="grid-2 bill-low">
          <section className="panel pad stack-16">
            <div><h3>Billing email</h3><p className="small muted">Receipts and payment problems go here.</p></div>
            <div className="row"><input className="input" type="email" value={email} disabled={!t.admin} onChange={(e) => setEmail(e.target.value)} placeholder="billing@company.com" /><button className="btn" disabled={!t.admin || !!busy || email === (team.billingEmail ?? "")} onClick={() => run("email", () => post("/api/team", { billingEmail: email }), "Billing email saved.")}>Save</button></div>
            {billing === "stripe" && t.admin && plan.id !== "free" && <p className="small muted">Company name, address and VAT number are in <button className="link" onClick={portal}>Stripe’s billing page</button>.</p>}
          </section>
          <section className="panel">
            <div className="lhead flat"><Receipt size={13} />Invoices<span className="n">{t.invoices.length}</span></div>
            {!t.invoices.length ? <p className="small muted pad">No invoices yet.{plan.id === "free" ? " Free never sends one." : ""}</p> : (
              <div className="inv">
                {t.invoices.map((i) => (
                  <div key={i.id} className="inv-row">
                    <span>{new Date(i.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                    <span className="muted mono">{i.number ?? ""}</span>
                    <span className="num">{gbp(i.amount)}</span>
                    <span className={`pill sm ${i.status === "paid" ? "good" : "warn"}`}><span className="dot" />{i.status}</span>
                    {i.url ? <a className="icon-btn" href={i.url} target="_blank" rel="noreferrer" aria-label="Open invoice"><ArrowUpRight size={14} /></a> : <span />}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {!team.demo && t.admin && billing === "sandbox" && (
        <section className="sandbox">
          <div className="row gap-12"><FlaskConical size={15} /><b>Billing sandbox</b></div>
          <p className="small">Nothing is charged here: plans change straight away. Use these to see what customers see when a payment fails or a period ends.</p>
          <div className="row wrap">
            <button className="btn sm" disabled={!!busy || plan.id === "free"} onClick={() => sandbox("fail", "Simulated a failed payment.")}>Fail a payment</button>
            <button className="btn sm" disabled={!!busy || plan.id === "free"} onClick={() => sandbox("pay", "Payment went through.")}>Take a payment</button>
            <button className="btn sm" disabled={!!busy || plan.id === "free"} onClick={() => sandbox("downgrade", `${team.name} is on Free now.`)}>End the period now</button>
          </div>
        </section>
      )}
      {!t.admin && !team.demo && <p className="small muted">Only {t.admins.map((a) => a.name).join(", ") || "the team’s admins"} can change the plan.</p>}
    </div>
  );
}

/** `soft`: going past the cap is allowed (it's billed), so the bar fills without turning orange. */
function Meter({ label, used, cap, hint, zero, soft }: { label: string; used: number; cap: number | null; hint: string; zero?: boolean; soft?: boolean }) {
  const pct = cap ? Math.min(1, used / cap) : 0;
  return (
    <div className="meter-card" title={hint}>
      <span className="label">{label}</span>
      <div className="meter-num">{zero ? <span className="muted">Rules only</span> : <>{used.toLocaleString("en-GB")}<small> / {lim(cap)}</small></>}</div>
      {!zero && cap != null && <span className="progress"><i style={{ width: `${pct * 100}%`, background: pct >= 1 && !soft ? "var(--orange)" : undefined }} /></span>}
      <p className="small muted">{hint}</p>
    </div>
  );
}
