"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Wordmark, useTheme } from "./ui";
import "./site.css";
import "./site-extra.css";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";

// The marketing site's nav and footer, shared by the home page, pricing and the
// legal pages so they can never drift apart. On the home page, section links
// stay in-page ("#review"); everywhere else they go back to it ("/#review").
// The site follows the same light or dark choice as the app.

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

const at = (home: boolean, id: string) => (home ? `#${id}` : `/#${id}`);

/** One band of the page: a hairline across the frame, a paper column between two
    rails, and a "+" where the band's line crosses each rail. */
export function Band({ id, className, label, children }: { id?: string; className?: string; label?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={`band${className ? ` ${className}` : ""}`} aria-label={label}>
      <div className="site-wrap">
        <i className="bp-tick l" aria-hidden /><i className="bp-tick r" aria-hidden />
        {children}
      </div>
    </section>
  );
}

/** A numbered label above a heading, in mono: "02  How it works". */
export function Kicker({ n, children }: { n?: string; children: React.ReactNode }) {
  return <p className="kicker">{n && <b>{n}</b>}{children}</p>;
}

function ThemeButton() {
  const [pref, setPref] = useTheme();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, [pref]);
  return (
    <button className="site-theme" onClick={() => setPref(dark ? "light" : "dark")} aria-label={dark ? "Switch to light" : "Switch to dark"} title={dark ? "Light" : "Dark"}>
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}

export function SiteNav({ home = false, here }: { home?: boolean; here?: "pricing" }) {
  return (
    <header className="site-nav">
      <div className="site-wrap site-nav-in">
        <Link href="/" className="site-logo" aria-label="Dumpling, home"><Wordmark size={26} /></Link>
        <nav className="site-links">
          <a href={at(home, "product")}>Product</a><a href={at(home, "capture")}>How it works</a><a href={at(home, "connect")}>Connect</a><a href={at(home, "insights")}>Insights</a>
          <Link href="/pricing" aria-current={here === "pricing" ? "page" : undefined} className={here === "pricing" ? "on" : undefined}>Pricing</Link>
          <a href="https://github.com/Theboygenius07/dumpling">GitHub</a>
        </nav>
        <div className="site-auth"><ThemeButton /><Link href="/signin" className="site-login">Log in</Link><Link href="/signup" className="site-btn">Sign up</Link></div>
      </div>
    </header>
  );
}

export function SiteFoot({ home = false }: { home?: boolean }) {
  const demo = useDemo();
  return (
    <footer className="site-foot">
      <Band className="foot-band">
        <div className="site-foot-in">
          <div><span className="site-logo"><Wordmark size={26} /></span><span>UAT feedback, neatly folded.</span></div>
          <div><b>Product</b><a href={at(home, "capture")}>Run tests</a><a href={at(home, "review")}>Review</a><a href={at(home, "tickets")}>Tickets</a><a href={at(home, "connect")}>Connect your app</a><Link href="/pricing">Pricing</Link></div>
          <div><b>Try it</b><button onClick={demo.go} disabled={demo.busy}>{demo.busy ? "Opening the demo…" : "The chalk demo"}</button><Link href="/signup">Sign up</Link><Link href="/signin">Log in</Link></div>
          <div><b>Project</b><a href="https://github.com/Theboygenius07/dumpling">Source on GitHub</a><span>AI Studio Hackathon</span><span>UAT, Untangled</span></div>
          <div><b>Legal</b><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><a href={contactHref()}>{CONTACT_EMAIL}</a></div>
        </div>
      </Band>
      <Band className="sign-band">
        <p className="site-sign" aria-hidden>dumpling</p>
      </Band>
    </footer>
  );
}

/** A page of the site: nav, the page, footer. */
export function SitePage({ here, children }: { here?: "pricing"; children: React.ReactNode }) {
  return (
    <div className="site">
      <SiteNav here={here} />
      <main>{children}</main>
      <SiteFoot />
    </div>
  );
}
