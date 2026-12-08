"use client";
import Link from "next/link";
import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { Avatar, Bun, Dots } from "./ui";
import { Band, Kicker, SiteFoot, SiteNav, useDemo } from "./SiteChrome";
import { PLANS } from "@/lib/plans";

// The marketing site, drawn as a blueprint: a paper column between two hairline
// rails, every section a band with a "+" where its line meets the rails. The real
// product sits in the frames, in whichever theme the reader has picked.
// Everything is simply there: no entrance or scroll-reveal motion.

const FEATURES = [
  { id: "testing", kicker: "Test", title: "Guide every\ntest run", body: "Testers follow your script step by step and say what went wrong in their own words. Their setup comes attached. Dumpling asks one short question when something’s missing.", img: "test", alt: "A tester writing what went wrong, with Dumpling replying beside it" },
  { id: "review", kicker: "Review", title: "Review one case\nat a time", body: "Reports of the same bug, in different words, become one case. See how sure Dumpling is, and why, then decide. Nothing is approved in bulk.", img: "review-maybe", alt: "A report Dumpling isn’t sure about, with its reasons for and against" },
  { id: "tickets", kicker: "Ship", title: "Hand developers\nclear tickets", body: "Steps, expected and actual, every tester’s setup and their exact words, ready for GitHub or Jira.", img: "ticket", alt: "A ticket with steps, expected and actual, and every reporter" },
  { id: "connect", kicker: "Connect", title: "Collect feedback\nfrom inside your app", body: "One line adds a feedback button to any web app. Real users’ notes land in the same queue as your testers’.", img: "connect", alt: "Connections with their keys, the widget snippet and a live preview" },
  { id: "insights", kicker: "Insights", title: "Understand the\nwhole cycle", body: "Where testing hurts, where every note went, and whether every tester heard back.", img: "insights", alt: "Insights across the test cycle" },
];

/** A screenshot of the product, taken in both themes; the page shows the one that matches. */
function Shot({ name, alt, eager = false }: { name: string; alt: string; eager?: boolean }) {
  const load = eager ? "eager" : "lazy";
  return (
    <div className="site-shot">
      <img className="shot-light" src={`/site/light/${name}.jpg`} alt={alt} width={2880} height={1800} loading={load} />
      <img className="shot-dark" src={`/site/dark/${name}.jpg`} alt={alt} width={2880} height={1800} loading={load} />
    </div>
  );
}

const lines = (t: string) => t.split("\n").map((l, i) => <span key={i}>{l}<br /></span>);

