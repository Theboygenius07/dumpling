import { after } from "next/server";
import { IMPL, NAMES, integrations } from "../integrations";
import { notify, type Moment } from "../notify";
import { now, uid } from "../store";
import { stamp } from "../triage";
import type { Feedback, Store, Ticket, Tracker } from "../types";

// A ticket's life after it's made: in progress, fixed, then checked again by
// the people who saw it. Every change is written to the ticket's history. What
// has to reach the outside world (a tracker comment, a reopen, a chat message)
// is returned as effects and run after the workspace is saved, never inside the lock.

export type Status = Ticket["status"];
export type Effect =
  | { kind: "notify"; moment: Moment }
  | { kind: "comment"; ticketId: string; text: string; reopen: boolean; skip?: Tracker };

export const STATUS_WORDS: Record<Status, string> = { open: "Open", "in-progress": "In progress", fixed: "Fixed", verified: "Verified", reopened: "Reopened" };
export const OPTIONS = ["Fixed for me", "Still broken"];

const first = (s: Store, f: Feedback) => s.testers.find((t) => t.id === f.testerId)?.name.split(" ")[0] ?? "there";
const name = (s: Store, testerId: string) => s.testers.find((t) => t.id === testerId)?.name ?? "a tester";
const say = (f: Feedback, text: string, from: "dumpling", extra: Partial<Feedback["messages"][number]> = {}) =>
  f.messages.push({ id: uid("m"), at: now(), from, text, ...extra });

/** The witnesses who can be asked: one note per person, and only people with an account. */
export function askable(s: Store, t: Ticket) {
  const seen = new Set<string>();
  const ask: Feedback[] = [];
  let cannot = 0;
  for (const id of t.witnessIds) {
    const f = s.feedback.find((x) => x.id === id);
    if (!f || seen.has(f.testerId)) continue;
    seen.add(f.testerId);
    // People who tested in Dumpling can be asked here. Notes from an app's widget or a connected tool can't.
    if (f.source === "tester") ask.push(f);
    else cannot++;
  }
  return { ask, cannot };
}

/** Close any retest question still open on this ticket, with a word about why. */
function withdraw(s: Store, t: Ticket, why: string) {
  for (const f of s.feedback) {
    const q = f.messages.find((m) => m.retest === t.id && m.question && !m.answered);
    if (!q) continue;
    q.answered = true;
    say(f, why, "dumpling");
  }
}

/**
 * Moves a ticket and does what the move means. `by` is a person's name or a
 * tracker's; `via` says where the change came from. Returns null when the
 * ticket is already there.
 */
export function setStatus(s: Store, t: Ticket, to: Status, by: string, via: Tracker | "dumpling", detail: { who?: string; note?: string } = {}): Effect[] | null {
  if (t.status === to) return null;
  const from = t.status;
  t.status = to;
  t.history = [...(t.history ?? []), { at: now(), by, from, to, via }];
  const fx: Effect[] = [];
  if (to === "fixed") {
    // A new fix is a new round: earlier answers were about the old one.
    withdraw(s, t, `No need to check ticket ${t.id} from before: there’s a newer fix, and you’ll find the question below.`);
    const { ask } = askable(s, t);
    t.retest = { askedAt: now(), results: {} };
    // Asked by Dumpling itself: whoever marked it fixed didn't write this message.
    for (const f of ask) {
      say(f, `Hi ${first(s, f)}, ticket ${t.id}, “${t.title}”, has been fixed. Can you check it again, the way you found it?`, "dumpling", { question: true, options: OPTIONS, retest: t.id });
    }
    fx.push({ kind: "notify", moment: { kind: "fixed", ticketId: t.id, title: t.title, asked: ask.length } });
  }
  if (to === "verified") {
    const yes = Object.values(t.retest?.results ?? {}).filter((r) => r.ok).length;
    fx.push({ kind: "notify", moment: { kind: "verified", ticketId: t.id, title: t.title, by: yes, who: by } });
    if (via === "dumpling") fx.push({ kind: "comment", ticketId: t.id, text: yes ? `Verified by ${yes} ${yes === 1 ? "tester" : "testers"} in Dumpling.` : `Verified in Dumpling by ${by}.`, reopen: false });
  }
  if (to === "reopened") {
    withdraw(s, t, `Update on ticket ${t.id}: it’s back with the team, so there’s nothing to check yet. We’ll ask again after the next fix.`);
    const how = detail.who ? "tester" : via === "dumpling" ? "manager" : "tracker";
    fx.push({ kind: "notify", moment: { kind: "reopened", ticketId: t.id, title: t.title, who: detail.who ?? by, note: detail.note, how } });
    if (via === "dumpling" || detail.who) {
      fx.push({ kind: "comment", ticketId: t.id, text: detail.who ? `Still broken for ${detail.who} in Dumpling${detail.note ? `: “${detail.note}”` : "."}` : `Reopened in Dumpling by ${by}.`, reopen: true, skip: via === "dumpling" ? undefined : via });
    }
  }
  return fx;
}

