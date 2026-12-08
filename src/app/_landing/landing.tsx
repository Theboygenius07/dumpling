import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PLANS } from "@/lib/plans";
import { Cta } from "./client";
import { Bloom, Initials, Last, Paint, Shot, art, planPics } from "./parts";
import { Plans } from "./plans";
import { Retest, Signoff, Spots, type Spot } from "./scenes";
import { SmoothScroll } from "./smooth";
import { Vine } from "./vine";

// The home page. The product is the largest thing in every frame, with a painting
// around it. One painted vine grows down the margin as you scroll, and where it
// reaches a frame its flowers open. The screenshots carry numbered spots to press,
// and the retest and the sign-off can be played. Every price comes from
// src/lib/plans.ts.

type Tint = "celadon" | "sky" | "blossom" | "sun";
type Side = "l" | "r";

/** A step's number in its colour, its name, its title, then its words beside or under it. */
function Head({ id, n, t, label, title, centre = false, children }: { id: string; n: string; t: Tint; label: string; title: string; centre?: boolean; children: React.ReactNode }) {
  return (
    <header className={centre ? "lp-head is-centre" : "lp-head"}>
      <div>
        <p className="lp-label lp-step-n"><b className="lp-tag" data-t={t}>{n}</b>{label}</p>
        <h2 id={id}>{title}</h2>
      </div>
      <div className="lp-head-p">{children}</div>
    </header>
  );
}

/** A painted frame: a soft wash with leaves in 2 corners, the flowers where the vine arrives,
    and the product large in the middle. */
function Frame({ t, side, bloom, className = "", children }: { t: Tint; side: Side; bloom: 1 | 2 | 3; className?: string; children: React.ReactNode }) {
  return (
    <div className={`lp-frame ${className}`} data-side={side}>
      <div className="lp-panel" data-t={t}>
        <div className="lp-art" aria-hidden>
          <Paint className="lp-paint" name={`wash-${t}`} w={1200} h={800} sizes="(max-width: 860px) 100vw, 1120px" />
          <Paint className="lp-leaf is-near" name="leaves-a" w={340} h={340} sizes="(max-width: 860px) 170px, 300px" />
          <Paint className="lp-leaf is-far" name="leaves-b" w={340} h={340} sizes="(max-width: 860px) 170px, 300px" />
        </div>
        <div className="lp-panel-in">{children}</div>
      </div>
      <Bloom n={bloom} side={side} />
    </div>
  );
}

// The first screenshot shows in the reader's theme. Light loads first, at high
// priority; a dark-theme reader gets the dark one fetched as early instead.
const PRELOAD_DARK = `if(document.documentElement.dataset.theme==="dark"){var l=document.createElement("link");l.rel="preload";l.as="image";l.setAttribute("imagesrcset","/home/shots/dark-review-1440.webp 1440w, /home/shots/dark-review-2880.webp 2880w");l.setAttribute("imagesizes","(max-width: 860px) 100vw, 1300px");l.setAttribute("fetchpriority","high");document.head.appendChild(l)}`;

/** A short list: a name, then what it is. */
function Pairs({ intro, items, cols = 4 }: { intro: string; items: [string, string][]; cols?: 2 | 3 | 4 }) {
  return (
    <div className="lp-pairs" data-cols={cols}>
      <p>{intro}</p>
      <ul>{items.map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}</ul>
    </div>
  );
}

const FREE_TESTERS = PLANS.find((p) => p.id === "free")!.testers;