export default function Site() {
  const demo = useDemo();
  // Keep the address clean: in-page links scroll without adding "#section" to it,
  // and a link that arrives with one scrolls there and drops it.
  useEffect(() => {
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const goTo = (id: string, behavior: ScrollBehavior) => document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
    if (location.hash) {
      goTo(location.hash.slice(1), "auto");
      history.replaceState(null, "", location.pathname + location.search);
    }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href^="#"]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      goTo(a.getAttribute("href")!.slice(1), smooth ? "smooth" : "auto");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return (
    <div className="site">
      <SiteNav home />

      <main>
        <Band className="site-hero" label="Dumpling">
          <Kicker n="01">UAT feedback, neatly folded</Kicker>
          <h1>Get clear feedback from every <span className="hl-avs" aria-hidden><Avatar t={{ name: "Bayo Adeyemi" }} /><Avatar t={{ name: "Femi Lawal" }} /><Avatar t={{ name: "Esme Hart" }} /></span> tester</h1>
          <p className="lede">Built for user acceptance testing. Testers write in their own words. You approve every ticket.</p>
          <div className="site-hero-cta">
            <button className="site-btn lg" onClick={demo.go} disabled={demo.busy}>{demo.busy ? <Dots /> : "Try the chalk demo"}</button>
            <Link href="/signup" className="site-btn ghost lg">Start a workspace <ArrowRight size={15} /></Link>
          </div>
          {demo.err && <p className="site-err" role="alert">{demo.err}</p>}
        </Band>

        <Band className="site-fig-band" label="The product">
          <figure className="hero-fig">
            <Shot name="review" alt="Dumpling’s review queue" eager />
            <figcaption><span>Fig 1</span>The review queue in the chalk demo: one case per problem, every tester’s own words, a ticket drafted and waiting for a person.</figcaption>
          </figure>
        </Band>

        <Band id="how" className="site-statement">
          <Kicker n="02">How it works</Kicker>
          <h2>A calmer way to run UAT.</h2>
          <p className="lede">Dumpling turns scattered tester notes into one clear queue, and leaves every decision to a person.</p>
        </Band>

        <Band className="site-figs-band" label="Three ideas">
          <div className="site-figs">
            <Fig n="2.1" title="Built for testers" body="Their own words, no forms. Browser, device and step come attached."><FigNotes /></Fig>
            <Fig n="2.2" title="Folded by AI" body="Duplicates become one case, with every tester credited for what they saw."><FigFold /></Fig>
            <Fig n="2.3" title="Decided by people" body="One case at a time. Every judgement shows its working and can be overruled."><FigDecide /></Fig>
          </div>
        </Band>

        {FEATURES.map((f, i) => (
          <Band key={f.id} id={f.id} className={`site-feature${i % 2 ? " flip" : ""}`}>
            <div className="site-feature-text">
              <Kicker n={String(i + 3).padStart(2, "0")}>{f.kicker}</Kicker>
              <div>
                <h2>{lines(f.title)}</h2>
                <p>{f.body}</p>
              </div>
            </div>
            <div className="site-feature-art"><Shot name={f.img} alt={f.alt} /></div>
          </Band>
        ))}

        <Band id="pricing" className="site-plans">
          <div className="site-plans-head">
            <Kicker n="08">Pricing</Kicker>
            <h2>Start free.<br />Then invite every tester you have.</h2>
            <p className="lede">Every paid plan has unlimited testers and developers. You pay for products, AI-read notes and the managers who run UAT, and the free plan runs on plain rules that cost nothing.</p>
          </div>
          <div className="site-plan-strip">
            {PLANS.map((p) => (
              <Link key={p.id} href="/pricing" className="site-plan-col">
                <b>{p.name}</b>
                <span className="site-plan-price">{p.monthly === null ? <><small>From </small>£{p.yearly}<small> a month</small></> : p.monthly === 0 ? "£0" : <>£{p.monthly}<small> a month</small></>}</span>
                <span>{p.blurb}</span>
              </Link>
            ))}
          </div>
          <div className="site-plans-foot"><Link href="/pricing" className="site-more">Compare plans: every limit, side by side <ArrowRight size={14} /></Link></div>
        </Band>

        <Band className="site-cta" label="Get started">
          <Bun mood="happy" size={88} />
          <h2>Get clear feedback.</h2>
          <p className="lede">Starting with your next test cycle.</p>
          <div className="site-hero-cta">
            <button className="site-btn lg" onClick={demo.go} disabled={demo.busy}>{demo.busy ? <Dots /> : "Try the chalk demo"}</button>
            <Link href="/signup" className="site-btn ghost lg">Sign up <ArrowRight size={15} /></Link>
          </div>
        </Band>
      </main>

      <SiteFoot home />
    </div>
  );
}

function Fig({ n, title, body, children }: { n: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="site-fig">
      <span className="site-fig-n">Fig {n}</span>
      <div className="site-fig-art">{children}</div>
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

// Line drawings in the figures' isometric style.
const iso = (x: number, y: number, z = 0) => `${(100 + (x - y) * 0.866).toFixed(1)},${(70 + (x + y) * 0.5 - z).toFixed(1)}`;
const slab = (x: number, y: number, w: number, d: number, z: number) => [iso(x, y, z), iso(x + w, y, z), iso(x + w, y + d, z), iso(x, y + d, z)].join(" ");

function FigNotes() {
  return (
    <svg viewBox="0 0 200 160" className="fig-svg">
      {[0, 14, 28, 42].map((z, i) => <polygon key={z} points={slab(-30, -30, 70, 52, z - 20)} className={`layer${i === 3 ? " hi fill" : " fill"}`} style={{ "--i": i } as React.CSSProperties} />)}
      <g className="layer" style={{ "--i": 3 } as React.CSSProperties}>{[0, 1, 2].map((r) => <polyline key={r} points={`${iso(-22, -18 + r * 12, 22)} ${iso(26 - r * 9, -18 + r * 12, 22)}`} className="ln" />)}</g>
    </svg>
  );
}

function FigFold() {
  return (
    <svg viewBox="0 0 200 160" className="fig-svg">
      {[-46, -23, 0, 23, 46].map((y) => <path key={y} className="flow" d={`M18 ${80 + y} C 70 ${80 + y}, 80 80, 116 80`} />)}
      <polygon points={slab(14, -14, 30, 30, 18)} className="hi fill" />
      <polygon points={[iso(14, 16, 18), iso(44, 16, 18), iso(44, 16, -6), iso(14, 16, -6)].join(" ")} className="fill" />
      <polygon points={[iso(44, -14, 18), iso(44, 16, 18), iso(44, 16, -6), iso(44, -14, -6)].join(" ")} className="fill" />
    </svg>
  );
}

function FigDecide() {
  return (
    <svg viewBox="0 0 200 160" className="fig-svg">
      {[0, 1, 2].map((i) => <polygon key={i} points={slab(-40 + i * 34, -40 + i * 34, 26, 26, 0)} className={i === 1 ? "hi fill" : "fill"} />)}
      <polyline points={`${iso(-3, 4, 4)} ${iso(5, 10, 4)} ${iso(18, -4, 4)}`} className="ok" />
    </svg>
  );
}
