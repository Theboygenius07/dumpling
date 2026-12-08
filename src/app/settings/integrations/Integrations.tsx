"use client";
// Settings › Integrations: where approved tickets go, how word of them comes
// back, and which moments reach the team's Slack.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, ExternalLink, RefreshCw } from "lucide-react";
import { Dots, ago, post, useStore } from "../../ui";
import "../../sync.css";

type Tracker = "github" | "jira" | "linear" | "azure";
type MomentKind = "ticket" | "fixed" | "verified" | "reopened" | "signoff";
type Pub = {
  github: { repo: string } | null;
  jira: { baseUrl: string; email: string; projectKey: string } | null;
  linear: { teamKey: string; labels: string; signed: boolean } | null;
  azure: { org: string; project: string; workItemType: string } | null;
  slack: { moments: Record<MomentKind, boolean> } | null;
  allowed: boolean;
  syncedAt: string | null;
  hooks: { secret: string; urls: Record<Tracker, string>; last: Partial<Record<Tracker, string>> };
};
type Field = { k: string; label: string; placeholder: string; secret?: boolean; optional?: boolean; help?: React.ReactNode };

const ext = (href: string, text: string) => <a className="link" href={href} target="_blank" rel="noreferrer">{text} <ExternalLink size={11} /></a>;

const FIELDS: Record<Tracker, Field[]> = {
  github: [
    { k: "repo", label: "Repository", placeholder: "owner/repository" },
    { k: "token", label: "Token", placeholder: "github_pat_…", secret: true, help: <>A fine-grained token with <b>Issues: read and write</b> on that repository. {ext("https://github.com/settings/personal-access-tokens/new", "Make one")}</> },
  ],
  jira: [
    { k: "baseUrl", label: "Jira site", placeholder: "https://your-team.atlassian.net" },
    { k: "projectKey", label: "Project key", placeholder: "CH" },
    { k: "email", label: "Your Atlassian email", placeholder: "you@company.com" },
    { k: "token", label: "API token", placeholder: "ATATT…", secret: true, help: <>From your Atlassian account’s security settings. {ext("https://id.atlassian.com/manage-profile/security/api-tokens", "Make one")}</> },
  ],
  linear: [
    { k: "teamKey", label: "Team key", placeholder: "ENG" },
    { k: "labels", label: "Labels (optional)", placeholder: "Bug, UAT", optional: true },
    { k: "token", label: "API key", placeholder: "lin_api_…", secret: true, help: <>A personal API key, from Linear’s Settings › Account › Security and access. {ext("https://linear.app/settings/account/security", "Open Linear")}</> },
  ],
  azure: [
    { k: "org", label: "Organisation", placeholder: "your-org, from dev.azure.com/your-org" },
    { k: "project", label: "Project", placeholder: "Checkout" },
    { k: "workItemType", label: "Work item type (optional)", placeholder: "Bug", optional: true },
    { k: "token", label: "Personal access token", placeholder: "Paste the token", secret: true, help: <>Scope it to <b>Work Items: read and write</b>. {ext("https://learn.microsoft.com/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate", "How to make one")}</> },
  ],
};

const TITLE: Record<Tracker, string> = { github: "GitHub", jira: "Jira", linear: "Linear", azure: "Azure DevOps" };
const BLURB: Record<Tracker, string> = {
  github: "Each approved ticket becomes an issue, labelled uat and its severity. Closing it starts the retest.",
  jira: "Each approved ticket becomes a Bug in your project, with the steps and every tester’s words.",
  linear: "Each approved ticket becomes an issue in your team, with its priority set from the severity.",
  azure: "Each approved ticket becomes a Bug work item, with the repro steps and every tester’s words.",
};

function where(t: Tracker, p: Pub): string | null {
  if (t === "github" && p.github) return `Issues go to ${p.github.repo}`;
  if (t === "jira" && p.jira) return `Bugs go to ${p.jira.projectKey} on ${p.jira.baseUrl.replace(/^https?:\/\//, "")}`;
  if (t === "linear" && p.linear) return `Issues go to the ${p.linear.teamKey} team${p.linear.labels ? `, labelled ${p.linear.labels}` : ""}`;
  if (t === "azure" && p.azure) return `${p.azure.workItemType} work items go to ${p.azure.project} in ${p.azure.org}`;
  return null;
}