/** A tester answers "can you check it again?". One "still broken" reopens it; a confirmation with none against verifies it. */
export function retestAnswer(s: Store, f: Feedback, ok: boolean, note: string): Effect[] {
  const q = [...f.messages].reverse().find((m) => m.retest && m.question && !m.answered);
  if (!q) throw new RetestError("There’s nothing to check on this note now.");
  const t = s.tickets.find((x) => x.id === q.retest);
  if (!t) throw new RetestError("That ticket isn’t here any more.");
  q.answered = true;
  const clean = note.trim().slice(0, 500);
  f.messages.push({ id: uid("m"), at: now(), from: "tester", text: [ok ? OPTIONS[0] : OPTIONS[1], clean].filter(Boolean).join(". "), retest: t.id });
  t.retest = t.retest ?? { askedAt: q.at, results: {} };
  t.retest.results[f.testerId] = { at: now(), ok, ...(clean ? { note: clean } : {}) };
  const who = name(s, f.testerId);
  let fx: Effect[] | null = null;
  if (!ok && (t.status === "fixed" || t.status === "verified")) {
    fx = setStatus(s, t, "reopened", who, "dumpling", { who, note: clean });
    stamp(s, { action: "retest", target: t.id, aiSaid: "", humanSaid: `still broken for ${who}`, overruled: false });
  } else if (ok && t.status === "fixed" && !Object.values(t.retest.results).some((r) => !r.ok)) {
    fx = setStatus(s, t, "verified", who, "dumpling");
    stamp(s, { action: "retest", target: t.id, aiSaid: "", humanSaid: `confirmed fixed by ${who}`, overruled: false });
  }
  say(f, ok ? `Thanks, ${first(s, f)}. That’s ticket ${t.id} confirmed fixed.` : `Thanks, ${first(s, f)}. Ticket ${t.id} is back with the team, with your note.`, "dumpling");
  return fx ?? [];
}

export class RetestError extends Error {}

/** Run what a change means outside: chat messages, and comments or reopens on the linked issues. Never throws. */
export async function runEffects(ws: string, s: Store, fx: Effect[]): Promise<void> {
  if (!fx.length) return;
  const cfgs = fx.some((e) => e.kind === "comment") ? await integrations(ws).catch(() => ({})) : {};
  for (const e of fx) {
    if (e.kind === "notify") { await notify(ws, e.moment); continue; }
    const t = s.tickets.find((x) => x.id === e.ticketId);
    for (const [target, p] of Object.entries(t?.pushed ?? {}) as [Tracker, NonNullable<Ticket["pushed"]>[Tracker]][]) {
      const cfg = (cfgs as Record<string, unknown>)[target];
      if (!p || !cfg || target === e.skip) continue;
      try {
        await IMPL[target].comment(cfg as never, p.ref, e.text);
        if (e.reopen) {
          const r = await IMPL[target].state(cfg as never, p.ref).catch(() => null);
          if (!r || r.cat === "done" || r.cat === "wontdo") await IMPL[target].reopen(cfg as never, p.ref);
        }
      } catch (err) {
        console.error(`[dumpling] ${NAMES[target]} update for ${e.ticketId} failed:`, (err as Error).message);
      }
    }
  }
}

/** Run the effects once the response has gone. Outside a request they simply run. */
export function runLater(ws: string, s: Store, fx: Effect[]) {
  if (!fx.length) return;
  const run = () => runEffects(ws, s, fx);
  try {
    after(run);
  } catch {
    void run();
  }
}
