"use client";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Film, Globe, Plug, SquareTerminal, X } from "lucide-react";
import type { Attachment, Feedback } from "@/lib/types";
import { Dots } from "../ui";
import "../capture.css";

// What a note brought with it: screenshots, what the app logged, failed
// requests and a replay of the last minute. Each part loads only when opened.

const media = (id: string) => `/api/media/${encodeURIComponent(id)}`;

const PROVIDER: Record<string, string> = {
  intercom: "Intercom", zendesk: "Zendesk", slack: "Slack", typeform: "Typeform", hubspot: "HubSpot", github: "GitHub", jira: "Jira", linear: "Linear",
  email: "email", webhook: "a webhook", csv: "a spreadsheet", api: "the API",
};

/** "From Intercom", "By email", "From a spreadsheet"; null for a tester's own note or a plain widget note. */
export function sourceWords(f: Feedback): string | null {
  const p = f.origin?.provider?.toLowerCase();
  if (!p) return null;
  const name = PROVIDER[p] ?? p.charAt(0).toUpperCase() + p.slice(1);
  return p === "email" ? "By email" : `From ${name}`;
}

/** The other tool's name, when a note came from one: "Intercom", "Zendesk". Null for the widget, email and the API. */
export function toolName(f: Feedback): string | null {
  const p = f.origin?.provider?.toLowerCase();
  if (!p || ["email", "webhook", "csv", "api"].includes(p)) return null;
  return PROVIDER[p] ?? p.charAt(0).toUpperCase() + p.slice(1);
}

/** Where a note from outside the test runner came from, linked back to it when the other tool says where. */
export function SourceTag({ f }: { f: Feedback }) {
  if (f.source === "tester") return null;
  const p = f.origin?.provider?.toLowerCase();
  const name = p ? PROVIDER[p] ?? p.charAt(0).toUpperCase() + p.slice(1) : null;
  const text = sourceWords(f) ?? (f.source === "app" ? "From the app" : "Report a problem");
  const tag = <span className="pill info sm" style={{ flex: "none" }}><Plug size={11} />{text}{f.origin?.url && <ExternalLink size={10} />}</span>;
  return f.origin?.url ? <a href={f.origin.url} target="_blank" rel="noreferrer" className="cap-src" title={`Open it in ${name ?? "the other tool"}`}>{tag}</a> : tag;
}

