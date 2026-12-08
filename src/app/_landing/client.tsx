"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Moon, Sun } from "lucide-react";
import { applyTheme } from "../ui";
import { scrollToEl } from "./smooth";

// The small moving parts of the home and pricing pages: the demo buttons, the
// theme switch and in-page links. Each one stands still for anyone who asks for
// less motion.

/** Opens the live demo: signs in to the demo team, then goes to its insights. */
export function useDemo() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setErr(null);
    const r = await fetch("/api/auth/demo", { method: "POST" }).catch(() => null);
    if (r?.ok) location.href = "/insights";
    else { setErr("The demo didn’t open. Try again in a moment."); setBusy(false); }
  };
  return { busy, err, go };
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Start free first, then the live demo beside it. */
export function Cta() {
  const demo = useDemo();
  return (
    <>
      <div className="lp-cta">
        <Link href="/signup" className="lp-btn">Start free</Link>
        <button className="lp-btn ghost" onClick={demo.go} disabled={demo.busy}>{demo.busy ? "Opening the demo…" : "Try the live demo"} <ArrowRight size={15} aria-hidden /></button>
      </div>
      {demo.err && <p className="lp-err" role="alert">{demo.err}</p>}
    </>
  );
}

/** The footer's quieter way into the demo. */
export function LiveDemoLink() {
  const demo = useDemo();
  return (
    <>
      <button onClick={demo.go} disabled={demo.busy}>{demo.busy ? "Opening the demo…" : "Live demo"}</button>
      {demo.err && <span className="lp-err" role="alert">{demo.err}</span>}
    </>
  );
}

/** Light or dark, the same choice the app keeps in "dumpling.theme". */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return (
    <button className="lp-theme" onClick={() => applyTheme(dark ? "light" : "dark")} aria-label={dark ? "Switch to light" : "Switch to dark"} title={dark ? "Light" : "Dark"}>
      {dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
    </button>
  );
}

/** In-page links scroll to their section without leaving "#section" in the address. */
export function InPageLinks() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('.lp a[href^="#"]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const el = document.getElementById(a.getAttribute("href")!.slice(1));
      if (!el) return;
      e.preventDefault();
      scrollToEl(el, !still());
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}
