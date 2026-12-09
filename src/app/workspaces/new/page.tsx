"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Dots, post, useStore } from "../../ui";
import { loadTeam, type TeamInfo } from "../../chrome";
import { contactHref } from "@/lib/contact";

export default function NewProductPage() {
  const { s, empty, refresh, toast } = useStore();
  const router = useRouter();
  const [f, setF] = useState({ product: "", productAbout: "", ticketPrefix: "", productUrl: "", name: "", manager: "" });
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState<TeamInfo | null>(null);
  // Wait until the session is known, so a signed-out visit goes quietly to sign in.
  const known = !!s || empty;
  useEffect(() => { if (known) loadTeam().then(setTeam); }, [known]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const prefix = (f.ticketPrefix || f.product).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) || "T";

  // Whether the team's plan has room for another product, known before the form is filled in.
  const max = team?.plan.workspaces ?? null;
  const full = !!team && !team.team.demo && max != null && team.usage.workspaces >= max;
  const off = full && team!.billing === "off";
  const leave = () => (history.length > 1 ? router.back() : router.push("/review"));

  async function create() {
    setBusy(true);
    try {
      await post("/api/workspaces", f);
      await refresh();
      toast(`${f.product} is ready. Add your testers next.`);
      router.push("/settings/people");
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="page w-sm">
      <div className="head">
        <div>
          <h1>New product</h1>
          <p>Dumpling reads every note with the product in mind. Its testers, scripts and app connections live inside it.</p>
        </div>
      </div>
      {off ? (
        // Payments are off, so a bigger plan starts with a conversation, before anything is typed.
        <div className="panel pad stack-16">
          <div>
            <h3>{team!.plan.name} includes {max} {max === 1 ? "product" : "products"}</h3>
            <p className="small muted">{team!.team.name} is using {max === 1 ? "it" : "them all"}. Paid plans are opened by contacting us for now{team!.admin ? ", and we’ll set you up" : `, and only an admin of ${team!.team.name} can change the plan`}.</p>
          </div>
          <div className="row end wrap">
            <button className="btn ghost" onClick={leave}>Stay on {team!.plan.name}</button>
            {team!.admin && <a className="btn primary" href={contactHref(`Another product for ${team!.team.name}`)}>Talk to us <ArrowRight size={14} /></a>}
          </div>
        </div>
      ) : (
        <div className="panel pad stack-16">
          {full && <p className="small muted">{team!.plan.name} includes {max} {max === 1 ? "product" : "products"}, and {team!.team.name} is using {max === 1 ? "it" : "them all"}. Creating this one asks to upgrade first. <Link className="link" href="/settings/billing">See plans</Link></p>}
          <div className="grid-2">
            <label className="field"><span className="label">Product name</span><input className="input" autoFocus value={f.product} onChange={set("product")} placeholder="Ledgerly" /></label>
            <label className="field"><span className="label">Ticket prefix</span><input className="input" value={f.ticketPrefix} onChange={set("ticketPrefix")} placeholder={prefix} /></label>
          </div>
          <label className="field"><span className="label">What it is, in a few words</span><input className="input" value={f.productAbout} onChange={set("productAbout")} placeholder="a bookkeeping app for small shops" /></label>
          <label className="field"><span className="label">Where testers open it</span><input className="input" value={f.productUrl} onChange={set("productUrl")} placeholder="https://staging.example.com" /></label>
          <div className="grid-2">
            <label className="field"><span className="label">First test cycle</span><input className="input" value={f.name} onChange={set("name")} placeholder={`${f.product || "Product"} · UAT cycle 1`} /></label>
            <label className="field"><span className="label">Your name (UAT manager)</span><input className="input" value={f.manager} onChange={set("manager")} placeholder="Shay" /></label>
          </div>
          <div className="well small" style={{ color: "var(--text-2)" }}>
            Next: add your testers, write a test script, and connect your app. Tickets will be numbered <b style={{ color: "var(--text)", fontWeight: 500 }}>{prefix}-1</b>, <b style={{ color: "var(--text)", fontWeight: 500 }}>{prefix}-2</b>…
          </div>
          <div className="row end">
            <button className="btn ghost" onClick={leave}>Cancel</button>
            <button className="btn primary" disabled={busy || !f.product.trim()} onClick={create}>{busy ? <Dots /> : null}Create product <ArrowRight size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
