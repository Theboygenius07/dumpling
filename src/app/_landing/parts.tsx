import Link from "next/link";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DumplingMark } from "../ui";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";
import { PLANS } from "@/lib/plans";
import { Cta, LiveDemoLink, ThemeToggle } from "./client";

// The server-side parts of the home and pricing pages: the nav, the footer, the
// last call, screenshots, paintings, the testers' initials and the flowers' boxes.

/** A drawing from public/home, inline so its parts can move and follow the theme. */
export const art = (name: string) => ({ __html: readFileSync(path.join(process.cwd(), "public/home", `${name}.svg`), "utf8") });

/** A screenshot of the product in both themes; the page shows the one that matches.
    WebP at 1440 and 2880 wide, so each screen takes the size it needs. The first
    screen's light shot loads first, at high priority; the dark one waits until shown. */
export function Shot({ name, alt, eager = false, sizes = "(max-width: 860px) 100vw, 1000px" }: { name: string; alt: string; eager?: boolean; sizes?: string }) {
  const src = (t: string) => ({ src: `/home/shots/${t}-${name}-1440.webp`, srcSet: `/home/shots/${t}-${name}-1440.webp 1440w, /home/shots/${t}-${name}-2880.webp 2880w` });
  return (
    <div className="lp-shot">
      <img className="is-light" {...src("light")} sizes={sizes} alt={alt} width={2880} height={1800} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} decoding={eager ? "sync" : "async"} />
      <img className="is-dark" {...src("dark")} sizes={sizes} alt={alt} width={2880} height={1800} loading="lazy" decoding="async" />
    </div>
  );
}

/** A painting from public/home/paint, saved as WebP at 1x and 2x. */
export function Paint({ name, w, h, sizes, className = "", eager = false }: { name: string; w: number; h: number; sizes: string; className?: string; eager?: boolean }) {
  const base = `/home/paint/${name}`;
  return <img className={className} src={`${base}@1x.webp`} srcSet={`${base}@1x.webp ${w}w, ${base}@2x.webp ${w * 2}w`} sizes={sizes} width={w} height={h} alt="" loading={eager ? "eager" : "lazy"} decoding="async" />;
}

/** The 3 demo testers from the screenshots, as initials in the app's own avatar colours. */
const INITIALS = [
  { i: "BA", bg: "#2F9E6A" }, // Bayo Adeyemi
  { i: "FL", bg: "#D2558A" }, // Femi Lawal
  { i: "EH", bg: "#C77A12" }, // Esme Hart
];
export function Initials() {
  return (
    <span className="lp-avs" aria-hidden>
      {INITIALS.map((t) => <span key={t.i} className="lp-av" style={{ background: t.bg }}>{t.i}</span>)}
    </span>
  );
}

/** Where the vine meets a frame, a cluster of flowers grows. The box is empty here:
    the vine fills it when it lays itself out, and nothing shows until it arrives. */
export function Bloom({ n, side, className = "" }: { n: 1 | 2 | 3; side: "l" | "r"; className?: string }) {
  return <div className={`lp-bloom ${className}`} data-side={side} data-n={n} aria-hidden="true" />;
}

type Here = "home" | "pricing";

/** A link to a section of the home page: on the home page it scrolls there, from
    anywhere else it opens the home page at that section. */
function To({ here, id, children }: { here: Here; id: string; children: React.ReactNode }) {
  return here === "home" ? <a href={`#${id}`}>{children}</a> : <Link href={`/#${id}`}>{children}</Link>;
}

export function Nav({ here }: { here: Here }) {
  return (
    <header className="lp-nav">
      <div className="lp-wrap lp-nav-in">
        <Link href="/" className="lp-logo" aria-label="Dumpling, home"><DumplingMark size={26} />dumpling</Link>
        <nav className="lp-links" aria-label="Sections">
          <To here={here} id="product">Product</To>
          <To here={here} id="capture">How it works</To>
          <To here={here} id="connect">Integrations</To>
          {here === "pricing" ? <Link href="/pricing" aria-current="page">Pricing</Link> : <a href="#pricing">Pricing</a>}
          <a href="https://github.com/Theboygenius07/dumpling">GitHub</a>
        </nav>
        <div className="lp-auth">
          <ThemeToggle />
          <Link href="/signin" className="lp-login">Log in</Link>
          <Link href="/signup" className="lp-btn ghost sm">Start free</Link>
        </div>
      </div>
    </header>
  );
}

export function Footer({ here }: { here: Here }) {
  return (
    <footer className="lp-foot">
      <div className="lp-wrap lp-foot-in">
        <div className="lp-foot-brand"><span className="lp-logo"><DumplingMark size={22} />dumpling</span><span>User acceptance testing, from first test to sign-off.</span></div>
        <div><b>Product</b><To here={here} id="capture">Run tests</To><To here={here} id="review">Review</To><To here={here} id="tickets">Tickets</To><To here={here} id="connect">Connect your app</To><Link href="/pricing">Pricing</Link></div>
        <div><b>Try it</b><LiveDemoLink /><Link href="/signup">Sign up</Link><Link href="/signin">Log in</Link></div>
        <div><b>Project</b><a href="https://github.com/Theboygenius07/dumpling">Source on GitHub</a><span>AI Studio Hackathon</span><span>UAT, Untangled</span></div>
        <div><b>Legal</b><Link href="/terms">Terms</Link><Link href="/privacy">Privacy</Link><a href={contactHref()}>{CONTACT_EMAIL}</a></div>
      </div>
      <div className="lp-wrap"><p className="lp-sign" aria-hidden>dumpling</p></div>
    </footer>
  );
}

/** Each plan's painting, for the top of its card. */
export const planPics = () =>
  Object.fromEntries(PLANS.map((p) => [p.id, <span key={p.id} className="lp-plan-pic"><Paint className="lp-plan-art" name={`plan-${p.id}`} w={400} h={220} sizes="(max-width: 860px) 100vw, 300px" /></span>]));

/** The last call at the foot of a page: a small painting, one line, the 2 buttons. */
export function Last() {
  const testers = PLANS.find((p) => p.id === "free")!.testers;
  return (
    <section className="lp-last" aria-labelledby="last-h">
      <div className="lp-wrap">
        <Paint className="lp-vignette" name="vignette" w={640} h={330} sizes="(max-width: 860px) 100vw, 560px" />
        <h2 id="last-h">Run your next test cycle in Dumpling.</h2>
        <p className="lp-lede">Free for up to {testers} testers. No card needed.</p>
        <Cta />
      </div>
    </section>
  );
}
