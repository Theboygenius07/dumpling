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
        <p>A workspace holds what your team makes and collects: the product’s name, test scripts, the people invited and their roles, testers’ notes, the cases and tickets built from them, and a log of every decision a person made. It’s stored in Dumpling’s Postgres database.</p>
        <p>Feedback sent through the in-app widget or the intake API includes what the person writes, any name or email they choose to give, the page they were on, any error messages the page reported, and their browser and device.</p>

        <h2>Who else handles it</h2>
        <ul>
          <li><b>OpenAI.</b> On paid plans that include AI, and in the public demo, the text of notes (including a note while a tester is still writing it, for the live preview) and the cases built from them is sent to OpenAI’s API to be read: to fold duplicates, draft tickets and suggest follow-up questions. This stops when a team’s monthly allowance of AI-read notes runs out. On the free plan, nothing is sent: notes are read with plain rules on Dumpling’s own server.</li>
          <li><b>Stripe.</b> Payments are handled by Stripe. Dumpling never sees or stores card numbers. We keep your team’s Stripe customer and subscription references, its plan and its billing email.</li>
          <li><b>Resend.</b> Invitations, password resets and welcome emails are sent through Resend, which receives the address and the message.</li>
          <li><b>GitHub and Jira.</b> Only if your team connects them: tickets you choose to send go there. The access token is stored encrypted.</li>
        </ul>

        <h2>Cookies</h2>
        <p>Dumpling sets 2 cookies, both needed for it to work:</p>
        <ul>
          <li><b>dumpling_session</b> keeps you signed in. It lasts 30 days and can’t be read by scripts on the page.</li>
          <li><b>dumpling_ws</b> remembers which workspace you were last in, for up to a year.</li>
        </ul>
        <p>There are no advertising trackers and no analytics scripts. Your browser also keeps 4 small settings on your device: light or dark, which sample tester you’re acting as in the demo, whether you’ve hidden the Get started list, and a plan you picked on the pricing page until you finish signing up. The site’s typefaces are served by Dumpling itself, so no font is fetched from anyone else.</p>

        <h2>How long it’s kept</h2>
        <p>Sessions end after 30 days, or straight away when you sign out. Password reset links work for 1 hour. Everything else is kept until it’s deleted.</p>

        <h2>Removing it</h2>
        <p>You can delete your account from Settings, then Account. That removes your sign-in, your sessions and your place in every workspace. Notes you wrote as a tester belong to the workspace you tested for and stay with it: ask that team, or email <a href={contactHref()}>{CONTACT_EMAIL}</a>, to have them removed. We’ll also delete a whole team’s data on request from one of its admins.</p>

        <h2>Changes</h2>
        <p>If this page changes in a way that matters, we’ll update the date above.</p>
        </article>
      </Band>
    </SitePage>
  );
}
