"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { Check, Github, RotateCcw } from "lucide-react";

// The home page's 3 things to play with: numbered spots on a screenshot, the
// retest of ticket CH-101 with its 3 testers, and the sign-off report you can stamp.
// Nothing moves on its own. Every listener outside a component is added only
// while something is open, and nothing here reads layout while the page scrolls.

/* ---------- numbered spots on a screenshot ---------- */

/** A region of a screenshot, in percent of its width and height, and what it is in plain words. */
export type Spot = { x: number; y: number; w: number; h: number; label: string; at?: "above" | "below" };

/** The screenshot with its numbered spots. Hover or press a number to outline its
    region and read its label; Escape, or a press anywhere else, closes it. */
export function Spots({ id, spots, children }: { id: string; spots: Spot[]; children: React.ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = hover ?? open;

  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      box.current?.querySelector<HTMLButtonElement>(`[data-n="${open}"]`)?.focus();
      setOpen(null);
    };
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down); };
  }, [open]);

  return (
    <div ref={box} className="lp-spots" data-shown={shown === null ? undefined : ""}>
      {children}
      {spots.map((s, i) => {
        const on = shown === i;
        // the label sits under its region, or over it near the foot; it leans away from the nearer edge
        const below = s.at ? s.at === "below" : s.y + s.h < 88;
        const tip: React.CSSProperties = {
          ...(below ? { top: `calc(${s.y + s.h}% + 10px)` } : { bottom: `calc(${100 - s.y}% + 10px)` }),
          ...(s.x + s.w / 2 < 55 ? { left: `${s.x}%` } : { right: `${100 - s.x - s.w}%` }),
        };
        return (
          <Fragment key={i}>
            <span className="lp-spot-area" data-on={on ? "" : undefined} style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%` }} aria-hidden />
            <button
              type="button"
              className="lp-spot-pin"
              data-n={i}
              data-on={on ? "" : undefined}
              style={{ left: `${s.x}%`, top: `${s.y}%` }}
              aria-label={`${i + 1}: ${s.label}`}
              aria-expanded={on}
              aria-controls={`${id}-${i}`}
              onClick={() => setOpen(open === i ? null : i)}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") setHover(i); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }}
            >
              {i + 1}
            </button>
            <span id={`${id}-${i}`} className="lp-spot-tip" data-on={on ? "" : undefined} style={tip} aria-hidden={!on}>
              <b>{i + 1}</b>{s.label}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}

/* ---------- 05: the retest, played ----------
   Ticket CH-101 has just been marked fixed in GitHub, and the 3 testers who hit
   it are asked to check again. The visitor answers for each of them. The rules
   are the app's own (src/lib/trackers/status.ts): one "Still broken" reopens the
   ticket and its GitHub issue, with the tester's note; a "Fixed for me" with
   none against marks it verified. The words are the app's own too. */

const TICKET = { id: "CH-101", title: "The board never finished drawing after about 3 minutes", issue: "#38" };
const TESTERS = [
  { id: "bayo", name: "Bayo Adeyemi", first: "Bayo", ini: "BA", bg: "#2F9E6A", note: "Pressed Draw it again. The cursor still circles and nothing comes up on the board." },
  { id: "femi", name: "Femi Lawal", first: "Femi", ini: "FL", bg: "#D2558A", note: "still stuck loading on the iPad" },
  { id: "esme", name: "Esme Hart", first: "Esme", ini: "EH", bg: "#C77A12", note: "It gets to the second section now, then stalls. Same WebSocket error in the console." },
] as const;
type Who = (typeof TESTERS)[number]["id"];
type Status = "fixed" | "verified" | "reopened";
type Entry = { who: string; text: string; quote?: string; kind?: "good" | "bad" };
const STATUS_WORDS: Record<Status, string> = { fixed: "Fixed, being checked", verified: "Verified", reopened: "Reopened" };
const START: Entry[] = [
  { who: "GitHub", text: "marked it fixed" },
  { who: "Dumpling", text: "asked 3 testers who saw it to check again" },
];

function Ini({ t, size = "md" }: { t: { ini: string; bg: string }; size?: "sm" | "md" }) {
  return <span className={`lp-rt-av is-${size}`} style={{ background: t.bg }} aria-hidden>{t.ini}</span>;
}

/** The status circle the app's tickets use: half filled while being checked, full when verified, a ring and dot when reopened. */
function StatusMark({ s }: { s: Status }) {
  return (
    <svg className={`lp-rt-mark is-${s}`} width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {s === "fixed" && <path d="M7 3.2 A3.8 3.8 0 0 1 7 10.8 Z" fill="currentColor" />}
      {s === "verified" && <path d="M4.6 7.2 6.3 8.8 9.5 5.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
      {s === "reopened" && <circle cx="7" cy="7" r="2" fill="currentColor" />}
    </svg>
  );
}

export function Retest() {
  const [answers, setAnswers] = useState<Partial<Record<Who, boolean>>>({});
  const [status, setStatus] = useState<Status>("fixed");
  const [log, setLog] = useState<Entry[]>(START);
  const [as, setAs] = useState<Who>("bayo");
  const me = TESTERS.find((t) => t.id === as)!;
  const mine = answers[as];
  const yes = TESTERS.filter((t) => answers[t.id] === true).length;
  const no = TESTERS.filter((t) => answers[t.id] === false).length;
  const next = TESTERS.find((t) => answers[t.id] === undefined);

  const answer = (ok: boolean) => {
    if (status === "reopened" || mine !== undefined) return;
    const t = me;
    setAnswers((a) => ({ ...a, [t.id]: ok }));
    if (!ok) {
      setStatus("reopened");
      setLog((l) => [...l, { who: t.name, text: "reopened it", quote: `“${t.note}”`, kind: "bad" }, { who: "Dumpling", text: `reopened ${TICKET.issue} on GitHub and commented`, quote: `Still broken for ${t.name} in Dumpling: “${t.note}”` }]);
    } else if (status === "fixed" && !no) {
      setStatus("verified");
      setLog((l) => [...l, { who: t.name, text: "confirmed the fix", kind: "good" }, { who: "Dumpling", text: `commented on ${TICKET.issue} on GitHub`, quote: "Verified by 1 tester in Dumpling." }]);
    } else {
      setLog((l) => [...l, { who: t.name, text: "answered", quote: "Fixed for me", kind: "good" }]);
    }
  };
  const reset = () => { setAnswers({}); setStatus("fixed"); setLog(START); setAs("bayo"); };

  const line =
    status === "reopened" ? `Still broken for ${no} ${no === 1 ? "person" : "people"}. Back with the team.`
    : status === "verified" ? `Verified: ${yes} of ${TESTERS.length} confirmed the fix.`
    : `${yes} of ${TESTERS.length} confirmed so far.`;

  return (
    <div className="lp-rt" data-status={status}>
      {/* the tester's side: their notes, the question, 2 answers */}
      <div className="lp-rt-me">
        <div className="lp-rt-as" role="group" aria-label="Answer as">
          <span className="lp-label">Answer as</span>
          {TESTERS.map((t) => (
            <button key={t.id} type="button" aria-pressed={as === t.id} onClick={() => setAs(t.id)} data-done={answers[t.id] === undefined ? undefined : answers[t.id] ? "yes" : "no"}>
              <Ini t={t} size="sm" />{t.first}
            </button>
          ))}
        </div>
        <div className="lp-msg-card">
          <p className="lp-label">My notes · {me.name}</p>
          <p className="lp-msg-text">Hi {me.first}, ticket {TICKET.id}, “{TICKET.title}”, has been fixed. Can you check it again, the way you found it?</p>
          <div className="lp-rt-opts">
            <button type="button" aria-pressed={mine === true} disabled={status === "reopened" && mine === undefined ? true : mine !== undefined} onClick={() => answer(true)}><Check size={14} aria-hidden />Fixed for me</button>
            <button type="button" aria-pressed={mine === false} disabled={status === "reopened" && mine === undefined ? true : mine !== undefined} onClick={() => answer(false)}><RotateCcw size={14} aria-hidden />Still broken</button>
          </div>
          {mine === false && <p className="lp-rt-said">“{me.note}”</p>}
          {status === "reopened" && mine === undefined && <p className="lp-rt-wait">Asked again after the next fix</p>}
        </div>
        <div aria-live="polite">
          {mine !== undefined && (
            <div className="lp-msg-card is-reply">
              <p className="lp-label">Dumpling</p>
              <p className="lp-msg-text">{mine ? `Thanks, ${me.first}. That’s ticket ${TICKET.id} confirmed fixed.` : `Thanks, ${me.first}. Ticket ${TICKET.id} is back with the team, with your note.`}</p>
            </div>
          )}
        </div>
        {mine !== undefined && next && status !== "reopened" && (
          <button type="button" className="lp-rt-next" onClick={() => setAs(next.id)}>Answer as {next.first}</button>
        )}
      </div>

      {/* the team's side: the ticket, who has answered, what happened */}
      <div className="lp-rt-ticket" aria-live="polite">
        <div className="lp-rt-top">
          <span className="lp-rt-id">{TICKET.id}</span>
          <span className="lp-rt-gh" data-state={status === "reopened" ? "open" : "closed"}><Github size={13} aria-hidden />GitHub {TICKET.issue}<b>{status === "reopened" ? "Reopened" : "Closed"}</b></span>
        </div>
        <p className="lp-rt-title">{TICKET.title}</p>
        <p className="lp-rt-status"><span className="lp-rt-k">Status</span><StatusMark s={status} />{STATUS_WORDS[status]}</p>
        <div className="lp-rt-check">
          <p className="lp-rt-h">Checked again by the people who saw it</p>
          <p className="lp-rt-line">{line}</p>
          <ul>
            {TESTERS.map((t) => {
              const r = answers[t.id];
              return (
                <li key={t.id}>
                  <Ini t={t} size="sm" />
                  <span className="lp-rt-nm">{t.name}</span>
                  <span className={`lp-rt-rs${r === true ? " is-ok" : r === false ? " is-no" : ""}`}>
                    {r === true ? <><Check size={12} aria-hidden />Fixed for them</> : r === false ? <><RotateCcw size={12} aria-hidden />Still broken</> : status === "reopened" ? "Asked again after the next fix" : "Not answered yet"}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="lp-rt-more">1 more person reported it through your app’s widget or a connected tool, so they can’t be asked here. You decide for them.</p>
        </div>
        <ol className="lp-rt-log" aria-label="History">
          {log.map((e, i) => (
            <li key={i} data-kind={e.kind}>
              <span><b>{e.who}</b> {e.text}</span>
              {e.quote && <span className="lp-rt-q">{e.quote}</span>}
            </li>
          ))}
        </ol>
        <button type="button" className="lp-rt-reset" onClick={reset} disabled={log.length === START.length}><RotateCcw size={13} aria-hidden />Reset</button>
      </div>
    </div>
  );
}

/* ---------- 06: the sign-off report, stamped ----------
   The chalk demo's sign-off page as it stands: Not ready, with 3 blockers open.
   Dumpling's reading is fixed by the app's rules (src/lib/readiness.ts); the call
   is a person's. Pick one and the stamp lands on the report, in the empty space
   beside the reading. */

export type Decision = "go" | "risks" | "no-go";
const DECISION: Record<Decision, string> = { go: "Go", risks: "Go with risks", "no-go": "No-go" };
const READS = ["Ready", "Ready with risks", "Not ready"] as const;

export function Signoff({ read, children }: { read: (typeof READS)[number]; children: React.ReactNode }) {
  const [call, setCall] = useState<Decision | null>(null);
  return (
    <div className="lp-so" data-call={call ?? undefined}>
      <div className="lp-so-shot">
        {children}
        {call && (
          <div key={call} className={`lp-so-stamp is-${call}`} aria-hidden>
            <span>{DECISION[call]}</span>
            <small>Signed off by Sam · 10 Dec 2026</small>
          </div>
        )}
      </div>
      <dl className="lp-calls">
        <div>
          <dt className="lp-label">Dumpling recommends</dt>
          {READS.map((r) => <dd key={r} data-on={r === read ? "" : undefined} aria-current={r === read ? "true" : undefined}>{r}</dd>)}
        </div>
        <div>
          <dt className="lp-label">Your team decides</dt>
          {(Object.keys(DECISION) as Decision[]).map((d) => (
            <dd key={d}><button type="button" aria-pressed={call === d} onClick={() => setCall(call === d ? null : d)}>{DECISION[d]}</button></dd>
          ))}
        </div>
      </dl>
      <p className="lp-sr" aria-live="polite">{call ? `Signed off: ${DECISION[call]}.` : ""}</p>
    </div>
  );
}
