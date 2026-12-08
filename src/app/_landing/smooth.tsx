"use client";
import { useEffect } from "react";
import Lenis from "lenis";

// Eased scrolling for a mouse wheel or trackpad, on desktop only. Off on touch
// screens, where the native feel is better, and off for reduced motion. Keys,
// the scrollbar and assistive tech scroll natively; the page follows along.

let current: Lenis | null = null;

/** Scroll to an element, eased when smooth scrolling is on, natively otherwise. */
export function scrollToEl(el: HTMLElement, smooth: boolean) {
  if (current) current.scrollTo(el, { immediate: !smooth });
  else el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
}

export function SmoothScroll() {
  useEffect(() => {
    const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || calm) return;
    const html = document.documentElement;
    const was = html.style.scrollBehavior;
    html.style.scrollBehavior = "auto";
    const lenis = new Lenis({ autoRaf: true, lerp: 0.14, wheelMultiplier: 1, smoothWheel: true, syncTouch: false });
    current = lenis;
    return () => { lenis.destroy(); current = null; html.style.scrollBehavior = was; };
  }, []);
  return null;
}
