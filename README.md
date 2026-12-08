# Dumpling

**UAT feedback, neatly folded.**

Testers say what went wrong in their own words. Dumpling folds the same bug, reported five different ways, into one ticket, and asks a kind question when a note is too thin to act on. It keeps every tester posted on what happened to their note. A person decides every step: Dumpling proposes, it never approves.

Dumpling works with any product. The demo workspace is **chalk**, an AI teaching whiteboard. Its test cycle is made up: every tester and every note is invented.

---

## Why

User acceptance testing is where a product meets the people who will use it, and what they say is hard to work with:

- **One bug, many reports.** Different testers, different words, five tickets for one fix.
- **Notes too thin to fix from.** "Weird." "Doesn't work." A developer can't start from that.
- **Ideas get buried.** Suggestions end up in a column nobody plans from.
- **Testers never hear back.** They gave their time and don't know whether it mattered.

## How it works

Dumpling follows one bug all the way through, from the tester who hits it to the developer who fixes it, and back.

| Who | Where | What happens |
|---|---|---|
| **Tester** | Run tests | A guided runner, one step at a time: *It worked · It didn't work · Something felt off · I have an idea*. Testers write in their own words; browser, device and step are attached for them. While they type, Dumpling says back what it understood, shows whether someone already reported it, and asks **one optional question** if the note is thin. |
| **Tester** | My notes | A tracker for every note (Sent → Understood → Reviewed → Outcome) and the conversation about it. Testers see where each note went: a ticket, the ideas backlog, an answer, or a question waiting for them. |
| **UAT manager** | Review | One case at a time. Reports of the same problem are grouped, with Dumpling's read on one line: how sure it is they're one problem, whether there's enough to act on, and how serious it is. Every match shows its reasons, for and against. Doubtful matches sit outside the group as "Not sure — your call". |
| **Developer** | Tickets | One ticket instead of six duplicates: steps to reproduce, expected vs actual, every reporter's setup and exact words, who drafted it, and who approved it. Send it to GitHub or Jira in one click, or copy it. |
| **Product** | Ideas | Non-bug feedback grouped into themes and counted. Everyone who asked is told where their idea went. |
| **Everyone** | Insights | Where testing hurts (problems per script step), where every note went, whether every tester heard back, and **how often the manager agreed with Dumpling**. Every overrule is kept. |
| **Your app** | Connect your app | One script tag adds a feedback button to any web app, and an intake API takes feedback from your server. Notes from real users land in the same queue, grouped with testers' reports. |

## Accounts, workspaces and connections

- **Sign-in and roles.** Email and password (scrypt hashes; sessions are random tokens kept only as hashes, in an HttpOnly cookie). In each workspace a person is a **manager** (reviews, decides, settings), a **tester** (runs tests, sees their own notes) or a **developer** (tickets). The server checks the role on every request; the interface only hides what a role can't use. The very first account manages the workspaces that already exist.
- **The demo.** *Try the chalk demo* signs a visitor in as a guest with a private copy of the chalk workspace, so visitors never see each other's changes.
- **Workspaces.** One per product. Create one from the switcher at the top left with the product name, a few words on what it is (Dumpling reads every note with this in mind), a ticket prefix, and where testers open it. Your choice of workspace is remembered per browser, so two people can work in two workspaces at once.
- **People.** Invite people by email with a role in *Settings › People*. Anyone with an account joins at once; anyone else gets a sign-up link tied to their email. A workspace always keeps at least one manager. A tester's browser, OS and device are attached to every note they send.
- **Test scripts.** Write the steps testers follow, each with what should happen, in *Settings › Test scripts*. Steps that testers have reported on can be reworded but not deleted.
- **Connections.** In *Connect your app*, each workspace can have as many connections as you like (web app, iOS app, support inbox…). Each has its own key, which you can show, copy, rotate (the old key stops working at once) or remove. Feedback is routed to the right workspace by its key alone.
- **GitHub and Jira.** In *Settings › Integrations*, connect a GitHub repository (a fine-grained token with *Issues: read and write*) or a Jira project (site, email, API token). Each connection is tested before it's saved; tokens are encrypted (AES-256-GCM) and never sent to a browser. On a ticket, managers and developers press *Send to …*: GitHub gets an issue labelled `uat` and its severity, Jira a Bug in its own markup. Sending twice returns the issue already made.

## Teams, plans and billing

