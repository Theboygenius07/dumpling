"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy, Download, Eye, FileText, Globe, Plug, Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { Avatar, Dots, NOTE_ICON, NOTE_STATUS, Status, ago, post, testerOf, useStore } from "../ui";

function Code({ lang, text, children }: { lang: string; text: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-box">
      <div className="code-bar">
        <span>{lang}</span>
        <button className="btn ghost sm" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); }}>
          {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="code">{children}</pre>
    </div>
  );
}

export default function ConnectPage() {
  const { s, refresh, toast } = useStore();
  const [origin, setOrigin] = useState(process.env.NEXT_PUBLIC_DUMPLING_URL ?? "");
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  // The address apps should call: the public one when set (the deployed site), else this page's own.
  useEffect(() => setOrigin(process.env.NEXT_PUBLIC_DUMPLING_URL || location.origin), []);

  const keyed = (s?.sources ?? []).filter((x) => x.kind !== "chalk");
  const web = keyed.find((x) => x.id === sel) ?? keyed.find((x) => x.kind === "widget") ?? keyed[0];
  const webKey = web?.key;
  // The live preview runs the real widget, pointed at this Dumpling, inside the frame below.
  useEffect(() => {
    if (!webKey || document.querySelector("script[data-dumpling-preview]")) return;
    const el = document.createElement("script");
    el.src = "/widget.js";
    el.async = true;
    el.dataset.key = webKey;
    el.dataset.app = s?.cycle.product ?? "the app";
    el.dataset.target = "#dumpling-preview";
    el.dataset.dumplingPreview = "";
    document.body.appendChild(el);
    return () => {
      el.remove();
      document.querySelectorAll("[data-dumpling-widget]").forEach((n) => n.remove());
    };
    // Keyed on the key string: the store refreshes every few seconds and must not rebuild the widget.
  }, [webKey]);

  if (!s) return <div className="page loading"><Dots /></div>;
  const recent = s.feedback.filter((f) => f.source !== "tester").sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  const key = web?.key ?? "dmp_…";
  const product = s.cycle.product;
  const snippet = `<script src="${origin}/widget.js"\n        data-key="${key}" data-app="${product}" async></script>`;
  const curl = `curl -X POST ${origin}/api/intake \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "The share link asks my friend to sign in", "kind": "problem", "name": "Ada", "page": "/board/123"}'`;

  async function source(body: object, done: string) {
    setBusy(true);
    try { const r = await post<{ out: { id: string } }>("/api/sources", body); await refresh(); toast(done); return r.out; }
    catch (e) { toast((e as Error).message); return null; }
    finally { setBusy(false); }
  }
  const mask = (k: string) => `${k.slice(0, 8)}${"•".repeat(10)}${k.slice(-4)}`;

  async function importChalk() {
    setBusy(true);
    try {
      const r = await fetch("/api/import-chalk", { method: "POST" }).then((r) => r.json());
      await refresh();
      toast(r.imported ? `Imported ${r.imported} report${r.imported > 1 ? "s" : ""} from chalk.` : r.message ?? "Nothing new from chalk.");
    } finally { setBusy(false); }
  }

  return (
    <div className="page w-lg">
      <div className="head">
        <div>
          <h1>Connect your app</h1>
          <p>Bring feedback from inside your product into the same place as your testers’ notes. It’s read, grouped and drafted the same way, and a person still decides every one.</p>
        </div>
      </div>

      <div className="panel">
        <div className="lhead"><Plug size={13} />Connections<span className="n">{(s.sources ?? []).length}</span><span className="aside">Feedback is routed to this workspace by its key</span></div>
        {(s.sources ?? []).map((src) => (
          <div key={src.id} className={`src-row conn${src.kind !== "chalk" ? " pick" : ""}${src.id === web?.id ? " on" : ""}`} onClick={() => src.kind !== "chalk" && setSel(src.id)}>
            <span className="src-ic">{src.kind === "widget" ? <Globe size={16} /> : src.kind === "chalk" ? <FileText size={16} /> : <Server size={16} />}</span>
            <div style={{ minWidth: 0 }}>
              <div className="src-name"><span>{src.name}</span>{src.id === web?.id && <span className="pill info sm">Shown below</span>}</div>
              <div className="small muted clip" style={{ marginTop: 2 }}>
                {src.kind === "chalk" ? "Imports chalk’s own Report a problem log" : <span className="mono">{shown === src.id ? src.key : mask(src.key)}</span>} · {src.count} {src.count === 1 ? "note" : "notes"}{src.lastAt ? ` · last ${ago(src.lastAt)}` : ""}
              </div>
            </div>
            {src.kind === "chalk" ? (
              <button className="btn sm" disabled={busy} onClick={importChalk}>{busy ? <Dots /> : <Download size={13} />}Import now</button>
            ) : (
              <span className="src-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" title={shown === src.id ? "Hide key" : "Show key"} onClick={() => setShown(shown === src.id ? null : src.id)} aria-label="Show key"><Eye size={14} /></button>
                <button className="icon-btn" title="Copy key" onClick={async () => { await navigator.clipboard.writeText(src.key); toast("Key copied."); }} aria-label="Copy key"><Copy size={14} /></button>
                <button className="icon-btn" title="Rotate key. The old one stops working at once" disabled={busy} onClick={() => confirm(`Rotate the key for ${src.name}? Anything still using the old key stops working.`) && source({ action: "rotate", id: src.id }, "New key issued. Update your app.")} aria-label="Rotate key"><RefreshCw size={14} /></button>
                <button className="icon-btn" title="Remove connection" disabled={busy} onClick={() => confirm(`Remove ${src.name}? Its key stops working; notes it already sent stay.`) && source({ action: "remove", id: src.id }, `${src.name} removed.`)} aria-label="Remove connection"><Trash2 size={14} /></button>
              </span>
            )}
          </div>
        ))}
        <div className="src-row add">
          <span className="src-ic"><Plus size={16} /></span>
          <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name a new connection, e.g. iOS app, support inbox" aria-label="New connection name" />
          <button className="btn" disabled={busy || !newName.trim()} onClick={async () => { const out = await source({ action: "create", name: newName }, `${newName} connected. Its key is ready.`); if (out) { setSel(out.id); setNewName(""); } }}>Create</button>
        </div>
      </div>

      <div className="connect-grid">
        <div className="stack-16">
          <div>
            <h3>1 · Add the feedback button to your app</h3>
            <p className="small muted">One line before <span className="mono">&lt;/body&gt;</span>. People write in their own words; the page, their browser and any recent errors are attached for them.</p>
          </div>
          <Code lang="HTML" text={snippet}>
            <span className="k">&lt;script</span> src=<span className="s">&quot;{origin}/widget.js&quot;</span>{"\n"}        data-key=<span className="s">&quot;{key}&quot;</span> data-app=<span className="s">&quot;{product}&quot;</span> async<span className="k">&gt;&lt;/script&gt;</span>
          </Code>
          <div>
            <h3>2 · Or send from your server</h3>
            <p className="small muted">For app-store reviews, support tickets or anything else you already collect.</p>
          </div>
          <Code lang="Shell" text={curl}>
            <span className="k">curl</span> -X POST {origin}/api/intake \{"\n"}  -H <span className="s">&quot;Authorization: Bearer {key}&quot;</span> \{"\n"}  -H <span className="s">&quot;Content-Type: application/json&quot;</span> \{"\n"}  -d <span className="s">&apos;{`{"text": "The share link asks my friend to sign in", "kind": "problem", "name": "Ada", "page": "/board/123"}`}&apos;</span>
          </Code>
          <p className="small muted">Every note gets the same treatment as a tester’s: Dumpling says back what it heard, matches it to known problems, and nothing becomes a ticket until a person approves it.</p>
        </div>

        <div className="stack">
          <div className="row between"><h3>Try it: {product} with the button added</h3><span className="small muted">Live</span></div>
          <div id="dumpling-preview" className="preview">
            <div className="preview-bar">
              <i style={{ background: "#ff5f57" }} /><i style={{ background: "#febc2e" }} /><i style={{ background: "#28c840" }} />
              <span>{product}{product.toLowerCase() === "chalk" ? " · How do vaccines train the immune system?" : ""}</span>
            </div>
            <div className="preview-grid">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="preview-card"><i /><i style={{ width: "85%", marginTop: 12 }} /><i style={{ width: "70%" }} /></div>
              ))}
            </div>
          </div>
          <div className="panel">
            <div className="lhead"><Plug size={13} />Recent from your app<span className="n">{recent.length}</span></div>
            {!recent.length && <p className="small muted" style={{ padding: "12px 16px" }}>Nothing yet. Send one from the preview above.</p>}
            {recent.map((f) => (
              <Link key={f.id} href="/review" className="src-row recent">
                <Avatar t={testerOf(s, f.testerId)} />
                <div style={{ minWidth: 0 }}>
                  <div className="clip" style={{ fontWeight: 500 }}>{f.text}</div>
                  <div className="small muted clip">{f.origin?.page ? f.origin.page.replace(/^https?:\/\/[^/]+/, "") || "/" : product} · {ago(f.at)}</div>
                </div>
                <span className="row small" style={{ gap: 6, color: "var(--text-2)" }}><Status kind={NOTE_ICON[f.status]} />{NOTE_STATUS[f.status].label}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
