"use client";
import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import type { Source } from "@/lib/types";
import { post } from "../ui";

export function Code({ lang, text, children }: { lang: string; text: string; children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-box">
      <div className="code-bar">
        <span>{lang}</span>
        <button className="btn ghost sm" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); }}>
          {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="code">{children ?? text}</pre>
    </div>
  );
}

/** One value to copy into another tool: a URL, an address. */
export function CopyLine({ label, value, hint }: { label: string; value: string; hint?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field">
      <div className="label">{label}</div>
      <div className="in-copy">
        <input className="input mono" readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn" onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); }}>
          {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
      {hint && <span className="small muted">{hint}</span>}
    </div>
  );
}

/** Numbered steps in another tool. */
export function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="in-steps">{children}</ol>;
}

export const secretsSet = (src: Source) => new Set((src.config?.secrets ?? "").split(",").filter(Boolean));

/**
 * A secret from the other tool. Write-only: once saved, this page only knows
 * that it is set. Pasting again replaces it.
 */
export function SecretField({ src, name, label, hint, placeholder, onSaved }: { src: Source; name: string; label: string; hint?: React.ReactNode; placeholder?: string; onSaved: (msg: string) => Promise<void> | void }) {
  const set = secretsSet(src).has(name);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(v: string | null) {
    setBusy(true);
    try {
      await post("/api/sources", { action: "secret", id: src.id, secret: name, value: v });
      setValue("");
      await onSaved(v ? `${label} saved.` : `${label} removed.`);
    } catch (e) {
      await onSaved((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="field">
      <div className="label"><span>{label}</span>{set && <span className="in-set"><KeyRound size={12} />Saved</span>}</div>
      <form className="in-copy" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void save(value.trim()); }}>
        <input className="input mono" type="password" autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} placeholder={set ? "Saved. Paste a new one to replace it" : placeholder ?? "Paste it here"} aria-label={label} />
        <button className="btn" type="submit" disabled={busy || !value.trim()}>Save</button>
        {set && <button className="btn ghost" type="button" disabled={busy} onClick={() => confirm(`Remove the ${label.toLowerCase()}?`) && save(null)}>Remove</button>}
      </form>
      {hint && <span className="small muted">{hint}</span>}
    </div>
  );
}

/** A plain setting saved on blur or Enter: a channel id, a tag. */
export function ConfigField({ src, name, label, hint, placeholder, onSaved, mono }: { src: Source; name: string; label: string; hint?: React.ReactNode; placeholder?: string; onSaved: (msg: string) => Promise<void> | void; mono?: boolean }) {
  const saved = src.config?.[name] ?? "";
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (value.trim() === saved) return;
    setBusy(true);
    try {
      await post("/api/sources", { action: "config", id: src.id, config: { [name]: value.trim() } });
      await onSaved(`${label} saved.`);
    } catch (e) {
      await onSaved((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="field">
      <div className="label">{label}</div>
      <input className={`input${mono ? " mono" : ""}`} value={value} disabled={busy} onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} placeholder={placeholder} />
      {hint && <span className="small muted">{hint}</span>}
    </label>
  );
}
