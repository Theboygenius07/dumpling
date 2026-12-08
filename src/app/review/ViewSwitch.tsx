"use client";
import Link from "next/link";
import { LayoutGrid, ListChecks } from "lucide-react";
import "./board.css";

/** Queue or Board: two ways to look at the same cases. The board needs a mouse-sized screen. */
export function ViewSwitch({ view }: { view: "queue" | "board" }) {
  return (
    <nav className="view-switch" aria-label="View">
      <Link href="/review" className={view === "queue" ? "on" : ""} aria-current={view === "queue" ? "page" : undefined}><ListChecks size={14} />Queue</Link>
      <Link href="/review/board" className={view === "board" ? "on" : ""} aria-current={view === "board" ? "page" : undefined}><LayoutGrid size={14} />Board</Link>
    </nav>
  );
}
