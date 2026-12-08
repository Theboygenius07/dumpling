"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Code2, Copy, Download, ExternalLink, Eye, FileSpreadsheet, FileText, LifeBuoy, ClipboardList, Mail, MessageSquare, MessagesSquare,
  Pause, Pencil, Play, Plug, RefreshCw, Slack, Trash2, Webhook,
} from "lucide-react";
import type { Source, SourceKind } from "@/lib/types";
import { DEFAULT_NAME } from "@/lib/inbound/shared";
import "../inbound.css";
import { Avatar, Dots, NOTE_ICON, NOTE_STATUS, Status, ago, post, testerOf, useStore } from "../ui";
import { Code } from "./parts";
import { Setup, type Detail } from "./setup";

// Everywhere feedback already lives, brought into the same place as testers'
// notes: the app itself, support tools, forms and automations, old exports.
// Every connection has its own key and its own setup; every note is read,
// grouped and decided on the same way.

const ICON: Record<SourceKind, React.ReactNode> = {
  widget: <MessageSquare size={16} />,
  api: <Code2 size={16} />,
  chalk: <FileText size={16} />,
  intercom: <MessagesSquare size={16} />,
  zendesk: <LifeBuoy size={16} />,
  slack: <Slack size={16} />,
  email: <Mail size={16} />,
  typeform: <ClipboardList size={16} />,
  webhook: <Webhook size={16} />,
  csv: <FileSpreadsheet size={16} />,
};

const BLURB: Record<SourceKind, string> = {
  widget: "A button inside your app. Notes arrive with the page and any recent errors.",
  api: "Send notes from your own server.",
  chalk: "chalk’s own Report a problem log.",
  intercom: "Conversations your team tags, or every new one.",
  zendesk: "Tickets a trigger picks out.",
  slack: "Messages in one channel, or any marked with a reaction.",
  email: "Forward or BCC feedback to an address.",
  typeform: "Every response to a form.",
  webhook: "Zapier, Make, n8n, or anything that can POST JSON.",
  csv: "A spreadsheet of feedback you already have.",
};

const LABEL: Record<SourceKind, string> = {
  widget: "Feedback button",
  api: "Intake API",
  chalk: "chalk log",
  intercom: "Intercom",
  zendesk: "Zendesk",
  slack: "Slack",
  email: "Email",
  typeform: "Typeform",
  webhook: "Webhook",
  csv: "CSV import",
};

const CATALOGUE: { group: string; kinds: SourceKind[] }[] = [
  { group: "From your app", kinds: ["widget", "api"] },
  { group: "From your tools", kinds: ["intercom", "zendesk", "slack", "email"] },
  { group: "From forms and automations", kinds: ["typeform", "webhook"] },
  { group: "Import", kinds: ["csv"] },
];

const keyed = (k: SourceKind) => k === "widget" || k === "api";

