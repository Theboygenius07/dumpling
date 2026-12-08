"use client";
import { Check } from "lucide-react";
import { useTheme, type ThemePref } from "../../ui";
import { SettingsHead } from "../parts";

const THEMES: [ThemePref, string, string][] = [
  ["light", "Light", "Paper white, ink text"],
  ["dark", "Dark", "Near black, easy at night"],
  ["system", "System", "Follows your computer"],
];

export default function AppearancePage() {
  const [pref, setPref] = useTheme();
  return (
    <div className="page w-md">
      <SettingsHead title="Appearance">How Dumpling looks on this device.</SettingsHead>
      <div className="themes" role="radiogroup" aria-label="Theme">
        {THEMES.map(([v, label, sub]) => (
          <button key={v} role="radio" aria-checked={pref === v} className={`theme-card${pref === v ? " on" : ""}`} onClick={() => setPref(v)}>
            <span className={`theme-shot ${v}`} aria-hidden>
              <span className="ts-side"><i /><i /><i /></span>
              <span className="ts-main"><i /><i /><i className="short" /></span>
            </span>
            <span className="row between"><span><b>{label}</b><span className="small muted" style={{ display: "block" }}>{sub}</span></span>{pref === v && <span className="tick sm"><Check size={12} strokeWidth={3} /></span>}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