// Where the numbered spots sit on each screenshot, in percent, and what each one is.
const SPOTS: Record<string, Spot[]> = {
  review: [
    { x: 40.9, y: 25.4, w: 29.4, h: 64.4, label: "4 reports, grouped into 1 problem", at: "below" },
    { x: 40.6, y: 20, w: 44.4, h: 4.6, label: "How sure Dumpling is, and why" },
    { x: 72.6, y: 56.8, w: 24.2, h: 8.2, label: "Create ticket: nothing is made until a person clicks" },
  ],
  test: [
    { x: 36.6, y: 25.4, w: 61.4, h: 23.2, label: "Your script, one step at a time" },
    { x: 40.6, y: 61, w: 31.4, h: 19.4, label: "The tester’s own words, no forms" },
    { x: 40.6, y: 84.6, w: 26.6, h: 6.6, label: "Browser, device and step, attached automatically" },
    { x: 72.8, y: 78.2, w: 23.6, h: 18, label: "Others reported something like this. The tester says if it’s the same." },
  ],
  connect: [
    { x: 19.4, y: 25.2, w: 36.6, h: 14, label: "One line of code adds the feedback button" },
    { x: 67, y: 31.6, w: 23.4, h: 41.4, label: "What your users see: a box for their own words" },
    { x: 18.2, y: 85.6, w: 77.4, h: 14.4, label: "Other places feedback can come from" },
  ],
  "review-maybe": [
    { x: 40.9, y: 36.4, w: 29.8, h: 10, label: "Not sure: Dumpling leaves it to you" },
    { x: 42.2, y: 56.2, w: 27.4, h: 31, label: "Its reasons for and against", at: "above" },
    { x: 41.8, y: 88.6, w: 21.4, h: 4.4, label: "Add it to the problem, or ask the tester first" },
  ],
  ticket: [
    { x: 19.6, y: 58.2, w: 37.4, h: 12.8, label: "Steps to reproduce" },
    { x: 20, y: 73, w: 57, h: 26.6, label: "What was expected, and what happened" },
    { x: 79.4, y: 70.6, w: 18.4, h: 13.8, label: "Every tester who saw it, and their browser" },
    { x: 90.4, y: 51.9, w: 6.2, h: 3.4, label: "Mark fixed: the testers who found it are asked to check again" },
  ],
};