export function Integrations() {
  const { toast } = useStore();
  const [pub, setPub] = useState<Pub | null>(null);
  const load = async () => setPub(await fetch("/api/integrations").then((r) => (r.ok ? r.json() : null)).catch(() => null));
  useEffect(() => { load(); }, []);
  if (!pub) return <div className="panel loading"><Dots /></div>;
  const any = (["github", "jira", "linear", "azure"] as const).some((t) => pub[t]);
  return (
    <div className="intg">
      {!pub.allowed && (
        <div className="well small">Trackers and Slack come with the Team plan. You can still copy any ticket as Markdown. <Link className="link" href="/settings/billing">See plans</Link></div>
      )}
      {(["github", "jira", "linear", "azure"] as const).map((t) => <TrackerCard key={t} target={t} pub={pub} onDone={load} />)}
      <SlackCard pub={pub} onDone={load} />
      <div className="intg-foot">
        <p className="small muted" style={{ maxWidth: 560 }}>Tokens are encrypted before they’re stored and never sent back to a browser. Managers and developers can send an approved ticket; sending it twice never makes a second issue.{pub.syncedAt ? ` Last synced ${ago(pub.syncedAt)}.` : ""}</p>
        {any && (
          <button className="btn sm" onClick={async () => {
            if (!confirm("Make a new webhook address and secret? Every tracker’s webhook stops working until you paste the new ones in.")) return;
            try { const r = await post<{ message: string }>("/api/integrations", { action: "rotate" }); toast(r.message); await load(); } catch (e) { toast((e as Error).message); }
          }}><RefreshCw size={13} />New webhook secret</button>
        )}
      </div>
    </div>
  );
}