export function Captured({ f }: { f: Feedback }) {
  const list = f.attachments ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  if (!list.length) return null;
  const shots = list.filter((a) => a.kind === "screenshot");
  const rest = list.filter((a) => a.kind !== "screenshot");
  const shown = rest.find((a) => a.id === open);
  return (
    <div className="cap">
      <div className="cap-row">
        {shots.map((a, i) => (
          <button key={a.id} type="button" className="cap-shot" onClick={() => setZoom(a.id)} aria-label={`Open screenshot ${i + 1}${a.label ? `, ${a.label}` : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={media(a.id)} alt="" loading="lazy" />
          </button>
        ))}
        {rest.map((a) => (
          <button key={a.id} type="button" className={`cap-chip${open === a.id ? " on" : ""}`} onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
            {a.kind === "replay" ? <Film size={13} /> : a.kind === "network" ? <Globe size={13} /> : <SquareTerminal size={13} />}
            {a.kind === "replay" ? "Replay" : a.kind === "network" ? "Network" : "Console"}
            {a.label && <span className="cap-chip-n">{a.label}</span>}
          </button>
        ))}
      </div>
      {shown && (shown.kind === "replay" ? <Replay key={shown.id} a={shown} /> : <Log key={shown.id} a={shown} />)}
      {zoom && <Lightbox shots={shots} start={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

// ---------- logs ----------

type Line = { t: number; level?: string; msg?: string; method?: string; url?: string; status?: number; ms?: number };

/** "31.0s before" for the widget's relative times; a clock time if a server sent a real one. */
function when(t: number) {
  if (t > 1e12) return new Date(t).toLocaleTimeString("en-GB");
  const s = Math.abs(t) / 1000;
  return s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s before` : `${s.toFixed(1)}s before`;
}

function useJson<T>(a: Attachment) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(media(a.id)).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => live && setData(j as T)).catch(() => live && setErr(true));
    return () => { live = false; };
  }, [a.id]);
  return { data, err };
}

function Log({ a }: { a: Attachment }) {
  const { data, err } = useJson<Line[]>(a);
  if (err) return <p className="small muted cap-panel">This log couldn’t be loaded.</p>;
  if (!data) return <div className="cap-panel"><Dots /></div>;
  const net = a.kind === "network";
  return (
    <div className="cap-panel cap-log" role="region" aria-label={net ? "Failed requests" : "Console"}>
      <table>
        <tbody>
          {data.map((l, i) => {
            const tone = net ? (!l.status || l.status >= 500 ? "bad" : "warn") : l.level === "error" ? "bad" : l.level === "warn" ? "warn" : "";
            return (
              <tr key={i} className={tone}>
                <td className="cap-t">{when(l.t)}</td>
                <td className="cap-k">{net ? (l.status ? l.status : "Failed") : l.level}</td>
                <td className="cap-m">{net ? <>{l.method} {l.url}{l.ms ? <span className="cap-ms"> · {l.ms >= 1000 ? `${(l.ms / 1000).toFixed(1)}s` : `${l.ms}ms`}</span> : null}</> : l.msg}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------- replay ----------

// Served from Dumpling's own public/vendor, never a CDN.
const PLAYER = "/vendor/rrweb-player-2.4.0.js";
const PLAYER_CSS = "/vendor/rrweb-player-2.4.0.css";
// The player's own look, brought in line with Dumpling's: no blue, no motion, square-ish controls.
// Custom properties cross the shadow boundary, so the accent follows the theme.
const SKIN = [
  ":host{display:block}",
  ".rr-player{float:none!important;box-shadow:none!important;border-radius:0!important;background:#fff!important;color:#1c1914}",
  ".switch .label{color:#1c1914}",
  ".rr-controller{height:68px!important;border-radius:0!important}",
  ".rr-timeline{width:92%!important}",
  ".rr-timeline__time{width:56px!important;color:#565049!important;font:12px/1 var(--mono,ui-monospace,monospace)!important}",
  ".rr-progress{background:#eee9df!important}",
  ".rr-progress__step{background:#f3d5c4!important}",
  ".rr-progress__handler{width:14px!important;height:14px!important;background:var(--accent,#c94a17)!important}",
  ".rr-controller__btns button{border-radius:6px!important;color:#1c1914}",
  ".rr-controller__btns button.active{background:#1c1914!important;color:#fff!important}",
  ".switch label:before{background:#d9d2c6!important;border-radius:4px!important;transition:none!important}",
  ".switch input:checked+label:before{background:var(--accent,#c94a17)!important}",
  ".switch label:after{border-radius:4px!important;box-shadow:0 0 0 1px rgba(0,0,0,.18)!important;animation:none!important;transition:none!important}",
].join("");
// Loaded at runtime from public/vendor, out of reach of the bundler.
const loadUrl = new Function("u", "return import(u)") as (u: string) => Promise<{ default: new (o: object) => { $destroy?: () => void; getReplayer?: () => { pause: () => void } } }>;

/** The player lives in its own shadow root, so its styles stay inside it. */
function Replay({ a }: { a: Attachment }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let live = true;
    let player: { $destroy?: () => void; getReplayer?: () => { pause: () => void } } | null = null;
    (async () => {
      try {
        const [events, mod] = await Promise.all([fetch(media(a.id)).then((r) => (r.ok ? r.json() : Promise.reject())), loadUrl(new URL(PLAYER, location.origin).href)]);
        const el = host.current;
        if (!live || !el) return;
        const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
        root.innerHTML = `<link rel="stylesheet" href="${PLAYER_CSS}"><style>${SKIN}</style><div class="mount"></div>`;
        const width = Math.max(280, Math.floor(el.clientWidth));
        player = new mod.default({ target: root.querySelector(".mount"), props: { events, width, height: Math.round(width * 0.56), autoPlay: true, skipInactive: true, showController: true, mouseTail: false } });
        setState("ready");
      } catch {
        if (live) setState("failed");
      }
    })();
    return () => {
      live = false;
      try { player?.getReplayer?.().pause(); player?.$destroy?.(); } catch {}
    };
  }, [a.id]);
  return (
    <div className="cap-panel cap-replay">
      {state === "loading" && <div className="row"><Dots /><span className="small muted">Loading the replay…</span></div>}
      {state === "failed" && <p className="small muted">The replay couldn’t be loaded here.</p>}
      <div ref={host} className="cap-player" hidden={state === "failed"} />
      {state === "ready" && <p className="small muted cap-foot">Typing is hidden in every replay. {a.label ? `${a.label} before they sent it.` : ""}</p>}
    </div>
  );
}

// ---------- screenshots, full size ----------

function Lightbox({ shots, start, onClose }: { shots: Attachment[]; start: string; onClose: () => void }) {
  const [i, setI] = useState(Math.max(0, shots.findIndex((s) => s.id === start)));
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      if (e.key === "ArrowRight") setI((x) => Math.min(shots.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [shots.length, onClose]);
  const a = shots[i]!;
  return (
    <div className="cap-box" role="dialog" aria-modal="true" aria-label="Screenshot" onClick={onClose}>
      <div className="cap-box-bar" onClick={(e) => e.stopPropagation()}>
        <span className="small">{shots.length > 1 ? `${i + 1} of ${shots.length}` : "Screenshot"}{a.label ? ` · ${a.label}` : ""}</span>
        <span className="spacer" />
        <a className="btn ghost sm" href={media(a.id)} target="_blank" rel="noreferrer">Open full size <ExternalLink size={12} /></a>
        <button ref={close} type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={media(a.id)} alt={`Screenshot${a.label ? `, ${a.label}` : ""}`} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
