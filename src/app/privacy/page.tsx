"use client";
import { Band, Kicker, SitePage } from "../SiteChrome";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";

export default function PrivacyPage() {
  return (
    <SitePage>
      <Band className="legal-band" label="Privacy">
        <div className="legal-side"><Kicker n="§">Privacy</Kicker></div>
        <article className="legal">
        <h1>Privacy</h1>
        <p className="legal-date">Last updated 8 December 2026</p>
        <p className="legal-lead">Dumpling helps teams run user acceptance testing. This page says what Dumpling stores, where it goes, and how to remove it. Questions go to <a href={contactHref()}>{CONTACT_EMAIL}</a>.</p>

        <h2>Your account</h2>
        <p>To make an account we keep your email address and your name. Your password is never stored: we keep a salted scrypt hash of it, which can check a password but can’t be turned back into one.</p>

        <h2>What your team puts in</h2>
        <p>Each product a team tests holds what the team makes and collects: the product’s name and description, test scripts, the people invited and their roles, testers’ notes and answers, the cases and tickets built from them, release sign-offs, and a log of every decision a person made. It’s stored in Dumpling’s database.</p>
        <p>When a tester sends a note in Dumpling, we keep their words, the step it’s about, and the browser, system and device they tested on, read from their browser.</p>

        <h2>Feedback from your app</h2>
        <p>A team can add Dumpling’s feedback button to its own app. When someone presses Send, it sends:</p>
        <ul>
          <li>what they wrote, whether it’s a problem, an idea or praise, and their name if they choose to give it. The button has no email field.</li>
          <li>the page they were on, without the part after a “?”, which often holds private codes, and their browser and device.</li>
          <li>unless they untick it, what the app logged recently: up to 50 console errors and warnings, and up to 30 failed network requests, each with its method, address (again without the part after a “?”), status and timing.</li>
          <li>a screenshot of the visible page, only if they add one. They can mark it up and black out parts before sending.</li>
          <li>a replay of the last minute of their visit, only if the app’s team has turned replays on and they leave it ticked. Every input is masked, so nothing they type is recorded, and canvases are left out.</li>
        </ul>
        <p>Nothing leaves the page until they press Send. Screenshots, logs and replays are kept with the note, and only people in that product can open them.</p>
        <p>A team’s own server can also send notes through the intake API, with a name and an email address if it has them.</p>

        <h2>Other places feedback comes from</h2>
        <p>If a team connects them, Intercom, Zendesk, Slack, Typeform, forwarded email, a CSV file or any webhook can send Dumpling notes. We keep the words of each message and, where the tool sends them, the sender’s name, their email address and a link back to the original. For each source we also keep the last message it sent, to help a manager match its fields.</p>

        <h2>Who else handles it</h2>
        <ul>
          <li><b>OpenAI.</b> On paid plans that include AI, and in the public demo, the text of notes and answers (including a note while a tester is still writing it, for the live preview) is sent to OpenAI’s API to be read, with the step it’s about, the page it came from, the last few error messages and the tester’s browser and device. So are the cases built from them. This is how duplicates are folded, tickets drafted and follow-up questions suggested. It stops when a team’s monthly allowance of AI-read notes runs out. Screenshots, full logs and replays are never sent. On the free plan, nothing is sent: notes are read with plain rules on Dumpling’s own server.</li>
          <li><b>Stripe.</b> Payments are handled by Stripe. Dumpling never sees or stores card numbers. We keep your team’s Stripe customer and subscription references, its plan and its billing email.</li>
          <li><b>Resend.</b> Invitations, password resets, requests to join a team and welcome emails are sent through Resend, which receives the address and the message. If a team forwards email to Dumpling through Resend, we fetch each message from Resend to read it.</li>
          <li><b>GitHub, Jira, Linear and Azure DevOps.</b> Only if your team connects one. Each ticket a person chooses to send goes there: its steps and severity, the words and names of the testers who saw it, their browser, system and device, their answers, and links to any screenshots, logs and replays, which open only for people signed in to Dumpling. Dumpling also asks the tracker where those issues are, so word of a fix comes back. The access token is stored encrypted.</li>
          <li><b>Slack.</b> Only if your team connects it. Short messages about new tickets, fixes, retests and sign-offs go to the channel the team chose. If Slack is also a source of notes, we read the messages it sends us and ask Slack for each author’s name and email address.</li>
          <li><b>Intercom, Zendesk and Typeform.</b> Only if your team connects them. They send Dumpling the conversations, tickets or form answers the team chose, as described above. Dumpling doesn’t send them anything.</li>
        </ul>

        <h2>Cookies</h2>
        <p>Dumpling sets 2 cookies, both needed for it to work:</p>
        <ul>
          <li><b>dumpling_session</b> keeps you signed in. It lasts 30 days, or 1 day in the demo, and can’t be read by scripts on the page.</li>
          <li><b>dumpling_ws</b> remembers which product you were last in, for up to a year.</li>
        </ul>
        <p>There are no advertising trackers and no analytics scripts. Your browser also keeps a few small settings on your device, which are never sent to us: light or dark; in the demo, which sample tester you’re viewing as; whether you’ve hidden the Get started list; a note you’ve started writing as a tester, until you send it; a plan you picked on the pricing page, until you finish signing up; where you are in setting up a new product, for up to a day; and how you last arranged the review board, until you close the tab. The site’s typefaces, and the tools the feedback button uses for screenshots and replays, are served by Dumpling itself, so nothing is fetched from anyone else.</p>

        <h2>How long it’s kept</h2>
        <p>Sessions end after 30 days, or straight away when you sign out. Password reset links work for 1 hour. A copy of the demo, and the guest sign-in that came with it, are deleted after 2 days. Everything else is kept until it’s deleted.</p>

        <h2>Removing it</h2>
        <p>A product’s managers can delete it from Settings, then General. That deletes everything in it for everyone: notes, tickets, screenshots, logs, replays, test runs, sign-offs and connections. Tickets already sent to a tracker stay there.</p>
        <p>You can delete your account from Settings, then Account. That removes your sign-in, your sessions and your place in every product, and deletes any product only you were in. Notes you wrote as a tester belong to the product you tested and stay with it: ask that team, or email <a href={contactHref()}>{CONTACT_EMAIL}</a>, to have them removed. We’ll also delete a whole team’s data on request from one of its admins.</p>

        <h2>Changes</h2>
        <p>If this page changes in a way that matters, we’ll update the date above.</p>
        </article>
      </Band>
    </SitePage>
  );
}