function TrackerCard({ target, pub, onDone }: { target: Tracker; pub: Pub; onDone: () => Promise<void> }) {
  const { toast } = useStore();
  const fields = FIELDS[target];
  const title = TITLE[target];
  const connected = where(target, pub);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"test" | "save" | "remove" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const filled = fields.every((x) => x.optional || (f[x.k] ?? "").trim());

  async function act(action: "test" | "save" | "remove") {
    setBusy(action); setMsg(null);
    try {
      const r = await post<{ message?: string }>("/api/integrations", { action, target, ...f });
      if (action === "test") setMsg({ ok: true, text: r.message ?? "It works." });
      else {
        toast(action === "save" ? (r.message ?? `${title} connected.`) : `${title} disconnected.`);
        setOpen(false); setF({});
        await onDone();
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally { setBusy(null); }
  }

  return (
    <div className="panel intg-card">
      <div className="src-row connector">
        <div style={{ minWidth: 0 }}>
          <div className="src-name"><b style={{ fontWeight: 500 }}>{title}</b>{connected ? <span className="pill sm good"><Check size={11} />Connected</span> : <span className="pill sm">Not connected</span>}</div>
          <div className="small muted" style={{ marginTop: 4 }}>{connected ?? BLURB[target]}</div>
        </div>
        <div className="row wrap">
          {connected && <button className="btn sm" disabled={!!busy} onClick={() => confirm(`Disconnect ${title}? Tickets already sent stay where they are, but stop syncing.`) && act("remove")}>{busy === "remove" ? <Dots /> : "Disconnect"}</button>}
          <button className={`btn sm ${connected ? "" : "primary"}`} aria-expanded={open} onClick={() => { setOpen(!open); setMsg(null); }}>{open ? "Cancel" : connected ? "Change" : `Connect ${title}`}</button>
        </div>
      </div>
      {open && (
        <div className="connector-form stack-16">
          <div className="grid-2">
            {fields.map((x) => (
              <label key={x.k} className="field" style={x.help ? { gridColumn: "1 / -1" } : undefined}>
                <span className="label">{x.label}</span>
                <input className="input" type={x.secret ? "password" : "text"} autoComplete="off" spellCheck={false} value={f[x.k] ?? ""} placeholder={x.placeholder} onChange={(e) => setF({ ...f, [x.k]: e.target.value })} />
                {x.help && <span className="small muted help">{x.help}</span>}
              </label>
            ))}
          </div>
          {msg && <div className="well small" role="status" style={{ color: msg.ok ? "var(--good)" : "var(--bug)" }}>{msg.text}</div>}
          <div className="row end">
            <button className="btn" disabled={!filled || !!busy} onClick={() => act("test")}>{busy === "test" ? <Dots /> : "Test connection"}</button>
            <button className="btn primary" disabled={!filled || !!busy} onClick={() => act("save")}>{busy === "save" ? <Dots /> : <Check size={14} />}Save</button>
          </div>
        </div>
      )}
      {connected && !open && <SyncSetup target={target} pub={pub} onDone={onDone} />}
    </div>
  );
}

/** How to tell Dumpling when an issue moves: one webhook in the tracker, pointed here. */
function SyncSetup({ target, pub, onDone }: { target: Tracker; pub: Pub; onDone: () => Promise<void> }) {
  const url = pub.hooks.urls[target];
  const last = pub.hooks.last[target];
  const steps: Record<Tracker, React.ReactNode[]> = {
    github: [
      <>In the repository, open <b>Settings › Webhooks › Add webhook</b>.</>,
      <>Paste the address below as the <b>Payload URL</b>, and choose <b>application/json</b>.</>,
      <>Paste the secret below as the <b>Secret</b>.</>,
      <>Under events, pick <b>Let me select individual events</b>, then <b>Issues</b> only.</>,
    ],
    jira: [
      <>As a Jira admin, open <b>Settings › System › WebHooks › Create a WebHook</b>.</>,
      <>Paste the address below as the <b>URL</b>, and the secret below as the <b>Secret</b>.</>,
      <>Tick <b>Issue: updated</b>. To keep it to this project, add the JQL <b>project = {pub.jira?.projectKey}</b>.</>,
    ],
    linear: [
      <>In Linear, open <b>Settings › API › Webhooks › New webhook</b>.</>,
      <>Paste the address below as the <b>URL</b>, pick the <b>{pub.linear?.teamKey}</b> team and tick <b>Issues</b>.</>,
      <>Linear shows a <b>signing secret</b>. Paste it below, so Dumpling can check every update is really from Linear.</>,
    ],
    azure: [
      <>In the project, open <b>Project settings › Service hooks › Create subscription › Web Hooks</b>.</>,
      <>Trigger on <b>Work item updated</b>. To keep it to Dumpling’s, filter by the tag <b>uat</b>.</>,
      <>Paste the address below as the <b>URL</b>. Under basic authentication, use the username <b>dumpling</b> and the secret below as the password.</>,
    ],
  };
  return (
    <div className="intg-sync">
      <div className="intg-sync-head">
        <b>Two-way sync</b>
        <span className="small muted">{last ? `Last event received ${ago(last)}` : "No events received yet"}</span>
      </div>
      <p className="small muted">When an issue closes or reopens in {TITLE[target]}, the ticket here follows, and the testers who saw it are asked to check the fix. Without the webhook, Dumpling checks whenever the tickets page opens.</p>
      <ol className="intg-steps">{steps[target].map((x, i) => <li key={i}>{x}</li>)}</ol>
      <CopyField label="Webhook address" value={url} />
      {target === "linear" ? <LinearSecret signed={!!pub.linear?.signed} onDone={onDone} /> : <CopyField label="Secret" value={pub.hooks.secret} hidden />}
    </div>
  );
}

function CopyField({ label, value, hidden }: { label: string; value: string; hidden?: boolean }) {
  const { toast } = useStore();
  const [show, setShow] = useState(!hidden);
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="copy-field">
        <code aria-label={label}>{show ? value : "•".repeat(32)}</code>
        <span className="row" style={{ gap: 6 }}>
          {hidden && <button className="btn sm" onClick={() => setShow(!show)} aria-label={show ? `Hide the ${label.toLowerCase()}` : `Show the ${label.toLowerCase()}`}>{show ? <EyeOff size={13} /> : <Eye size={13} />}</button>}
          <button className="btn sm" onClick={async () => { await navigator.clipboard.writeText(value); toast(`${label} copied.`); }}><Copy size={13} />Copy</button>
        </span>
      </div>
    </div>
  );
}

function LinearSecret({ signed, onDone }: { signed: boolean; onDone: () => Promise<void> }) {
  const { toast } = useStore();
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <label className="field">
      <span className="label">Linear’s signing secret {signed && <span className="pill sm good" style={{ marginLeft: 6 }}><Check size={11} />Saved</span>}</span>
      <div className="copy-field">
        <input className="input" type="password" autoComplete="off" spellCheck={false} placeholder={signed ? "Paste a new one to replace it" : "lin_wh_…"} value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn sm" disabled={!v.trim() || busy} onClick={async () => {
          setBusy(true);
          try { const r = await post<{ message: string }>("/api/integrations", { action: "signing", target: "linear", signingSecret: v.trim() }); toast(r.message); setV(""); await onDone(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? <Dots /> : "Save"}</button>
      </div>
    </label>
  );
}

const MOMENT_WORDS: Record<MomentKind, string> = {
  ticket: "A ticket is approved",
  fixed: "A ticket is fixed, and testers are asked to check it",
  verified: "Testers confirm a fix",
  reopened: "A fix is still broken for someone",
  signoff: "Someone signs off a release, or says no",
};

function SlackCard({ pub, onDone }: { pub: Pub; onDone: () => Promise<void> }) {
  const { toast } = useStore();
  const connected = !!pub.slack;
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [moments, setMoments] = useState<Record<MomentKind, boolean> | null>(pub.slack?.moments ?? null);
  useEffect(() => setMoments(pub.slack?.moments ?? null), [pub.slack]);

  async function act(action: "test" | "save" | "remove", body: Record<string, unknown> = {}) {
    setBusy(action); setMsg(null);
    try {
      const r = await post<{ message?: string }>("/api/integrations", { action, target: "slack", ...body });
      if (action === "test") setMsg({ ok: true, text: r.message ?? "Sent." });
      else {
        toast(action === "save" ? "Slack connected. Look for the message in the channel." : "Slack disconnected.");
        setOpen(false); setUrl("");
        await onDone();
      }
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  }

  async function toggle(k: MomentKind, on: boolean) {
    const next = { ...moments!, [k]: on };
    setMoments(next);
    try { await post("/api/integrations", { action: "moments", target: "slack", moments: { [k]: on } }); } catch (e) { setMoments(moments); toast((e as Error).message); }
  }

  return (
    <div className="panel intg-card">
      <div className="src-row connector">
        <div style={{ minWidth: 0 }}>
          <div className="src-name"><b style={{ fontWeight: 500 }}>Slack</b>{connected ? <span className="pill sm good"><Check size={11} />Connected</span> : <span className="pill sm">Not connected</span>}</div>
          <div className="small muted" style={{ marginTop: 4 }}>{connected ? "Posting to your channel when the moments below happen." : "Tell a channel when a ticket is made, a fix is ready to check, a fix holds or doesn’t, and when a release is signed off."}</div>
        </div>
        <div className="row wrap">
          {connected && <button className="btn sm" disabled={!!busy} onClick={() => act("test")}>{busy === "test" ? <Dots /> : "Send a test message"}</button>}
          {connected && <button className="btn sm" disabled={!!busy} onClick={() => confirm("Disconnect Slack? Nothing more is posted.") && act("remove")}>{busy === "remove" ? <Dots /> : "Disconnect"}</button>}
          <button className={`btn sm ${connected ? "" : "primary"}`} aria-expanded={open} onClick={() => { setOpen(!open); setMsg(null); }}>{open ? "Cancel" : connected ? "Change" : "Connect Slack"}</button>
        </div>
      </div>
      {open && (
        <div className="connector-form stack-16">
          <label className="field">
            <span className="label">Incoming webhook address</span>
            <input className="input" type="password" autoComplete="off" spellCheck={false} placeholder="https://hooks.slack.com/services/…" value={url} onChange={(e) => setUrl(e.target.value)} />
            <span className="small muted help">In Slack, add the Incoming Webhooks app to the channel you want, then copy its address. {ext("https://api.slack.com/messaging/webhooks", "How")}</span>
          </label>
          <div className="row end">
            <button className="btn" disabled={!url.trim() || !!busy} onClick={() => act("test", { url: url.trim() })}>{busy === "test" ? <Dots /> : "Send a test message"}</button>
            <button className="btn primary" disabled={!url.trim() || !!busy} onClick={() => act("save", { url: url.trim() })}>{busy === "save" ? <Dots /> : <Check size={14} />}Save</button>
          </div>
        </div>
      )}
      {msg && <div className="intg-sync"><div className="well small" role="status" style={{ color: msg.ok ? "var(--good)" : "var(--bug)" }}>{msg.text}</div></div>}
      {connected && moments && !open && (
        <div className="intg-sync">
          <b className="small" style={{ fontWeight: 500 }}>Post when</b>
          <div className="moments">
            {(Object.keys(MOMENT_WORDS) as MomentKind[]).map((k) => (
              <label key={k} className="moment"><input type="checkbox" checked={moments[k] !== false} onChange={(e) => toggle(k, e.target.checked)} />{MOMENT_WORDS[k]}</label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