export default function ConnectPage() {
  const { s, refresh, toast } = useStore();
  const [origin, setOrigin] = useState(process.env.NEXT_PUBLIC_DUMPLING_URL ?? "");
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const setupRef = useRef<HTMLElement>(null);
  // The address apps should call: the public one when set (the deployed site), else this page's own.
  useEffect(() => setOrigin(process.env.NEXT_PUBLIC_DUMPLING_URL || location.origin), []);

  const sources = s?.sources ?? [];
  const pickable = sources.filter((x) => x.kind !== "chalk");
  const current = pickable.find((x) => x.id === sel) ?? pickable[0] ?? null;
  const widgetKey = current?.kind === "widget" ? current.key : null;

  // The live preview runs the real widget, pointed at this Dumpling, inside the frame below.
  useEffect(() => {
    if (!widgetKey || document.querySelector("script[data-dumpling-preview]")) return;
    const el = document.createElement("script");
    el.src = "/widget.js";
    el.async = true;
    el.dataset.key = widgetKey;
    el.dataset.app = s?.cycle.product ?? "the app";
    el.dataset.target = "#dumpling-preview";
    el.dataset.dumplingPreview = "";
    document.body.appendChild(el);
    return () => {
      el.remove();
      document.querySelectorAll("[data-dumpling-widget]").forEach((n) => n.remove());
    };
    // Keyed on the key string: the store refreshes every few seconds and must not rebuild the widget.
  }, [widgetKey]);

  const currentId = current?.id ?? null;
  const currentKind = current?.kind;
  const loadDetail = useCallback(async () => {
    if (!currentId || !currentKind || keyed(currentKind)) return setDetail(null);
    const r = await fetch(`/api/sources?id=${encodeURIComponent(currentId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setDetail(r);
  }, [currentId, currentKind]);
  useEffect(() => { setDetail(null); void loadDetail(); }, [loadDetail]);

  if (!s) return <div className="page loading"><Dots /></div>;
  const product = s.cycle.product;
  const paid = s.demo || (s.team ? s.team.plan !== "free" : false);
  const recent = s.feedback.filter((f) => f.source !== "tester").sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  const reload = async () => { await refresh(); await loadDetail(); };

  async function act(body: object, done: string | null) {
    setBusy(true);
    try {
      const r = await post<{ out: Source }>("/api/sources", body);
      await refresh();
      if (done) toast(done);
      return r.out;
    } catch (e) {
      toast((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add(kind: SourceKind) {
    const out = await act({ action: "create", kind }, `${DEFAULT_NAME[kind]} added. Set it up below.`);
    if (out) {
      setSel(out.id);
      requestAnimationFrame(() => setupRef.current?.scrollIntoView({ block: "start" }));
    }
  }

  async function importChalk() {
    setBusy(true);
    try {
      const r = await fetch("/api/import-chalk", { method: "POST" }).then((r) => r.json());
      await refresh();
      toast(r.imported ? `Imported ${r.imported} report${r.imported > 1 ? "s" : ""} from chalk.` : r.message ?? "Nothing new from chalk.");
    } finally { setBusy(false); }
  }

  const mask = (k: string) => `${k.slice(0, 8)}${"•".repeat(10)}${k.slice(-4)}`;
  const nameOf = (id?: string) => sources.find((x) => x.id === id)?.name;

  return (
    <div className="page w-lg">
      <div className="head">
        <div>
          <h1>Connect your app</h1>
          <p>Bring feedback from your product, your support tools and your forms into the same place as your testers’ notes. It’s read, grouped and drafted the same way, and a person still decides every one.</p>
        </div>
      </div>

      <div className="panel in-list">
        <div className="lhead"><Plug size={13} />Connections<span className="n">{sources.length}</span><span className="aside">Each one has its own key</span></div>
        {!sources.length && <p className="small muted" style={{ padding: "12px 16px" }}>Nothing connected yet. Add a source below.</p>}
        {sources.map((src) => (
          <div
            key={src.id}
            className={`src-row conn${src.kind !== "chalk" ? " pick" : ""}${src.id === current?.id ? " on" : ""}${src.paused ? " paused" : ""}`}
            onClick={() => src.kind !== "chalk" && setSel(src.id)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && src.kind !== "chalk" && (e.preventDefault(), setSel(src.id))}
            tabIndex={src.kind !== "chalk" ? 0 : undefined}
            aria-current={src.id === current?.id ? "true" : undefined}
          >
            <span className="in-mark" aria-hidden>{ICON[src.kind]}</span>
            <div style={{ minWidth: 0 }}>
              <div className="src-name"><span>{src.name}</span>{src.paused && <span className="pill sm">Paused</span>}</div>
              <div className="small muted clip" style={{ marginTop: 2 }}>
                {LABEL[src.kind]}
                {keyed(src.kind) && <> · <span className="mono">{shown === src.id ? src.key : mask(src.key)}</span></>}
                {" · "}{src.count} {src.count === 1 ? "note" : "notes"}{src.lastAt ? ` · last ${ago(src.lastAt)}` : ""}
              </div>
            </div>
            {src.kind === "chalk" ? (
              <button className="btn sm" disabled={busy} onClick={importChalk}>{busy ? <Dots /> : <Download size={13} />}Import now</button>
            ) : (
              <span className="src-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                {keyed(src.kind) && <button className="icon-btn" title={shown === src.id ? "Hide key" : "Show key"} onClick={() => setShown(shown === src.id ? null : src.id)} aria-label={shown === src.id ? "Hide key" : "Show key"}><Eye size={14} /></button>}
                {keyed(src.kind) && <button className="icon-btn" title="Copy key" onClick={async () => { await navigator.clipboard.writeText(src.key); toast("Key copied."); }} aria-label="Copy key"><Copy size={14} /></button>}
                <button className="icon-btn" title={src.paused ? "Resume" : "Pause. Anything sent is turned away until you resume"} disabled={busy} onClick={() => act({ action: "pause", id: src.id, paused: !src.paused }, src.paused ? `${src.name} is on again.` : `${src.name} paused.`)} aria-label={src.paused ? "Resume" : "Pause"}>{src.paused ? <Play size={14} /> : <Pause size={14} />}</button>
                <button className="icon-btn" title="Rotate key. The old one stops working at once" disabled={busy} onClick={() => confirm(`Rotate the key for ${src.name}? Anything still using the old ${src.kind === "email" ? "address or URL" : keyed(src.kind) ? "key" : "URL"} stops working.`) && act({ action: "rotate", id: src.id }, keyed(src.kind) ? "New key issued. Update your app." : "New URL issued. Update the other tool.")} aria-label="Rotate key"><RefreshCw size={14} /></button>
                <button className="icon-btn" title="Remove connection" disabled={busy} onClick={() => confirm(`Remove ${src.name}? Its key stops working; notes it already sent stay.`) && act({ action: "remove", id: src.id }, `${src.name} removed.`)} aria-label="Remove connection"><Trash2 size={14} /></button>
              </span>
            )}
          </div>
        ))}
      </div>

      {current && (
        <section ref={setupRef} className="panel in-setup" aria-labelledby="in-setup-title">
          <div className="in-setup-head">
            <span className="in-mark" aria-hidden>{ICON[current.kind]}</span>
            <div style={{ minWidth: 0 }}>
              <h2 id="in-setup-title" className="clip">{current.name}</h2>
              <p className="small muted">{LABEL[current.kind]} · {BLURB[current.kind]}</p>
            </div>
            <button className="btn ghost sm" disabled={busy} onClick={() => { const n = prompt("Name this connection", current.name); if (n && n.trim() && n.trim() !== current.name) void act({ action: "rename", id: current.id, name: n }, "Renamed."); }}><Pencil size={13} />Rename</button>
          </div>
          <div className="in-setup-body">
            {current.kind === "widget" ? <WidgetSetup src={current} origin={origin} product={product} /> : (
              <Setup key={current.id} src={current} origin={origin} product={product} detail={detail} reload={reload} say={toast} />
            )}
          </div>
        </section>
      )}

      <section className="in-cat" aria-labelledby="in-cat-title">
        <h2 id="in-cat-title">Add a source</h2>
        <div className="in-cat-grid">
          {CATALOGUE.map((g) => (
            <div key={g.group} className="in-cat-group">
              <div className="in-cat-h">{g.group}</div>
              {g.kinds.map((k) => (
                <button key={k} className="in-opt" disabled={busy} onClick={() => add(k)}>
                  <span className="in-mark" aria-hidden>{ICON[k]}</span>
                  <span className="in-opt-text">
                    <span className="in-opt-name">{LABEL[k]}{!paid && k !== "widget" && <span className="in-plan">Team</span>}</span>
                    <span className="small muted">{BLURB[k]}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="panel">
        <div className="lhead"><Plug size={13} />Recent from your apps and tools<span className="n">{recent.length}</span></div>
        {!recent.length && <p className="small muted" style={{ padding: "12px 16px" }}>Nothing yet. Send one from the feedback button’s preview, or connect a tool above.</p>}
        {recent.map((f) => (
          <div key={f.id} className="src-row recent in-recent">
            <Avatar t={testerOf(s, f.testerId)} />
            <Link href="/review" style={{ minWidth: 0 }}>
              <div className="clip" style={{ fontWeight: 500 }}>{f.text}</div>
              <div className="small muted clip">
                {nameOf(f.origin?.sourceId) ?? (f.origin?.provider ? LABEL[f.origin.provider as SourceKind] ?? f.origin.provider : product)}
                {f.origin?.page ? ` · ${f.origin.page.replace(/^https?:\/\/[^/]+/, "") || "/"}` : ""} · {ago(f.at)}
              </div>
            </Link>
            <span className="row small" style={{ gap: 6, color: "var(--text-2)" }}>
              <Status kind={NOTE_ICON[f.status]} />{NOTE_STATUS[f.status].label}
              {f.origin?.url && <a className="icon-btn" href={f.origin.url} target="_blank" rel="noreferrer" title="Open where it came from" aria-label="Open where it came from"><ExternalLink size={13} /></a>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function WidgetSetup({ src, origin, product }: { src: Source; origin: string; product: string }) {
  const snippet = `<script src="${origin}/widget.js"\n        data-key="${src.key}" data-app="${product}" async></script>`;
  return (
    <div className="connect-grid" style={{ marginTop: 0 }}>
      <div className="stack-16">
        <div>
          <h3>Add the feedback button to your app</h3>
          <p className="small muted">One line before <span className="mono">&lt;/body&gt;</span>. People write in their own words; the page, their browser and any recent errors are attached for them.</p>
        </div>
        <Code lang="HTML" text={snippet}>
          <span className="k">&lt;script</span> src=<span className="s">&quot;{origin}/widget.js&quot;</span>{"\n"}        data-key=<span className="s">&quot;{src.key}&quot;</span> data-app=<span className="s">&quot;{product}&quot;</span> async<span className="k">&gt;&lt;/script&gt;</span>
        </Code>
        <p className="small muted">Every note gets the same treatment as a tester’s: Dumpling says back what it heard, matches it to known problems, and nothing becomes a ticket until a person approves it. The button works on every plan.</p>
      </div>
      <div className="stack">
        <div className="row between"><h3>Try it: {product} with the button added</h3><span className="small muted">Live</span></div>
        <div id="dumpling-preview" className="preview">
          <div className="preview-bar">
            <i style={{ background: "#ff5f57" }} /><i style={{ background: "#febc2e" }} /><i style={{ background: "#28c840" }} />
            <span>{product}{product.toLowerCase() === "chalk" ? " · How do vaccines train the immune system?" : ""}</span>
          </div>
          <div className="preview-grid">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="preview-card"><i /><i style={{ width: "85%", marginTop: 12 }} /><i style={{ width: "70%" }} /></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