export function Landing() {
  return (
    <main className="lp-main">
      <section className="lp-hero" aria-label="Dumpling">
        <div className="lp-wrap">
          <p className="lp-label lp-marker">User acceptance testing</p>
          <h1>Get clear feedback from <span className="lp-nw">every <Initials /> tester</span></h1>
          <p className="lp-lede">Dumpling runs user acceptance testing from the first test to the release decision. Testers report problems in their own words, Dumpling groups the duplicates and drafts the tickets, and your team decides what ships.</p>
          <Cta />
          <p className="lp-note">Free for up to {FREE_TESTERS} testers. No card needed.</p>
        </div>
      </section>

      <section className="lp-product" aria-label="The product">
        <figure className="lp-product-fig">
          <div className="lp-stage">
            {/* a soft wash, deliberately small: only a thin edge of it shows, and the product stays the largest thing painted */}
            <img className="lp-stage-paint" src="/home/paint/hero-wash@1x.webp" width={800} height={514} alt="" decoding="async" />
            {/* inside markup React leaves alone, so it runs once as the page is first parsed and never on the client */}
            <div hidden dangerouslySetInnerHTML={{ __html: `<script>${PRELOAD_DARK}</script>` }} />
            <div className="lp-stage-shot">
              <Spots id="sp-hero" spots={SPOTS.review}><Shot name="review" alt="Dumpling’s review queue" sizes="(max-width: 860px) 100vw, 1300px" eager /></Spots>
            </div>
            <Bloom n={1} side="r" className="lp-stage-bloom" />
          </div>
          <figcaption className="lp-wrap"><span className="lp-label">Fig 1</span>The review queue. 3 testers hit the same bug and described it differently. Dumpling grouped their reports into one problem and drafted the ticket.</figcaption>
        </figure>
      </section>

      <section id="product" className="lp-how" aria-labelledby="product-h">
        <div className="lp-wrap">
          <div className="lp-spot lp-spot-fold" dangerouslySetInnerHTML={art("fold")} />
          <h2 id="product-h">UAT feedback, sorted before it reaches you.</h2>
          <p className="lp-lede">Test feedback usually arrives as a pile: spreadsheets, emails, Slack threads, the same bug reported 5 different ways, and testers who never hear back. Dumpling turns it into one list of problems, each ready to act on.</p>
          <div className="lp-three">
            <div data-t="celadon"><h3>Testers just write.</h3><p>No forms to fill in. Their browser, device and the step they were on are attached automatically, so you rarely have to ask.</p></div>
            <div data-t="sky"><h3>Duplicates are grouped for you.</h3><p>When 5 testers hit the same bug, you review it once, and every one of them is credited.</p></div>
            <div data-t="blossom"><h3>People make the calls.</h3><p>Dumpling suggests, your team decides. Every suggestion shows why it was made, and you can overrule it.</p></div>
          </div>
        </div>
      </section>

      <section id="capture" className="lp-step" aria-labelledby="capture-h">
        <div className="lp-wrap">
          <Head id="capture-h" n="01" t="celadon" label="Test" title="Testers follow your script">
            <p>Write a test script once. Testers work through it step by step, mark what worked, and describe anything that didn’t in their own words. If a report is missing something important, Dumpling asks them one short follow-up question.</p>
          </Head>
          <Frame t="celadon" side="r" bloom={2}><Spots id="sp-test" spots={SPOTS.test}><Shot name="test" alt="A tester working through a script step and writing what went wrong, with Dumpling’s read beside it" sizes="(max-width: 860px) 100vw, 1120px" /></Spots></Frame>
          <Pairs intro="Add the feedback button to your app, and every report can include:" items={[
            ["Screenshot", "captured in one click, with arrows and boxes to point at the problem."],
            ["Console", "the browser’s last 50 warnings and errors."],
            ["Network", "the last 30 failed requests."],
            ["Replay", "a replay of the minute before they reported, with everything they typed hidden. Team plan and up."],
          ]} />
        </div>
      </section>

      <section id="connect" className="lp-step" aria-labelledby="connect-h">
        <div className="lp-wrap">
          <Head id="connect-h" n="02" t="sky" label="Integrations" title="Feedback from real users lands in the same place" centre>
            <p>Paste one line of code to add a feedback button to your web app. It’s free on every plan. Reports from your users join your testers’ reports, so a bug both of them hit is one problem, not two.</p>
          </Head>
          <Frame t="sky" side="l" bloom={3}><Spots id="sp-connect" spots={SPOTS.connect}><Shot name="connect" alt="The feedback button’s one line of code, with the button working in a live preview" sizes="(max-width: 860px) 100vw, 1120px" /></Spots></Frame>
          <Pairs intro="On Team and up, pull in the feedback you already get:" items={[
            ["Webhooks", "from Zapier, Make, n8n or your own code."],
            ["Email", "forward feedback to your Dumpling address."],
            ["Slack", "messages from a channel, or any message marked with an emoji reaction."],
            ["Intercom", "conversations your team tags."],
            ["Zendesk", "tickets picked out by a trigger."],
            ["Typeform", "every form response."],
            ["CSV", "upload feedback you’ve already collected."],
          ]} />
        </div>
      </section>

      <section id="review" className="lp-step" aria-labelledby="review-h">
        <div className="lp-wrap">
          <Head id="review-h" n="03" t="blossom" label="Review" title="Review each problem once">
            <p>Reports of the same bug, written differently, are grouped into one problem, with every tester’s words side by side. Dumpling shows how confident it is and why. You confirm it, split it or overrule it, one problem at a time.</p>
            <p>Nothing is approved in bulk, and every decision is logged, so you can always see who decided what.</p>
          </Head>
          <Frame t="blossom" side="l" bloom={1}><Spots id="sp-maybe" spots={SPOTS["review-maybe"]}><Shot name="review-maybe" alt="A report Dumpling isn’t sure about, with its reasons for and against" sizes="(max-width: 860px) 100vw, 1120px" /></Spots></Frame>
        </div>
      </section>

      <section id="tickets" className="lp-step" aria-labelledby="tickets-h">
        <div className="lp-wrap">
          <Head id="tickets-h" n="04" t="sun" label="Ship" title="Tickets developers can actually fix">
            <p>Each ticket comes with steps to reproduce, what was expected, what happened, every tester’s device and browser, and their exact words. A ticket is only created when a person clicks Create ticket.</p>
            <p>Send tickets to GitHub, Jira, Linear or Azure DevOps, and status syncs both ways: close the issue there and it’s marked fixed here. Two-way sync is on Team and up. On Free, copy tickets into any tracker.</p>
            <ul className="lp-chips" aria-label="Trackers"><li>GitHub</li><li>Jira</li><li>Linear</li><li>Azure DevOps</li></ul>
          </Head>
          <Frame t="sun" side="r" bloom={3} className="is-break"><Spots id="sp-ticket" spots={SPOTS.ticket}><Shot name="ticket" alt="Ticket CH-101 with steps to reproduce, expected and actual, and every tester who saw it" sizes="(max-width: 860px) 100vw, 1120px" /></Spots></Frame>
        </div>
      </section>

      <section id="retests" className="lp-step" aria-labelledby="retests-h">
        <div className="lp-wrap">
          <Head id="retests-h" n="05" t="celadon" label="Retest" title="Fixes are checked by the people who found them" centre>
            <p>When a ticket is marked fixed, every tester who reported it is asked to try again. If anyone says it’s still broken, the ticket reopens, and so does the linked issue in your tracker, with their note attached. Once someone confirms the fix and nobody says otherwise, it’s marked verified.</p>
          </Head>
          <figure className="lp-fig">
            <Frame t="celadon" side="r" bloom={2} className="is-talk"><Retest /></Frame>
            <figcaption><span className="lp-label">Fig 2</span>The retest question and its answer, as a tester sees them.</figcaption>
          </figure>
        </div>
      </section>

      <section id="signoff" className="lp-step lp-moment" aria-labelledby="signoff-h">
        <div className="lp-wrap">
          <Head id="signoff-h" n="06" t="blossom" label="Sign-off" title="Know when you’re ready to release" centre>
            <p>The sign-off page brings together what’s still open, what’s been fixed and retested, and how much of each script has been tested. Dumpling gives a recommendation, and a named person makes the final call. Share the report with your client as a link or a PDF. Included on every plan, Free too.</p>
          </Head>
          <Frame t="blossom" side="l" bloom={1} className="is-sign">
            <div className="lp-spot lp-so-accent" aria-hidden dangerouslySetInnerHTML={art("stamp")} />
            <Signoff read="Not ready"><Shot name="signoff" alt="The sign-off page for chalk beta: Dumpling reads it as Not ready, with 3 blockers open, and lists the open problems" sizes="(max-width: 860px) 100vw, 1120px" /></Signoff>
          </Frame>
        </div>
      </section>

      <section id="insights" className="lp-step" aria-labelledby="insights-h">
        <div className="lp-wrap">
          <header className="lp-head is-centre">
            <div><p className="lp-label">Insights</p><h2 id="insights-h">See how testing is really going.</h2></div>
            <div className="lp-head-p"><p>Which steps cause the most problems, where every report ended up, which testers are still waiting for a reply, and how often your team agreed with Dumpling.</p></div>
          </header>
          <figure className="lp-fig">
            <Frame t="sky" side="l" bloom={3} className="is-crop"><Shot name="insights" alt="Insights across the test cycle" sizes="(max-width: 860px) 100vw, 1120px" /></Frame>
            <figcaption><span className="lp-label">Fig 3</span>Insights for a beta test cycle in the live demo.</figcaption>
          </figure>
        </div>
      </section>

      <section className="lp-who" aria-labelledby="who-h">
        <div className="lp-wrap">
          <h2 id="who-h">Built for teams who ship to someone else.</h2>
          <ul className="lp-three">
            <li data-t="sun"><p><b>Product teams:</b> test every release with real users before it goes live, and keep every report in one place.</p></li>
            <li data-t="celadon"><p><b>Agencies:</b> run UAT with your client’s own staff, then hand them a sign-off report they can read.</p></li>
            <li data-t="sky"><p><b>QA and delivery leads:</b> see what’s open, what’s fixed and what’s verified, without chasing anyone.</p></li>
          </ul>
        </div>
      </section>

      <section id="pricing" className="lp-pricing" aria-labelledby="pricing-h">
        <div className="lp-wrap">
          <p className="lp-label">Pricing</p>
          <h2 id="pricing-h">Unlimited testers on every paid plan.</h2>
          <p className="lp-lede">Start free. Upgrade when you need more products, AI-read notes or integrations. You only pay for the managers who run testing; testers and developers are always included.</p>
          <Plans bloom={<Bloom n={2} side="r" className="lp-plans-bloom" />} pics={planPics()}>
            <Link href="/pricing" className="lp-more lp-pr-more">Compare every plan <ArrowRight size={14} aria-hidden /></Link>
          </Plans>
        </div>
      </section>

      <Last />
      <Vine />
      <SmoothScroll />
    </main>
  );
}
