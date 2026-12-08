// Dumpling's whole document model. The AI only ever writes `Analysis`, `Link`
// and drafts; every status change comes from a person's `Decision`.

export type Env = { browser: string; os: string; device: string };

export type Tester = { id: string; name: string; env: Env; userId?: string };

export type Step = { id: string; n: number; action: string; expected: string };

export type Script = { id: string; title: string; area: string; steps: Step[] };

export type Verdict = "worked" | "failed" | "off" | "idea";

export type Kind = "bug" | "idea" | "question" | "praise" | "unclear";

export type Severity = "blocker" | "major" | "minor" | "cosmetic";

/** What the model read in one report. Never a status: a proposal. */
export type Analysis = {
  kind: Kind;
  kindConfidence: number; // 0..1
  kindWhy: string;
  summary: string; // the tester's point, restated plainly
  actual: string;
  expected: string;
  evidence: "strong" | "some" | "thin";
  missing: string[]; // what a developer would still need
  question: string; // a kind follow-up when evidence is thin, else ""
  options: string[]; // one-tap answers for that question
  severity: Severity;
  severityWhy: string;
  facts: string[]; // short, atomic facts, used to show what each witness adds
  by: "model" | "rules";
};

export type Attachment = {
  id: string; // media id: db().get("media", id)
  kind: "screenshot" | "console" | "network" | "replay";
  bytes: number;
  at: string;
  /** e.g. "3 errors", "42s", "1280×800" */
  label?: string;
};

export type Message = {
  id: string;
  at: string;
  from: "dumpling" | "manager" | "tester";
  text: string;
  question?: boolean; // the tester is asked something
  options?: string[];
  answered?: boolean;
  /** Set when the question asks them to check a fixed ticket again: that ticket's id. */
  retest?: string;
};

export type FeedbackStatus =
  | "new" // waiting for a person
  | "asked" // a question is with the tester
  | "ticketed" // part of a ticket
  | "idea" // in the ideas backlog
  | "answered" // a question or a not-a-bug, answered kindly
  | "thanked"; // praise, passed on

export type Feedback = {
  id: string;
  testerId: string;
  scriptId: string | null;
  stepId: string | null;
  verdict: Verdict;
  text: string;
  at: string;
  source: "tester" | "chalk-report" | "app";
  origin?: {
    sourceId: string;
    page?: string | null;
    rating?: number | null;
    errors?: string[];
    /** Where it came from when it isn't our widget: "intercom", "zendesk", "slack", "email", "webhook"... */
    provider?: string;
    /** The other tool's own id for it, so a resend never makes a second note. */
    externalId?: string;
    /** A link back to it in the other tool. */
    url?: string;
  };
  /** Screenshots, console and network logs, replays. The bytes live in the "media" collection. */
  attachments?: Attachment[];
  sameAs: string | null; // the tester themselves said "same as this one"
  notSame?: string[]; // ...or "mine's different"
  analysis: Analysis | null;
  embedding?: number[];
  status: FeedbackStatus;
  groupId: string | null;
  ticketId: string | null;
  messages: Message[];
};

/** A model-proposed "these two are the same", with its working. */
export type Link = {
  a: string;
  b: string;
  score: number; // combined 0..1
  textScore: number; // embedding cosine, rescaled
  sameStep: boolean;
  testerSaid: boolean; // a tester confirmed it themselves
  verdict: "same" | "related" | "different" | "unsure";
  same: string[]; // reasons they match
  differ: string[]; // reasons they might not
  by: "model" | "rules";
  human?: "same" | "different"; // a manager's call, which always wins
};

/** A group is a proposal until a person creates a ticket or files it. */
export type Group = {
  id: string;
  title: string;
  memberIds: string[];
  status: "open" | "ticketed" | "idea" | "closed";
  createdBy: "dumpling" | "manager";
  ticketId: string | null;
  draft: (TicketDraft & { credits: Record<string, string>; by: "model" | "rules" }) | null;
};

export type TicketDraft = {
  title: string;
  severity: Severity;
  severityWhy: string;
  steps: string[];
  expected: string;
  actual: string;
  notes: string;
};

export type Ticket = TicketDraft & {
  id: string; // CH-101
  groupId: string;
  witnessIds: string[];
  createdAt: string;
  approvedBy: string;
  draftedBy: "model" | "rules";
  edited: string[]; // which fields the manager changed from the draft
  /** fixed: the developer says so. verified: the people who saw it say it's gone. reopened: one of them still sees it. */
  status: "open" | "in-progress" | "fixed" | "verified" | "reopened";
  pushed?: Partial<Record<Tracker, Pushed>>;
  /** Asked of each witness once the ticket is fixed. Keyed by tester id. */
  retest?: { askedAt: string; results: Record<string, { at: string; ok: boolean; note?: string }> };
  /** Status changes, from people here or from the tracker. */
  history?: { at: string; by: string; from: Ticket["status"]; to: Ticket["status"]; via?: Tracker | "dumpling" }[];
};

export type Tracker = "github" | "jira" | "linear" | "azure";
export type Pushed = { url: string; ref: string; state?: string; syncedAt?: string };

export type Decision = {
  id: string;
  at: string;
  by: string;
  action:
    | "create-ticket"
    | "split"
    | "join"
    | "file-idea"
    | "set-kind"
    | "ask"
    | "answer"
    | "thank"
    | "reopen"
    | "retest"
    | "sign-off";
  target: string; // group or feedback id
  aiSaid: string;
  humanSaid: string;
  overruled: boolean;
};

/** Somewhere feedback comes from besides scripted testing: an app's widget, an API, chalk's own reports. */
export type SourceKind = "widget" | "api" | "chalk" | "webhook" | "email" | "slack" | "intercom" | "zendesk" | "typeform" | "csv";
export type Source = {
  id: string;
  name: string;
  kind: SourceKind;
  key: string;
  createdAt: string;
  count: number;
  lastAt: string | null;
  /** Per-kind settings, e.g. a webhook's field mapping or the Slack channel. No secrets. */
  config?: Record<string, string>;
  /** A signing secret from the other tool, sealed with lib/secrets. Never sent to the browser. */
  secret?: string;
  paused?: boolean;
};

/** "Can we release?", answered by a named person, with the evidence it was answered on. */
export type Signoff = {
  id: string;
  at: string;
  by: string; // user id
  name: string; // their name at the time
  decision: "go" | "go-with-risks" | "no-go";
  note: string;
  snapshot: Record<string, unknown>; // the readiness numbers when they decided
};

/** One cycle of one product's workspace. Dumpling is product-agnostic: chalk is just the first workspace. */
export type Cycle = { id: string; name: string; product: string; productAbout?: string; ticketPrefix?: string; productUrl: string; startedAt: string; endsAt: string };

export type Store = {
  cycle: Cycle;
  testers: Tester[];
  scripts: Script[];
  feedback: Feedback[];
  links: Link[];
  groups: Group[];
  tickets: Ticket[];
  decisions: Decision[];
  nextTicket: number;
  manager: string;
  sources?: Source[];
  signoffs?: Signoff[];
};