- **Teams.** A team is the company behind one or more products. It owns the workspaces, the plan and the billing details, and its admins (managers they've promoted) look after billing. Signing up walks a new person through 5 steps: name the team, add the product, write the first test script from a template, invite testers, pick a plan.
- **Plans.** Priced by products, AI-read notes and manager seats. Every paid plan has unlimited testers, and developers are free on every plan. Managers are seats: Free and Team include 3, Business 10, Enterprise unlimited; on Team and Business each extra manager is £15 a month (£12.50 on yearly), billed as a prorated Stripe seat item that follows the team's manager count. Free includes 25 testers and 1 product.
- **Joining by company email.** Anyone can sign up with any address. A team made with a work address can let people at its domain ask to join; a manager approves each request and picks the role and products. Settings › Members shows every person across the team's products, with their role in each product and the manager seats in use.

  | Plan | Price | Testers | Products | AI-read notes a month |
  |---|---|---|---|---|
  | Free | £0 | 25 | 1 | none, plain rules read every note |
  | Team | £69 a month, or £690 a year | 100 | 3 | 1,500 |
  | Business | £249 a month, or £2,490 a year | 500 | 10 | 5,000 |
  | Enterprise | from £599 a month | more than 500 | unlimited | 15,000+ |

  Team adds drafted tickets, GitHub and Jira, and the intake API; Business adds the decision log export. Paid plans start with a 14-day trial.
- **Limits.** Every limit is checked on the server. Going over one returns a 402 with what was hit, and the app opens an upgrade prompt for the next plan up. When the month's AI notes run out, notes are read with plain rules until the month turns, and the app says so.
- **Billing.** Stripe Checkout for upgrades, the Stripe customer portal for cards, invoices and cancelling, and a webhook that keeps the plan in step (trials, failed payments, cancellations). Without Stripe keys, billing runs in a local sandbox, so every flow can be tried: upgrade, trial, cancel, resume, a failed payment and paying it.
- **Accounts.** Forgotten passwords are reset by email (links last 60 minutes). In *Settings › Account* a person can rename themselves, change their password (which signs out every other session), sign out everywhere, or delete their account.
- **Getting around.** ⌘K searches everything (pages, cases, tickets, actions), `?` lists the shortcuts, and G then a letter jumps to a page. Light, dark or follow-the-computer in *Settings › Appearance*.

## A person decides every step

These rules are enforced on the server, not just in the interface:

- **No batch approval.** `POST /api/decide` takes exactly one action on one target. Send it a list and it refuses ("One decision at a time").
- **No auto-creation.** Nothing in the reading-and-grouping pipeline creates a ticket, closes a note, or messages a tester beyond an honest "a person reads every note". Tickets exist only through `create-ticket`, which a person presses.
- **Every judgement can be overruled in one click.** Take a note out of a group, add one Dumpling wasn't sure about, change bug ↔ idea ↔ question ↔ praise, or change the severity. A person's call on a pair survives any later re-reading by the model.
- **Uncertainty is shown honestly.** The number shown always agrees with the words shown: a "probably different" can never carry 90%. Confident matches start folded, doubtful ones start open.
- **Thin evidence gets a kinder answer.** It's labelled "needs a little more", never "rejected", and the next step is one five-second question with tap-to-answer options. Dumpling drafts it; the manager edits it and sends it.

## How the AI is used

| Job | How |
|---|---|
| Read a note | Kind (bug / idea / question / praise), confidence, evidence strength, what's missing, one kind follow-up question, severity with a reason, atomic facts. |
| Find duplicates | Embeddings (`text-embedding-3-small`) and the script step pick candidates. The model then compares each pair and gives reasons both ways. Confidence blends three visible signals: how alike the wording is, whether it's the same step, and the model's reading. |
| Draft | Ticket drafts from every report, with what each tester added; short titles; idea themes; replies to testers. All of them are editable, and nothing is sent or created by the model. |

The model is `gpt-5.6-luna` by default (`OPENAI_MODEL` to change it). **Without an API key everything still works**: plain rules take over and say so.

## Run it locally

Requires Node 20+.

```bash
npm install
cp .env.example .env.local      # add OPENAI_API_KEY (optional)
npm run dev                     # http://localhost:4100
```

Open it and press **Try the chalk demo** (or sign up and start your own workspace). The demo is the chalk beta cycle: 21 notes from six testers, already read and grouped. Then follow one bug through:

1. **Run tests** as Grace: mark steps 1–2 *It worked*, step 3 *It didn't work*, and type what happened.
2. **Review:** add Femi's note to the case, ask Chen a question, and create the ticket.
3. Switch to Chen (bottom left), open **My notes**, and answer the question. His note joins the case.
4. **Tickets** for the developer's view, **Connect your app** to send feedback from the live widget, then **Ideas** and **Insights**.

The demo data is cached (`data/seed-cache.json`), so a reset is instant and needs no API key.

## Host it

Dumpling runs on Vercel, or anywhere Node runs. Set:

| Variable | What it's for |
|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | Postgres for everything: workspaces, accounts, sessions, connections. One `docs` table, created on first use. Without it, a hosted copy keeps data only until the server restarts. |
| `OPENAI_API_KEY` | Reading, comparing and drafting. Optional: plain rules take over without it. |
| `DUMPLING_SECRET` | A long random string: the key that encrypts GitHub and Jira tokens. |
| `NEXT_PUBLIC_DUMPLING_URL` | The public address, shown in the widget and API snippets. |
| `DUMPLING_SIGNUP=invite` | Optional: only invited people can sign up. |
| `APP_URL` | The address people reach Dumpling at, for email links and Stripe's return pages. |
| `STRIPE_SECRET_KEY` | Billing. Then run `npm run stripe:setup https://your-domain/api/stripe/webhook` once: it makes the products, prices, customer portal and webhook. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret the setup script prints for the webhook. |
| `STRIPE_AUTOMATIC_TAX=1` | Optional: Stripe Tax adds VAT at checkout (turn it on in Stripe first). |
| `RESEND_API_KEY`, `MAIL_FROM` | Invitations, password resets and the welcome email. Without them, emails go to the server log and the app shows the link to copy. |
| `DUMPLING_BILLING` | Optional: `off` hides billing; `sandbox` forces the sandbox on a deploy (never with real customers). |

## Connect your app

**Widget.** Add one line before `</body>`. People write in their own words; the page, their browser and the last few JavaScript errors are attached automatically.

```html
<script src="https://YOUR-DUMPLING/widget.js" data-key="dmp_…" data-app="Your app" async></script>
```

It renders inside a Shadow DOM, so your styles and Dumpling's can't clash. It mounts once even if the script is included twice, and exposes `window.Dumpling.open()`.

**API.** For app-store reviews, support tickets, or anything you already collect:

```bash
curl -X POST https://YOUR-DUMPLING/api/intake \
  -H "Authorization: Bearer dmp_…" \
  -H "Content-Type: application/json" \
  -d '{"text": "The share link asks my friend to sign in", "kind": "problem", "name": "Ada", "page": "/board/123"}'
```

`kind` is `problem`, `idea`, `praise` or `question`. The response is the same honest acknowledgement a tester gets.

## Project layout

```
src/lib/
  types.ts         the whole document model: feedback, links, groups, tickets, decisions
  ai.ts            the model calls (read, compare, draft); falls back to rules without a key
  triage.ts        read → embed → link → group: proposals only
  decide.ts        every human decision; one action, one target, nothing else changes state
  auth.ts          accounts, sessions, memberships, invitations
  access.ts        who is asking, in which workspace, and may their role do this
  docs.ts          storage: JSON files, or Postgres when DATABASE_URL is set
  store.ts         a workspace read, changed and written in one transaction
  sources.ts       app connections and their keys
  integrations.ts  GitHub and Jira: test, save, send
  secrets.ts       token encryption
src/app/
  test/  notes/          tester views
  review/  ideas/  insights/   UAT manager views
  tickets/               developer view
  connect/  settings/  workspaces/new/    workspace
  signin/  signup/       accounts
  api/                   route handlers: auth, state, feedback, coach, decide, draft, reply, intake,
                         workspaces, members, people, scripts, sources, integrations, tickets/push, seed
public/widget.js         the drop-in feedback widget
```

Built with Next.js 16, React 19 and TypeScript; OpenAI for reading and drafting. Storage is a small document store (`src/lib/docs.ts`): JSON files under `data/` on one machine, or one Postgres table when `DATABASE_URL` is set. Every write runs in a transaction (row locks in Postgres), so two decisions can never overwrite each other.

## Status

A working prototype built for the AI Studio Hackathon's "UAT, Untangled" challenge.

Not built yet:
- hearing back from GitHub or Jira (closing an issue doesn't yet tell the testers).
