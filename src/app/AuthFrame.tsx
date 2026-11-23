"use client";
import Link from "next/link";
import { DumplingMark } from "./ui";

export function AuthFrame({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-in">
        <Link href="/" className="auth-logo"><span className="ws-mark"><DumplingMark size={20} /></span>Dumpling</Link>
        <div className="panel stack-16">
          <div><h2>{title}</h2><p className="small muted">{sub}</p></div>
          {children}
        </div>
      </div>
    </div>
  );
}
