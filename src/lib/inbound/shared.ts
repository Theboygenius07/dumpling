// What the Connect page and the server both need: no Node imports, so the
// browser can use it. Names, setup text, the CSV reader.

import type { SourceKind } from "../types";

export const FIELDS = ["text", "name", "email", "kind", "page", "rating", "url", "externalId", "at"] as const;
export type Field = (typeof FIELDS)[number];
export const FIELD_LABEL: Record<Field, string> = {
  text: "Note text",
  name: "Name",
  email: "Email",
  kind: "Kind",
  page: "Page",
  rating: "Rating",
  url: "Link back",
  externalId: "Their id",
  at: "Sent at",
};

/** The config keys a manager may set per kind. Anything else is ignored. */
export const CONFIG_KEYS: Partial<Record<SourceKind, string[]>> = {
  webhook: FIELDS.map((f) => `map.${f}`),
  slack: ["channel", "reactions"],
  intercom: ["when", "tag"],
  typeform: ["textRef", "emailRef", "nameRef", "ratingRef"],
};

/** The write-only secrets a manager may paste per kind. */
export const SECRET_KEYS: Partial<Record<SourceKind, string[]>> = {
  webhook: ["signing"],
  email: ["signing", "basic", "apiKey"],
  slack: ["signing", "token"],
  intercom: ["signing"],
  zendesk: ["signing", "basic"],
  typeform: ["signing"],
};

export const DEFAULT_NAME: Record<SourceKind, string> = {
  widget: "Feedback button",
  api: "Intake API",
  chalk: "chalk · Report a problem",
  webhook: "Webhook",
  email: "Email",
  slack: "Slack",
  intercom: "Intercom",
  zendesk: "Zendesk",
  typeform: "Typeform",
  csv: "CSV import",
};

export function slackManifest(url: string, product: string) {
  return `display_information:
  name: Dumpling
  description: Sends feedback about ${product} from Slack to Dumpling
features:
  bot_user:
    display_name: Dumpling
    always_online: false
oauth_config:
  scopes:
    bot:
      - channels:history
      - groups:history
      - reactions:read
      - users:read
      - users:read.email
settings:
  event_subscriptions:
    request_url: ${url}
    bot_events:
      - message.channels
      - message.groups
      - reaction_added
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
`;
}

/** Pasted into a Zendesk trigger's "Notify webhook" action, with the request format set to JSON. */
export const ZENDESK_BODY = `{
  "id": "{{ticket.id}}",
  "subject": "{{ticket.title}}",
  "description": "{{ticket.description}}",
  "url": "{{ticket.link}}",
  "requester_name": "{{ticket.requester.name}}",
  "requester_email": "{{ticket.requester.email}}",
  "tags": "{{ticket.tags}}"
}`;

// ---------- CSV ----------

/** RFC 4180, plus what spreadsheets really export: a BOM, CRLF, semicolons or tabs. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const first = text.slice(0, text.indexOf("\n") > -1 ? text.indexOf("\n") : undefined);
  const count = (c: string) => first.split(c).length - 1;
  const delim = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const HINTS: Partial<Record<Field, RegExp>> = {
  text: /^(text|feedback|message|comment|comments|description|body|note|notes|review|content|issue|problem|what happened)/i,
  name: /^(name|full name|user|customer|author|reviewer|reporter)/i,
  email: /e-?mail/i,
  kind: /^(kind|type|category)/i,
  page: /^(page|path|screen)/i,
  rating: /^(rating|score|stars|nps)/i,
  url: /^(url|link)/i,
  externalId: /^(id|ticket|ticket id|ref|reference)$/i,
  at: /^(date|time|created|submitted|timestamp|at)/i,
};

/** Which column is which, guessed from the header row. Each column is used once. */
export function guessColumns(headers: string[], sample: string[][] = []): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  const taken = new Set<number>();
  for (const f of FIELDS) {
    const re = HINTS[f];
    if (!re) continue;
    const i = headers.findIndex((h, j) => !taken.has(j) && re.test(h.trim()));
    if (i > -1) { out[f] = i; taken.add(i); }
  }
  // No obvious text column: the free column with the most words in it.
  if (out.text == null && headers.length) {
    const free = headers.map((_, j) => j).filter((j) => !taken.has(j));
    const words = (j: number) => sample.reduce((n, r) => n + (r[j] ?? "").length, 0);
    if (free.length) out.text = free.sort((a, b) => words(b) - words(a))[0];
  }
  return out;
}

export const MAX_CSV_ROWS = 2000;
export const CSV_BATCH = 50;
