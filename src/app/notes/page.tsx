"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, MessageCircleQuestion, RotateCcw, Send } from "lucide-react";
import type { Feedback, Message, Ticket } from "@/lib/types";
import { Avatar, Dots, Empty, DumplingMark, NOTE_ICON, NOTE_STATUS, Status, ago, post, stepOf, testerOf, useStore, type State } from "../ui";
import "../sync.css";

/** The open "can you check it again?" on a note, if there is one. Dumpling asks it; older notes may say a manager did. */
const retestOf = (f: Feedback) => [...f.messages].reverse().find((m) => m.retest && m.question && !m.answered);
/** Written by a person on the team, not sent by Dumpling on its own. */
const personal = (m: Message) => m.from === "manager" && !m.retest;

export default function NotesPage() {
  const { s, testerId } = useStore();
  if (!s) return <div className="page loading"><Dots /></div>;
  if (!testerOf(s, testerId)) return <div className="page panel"><Empty title="Nothing sent yet">Run a test script and tell us how it went. Every note you send shows up here, with what happened to it. <Link className="link" href="/test">Start testing</Link></Empty></div>;
  return <Notes key={`${s.workspace}:${testerId}`} s={s} testerId={testerId} />;
}

function Notes({ s, testerId }: { s: State; testerId: string }) {
  const [sel, setSel] = useState<string | null>(null);
  // On a phone the list and a note take turns, like Review.
  const [detail, setDetail] = useState(false);
  const listY = useRef(0);
  // Side by side, the open note shows its own "check it again"; the list above holds the rest.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(min-width: 861px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const tester = testerOf(s, testerId)!;
  // Most recent activity first: what changed since they last looked is what they came for.
  const last = (f: Feedback) => f.messages.reduce((m, x) => (x.at > m ? x.at : m), f.at);
  const mine = s.feedback.filter((f) => f.testerId === testerId).sort((a, b) => last(b).localeCompare(last(a)));
  const open = (f: Feedback) => f.messages.some((m) => m.question && !m.answered && (m.from === "manager" || !!m.retest));
  const current = mine.find((f) => f.id === sel) ?? mine.find(open) ?? mine[0];
  // Pin whatever is showing, so answering a question doesn't swap the note out from under them.
  useEffect(() => { if (current && current.id !== sel) setSel(current.id); }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const tickets = mine.filter((f) => f.status === "ticketed").length;
  const replied = mine.filter((f) => f.messages.some(personal)).length;

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>My notes</h1>
          <p>Every note is read by a person. Here’s where each of yours is, including the ones that didn’t become a ticket.</p>
        </div>
        {mine.length > 0 && <span className="small muted head-aside">{mine.length} sent · {tickets} became {tickets === 1 ? "a ticket" : "tickets"} · {replied} got a personal reply</span>}
      </div>
      <Checks s={s} notes={mine} skip={wide ? current?.id : undefined} hidden={detail} open={(id) => {
        setSel(id);
        if (matchMedia("(max-width: 860px)").matches) { listY.current = scrollY; setDetail(true); }
        requestAnimationFrame(() => document.querySelector(".note")?.scrollIntoView({ block: "start" }));
      }} />
      {!mine.length ? (
        <div className="panel"><Empty title={`Nothing sent yet, ${tester.name.split(" ")[0]}`}>Run a test script and tell us how it went. Every note you send shows up here, with what happened to it. <Link className="link" href="/test">Start testing</Link></Empty></div>
      ) : (
        <div className={`inbox${detail ? " detail" : ""}`}>
          <div className="nlist">
            {mine.map((f) => {
              const st = NOTE_STATUS[f.status];
              return (
                <button key={f.id} className={`nrow ${current?.id === f.id ? "on" : ""}`} onClick={() => {
                  setSel(f.id);
                  if (matchMedia("(max-width: 860px)").matches) { listY.current = scrollY; setDetail(true); scrollTo(0, 0); }
                }}>
                  <div className="row between">
                    <span className="row small" style={{ gap: 6, color: open(f) ? "var(--warn)" : "var(--text-2)", fontWeight: 500 }}><Status kind={NOTE_ICON[f.status]} />{st.label}{f.ticketId ? ` · ${f.ticketId}` : ""}</span>
                    <span className="small muted">{ago(last(f))}</span>
                  </div>
                  <div className="t clamp2">{f.text}</div>
                  <div className="label" style={{ marginTop: 4 }}>{stepOf(s, f).label}</div>
                </button>
              );
            })}
          </div>
          {current && <Note key={current.id} s={s} f={current} back={() => { setDetail(false); requestAnimationFrame(() => scrollTo(0, listY.current)); }} />}
        </div>
      )}
    </div>
  );
}

const TICKET_SUB: Record<Ticket["status"], string> = { open: "With the team", "in-progress": "Being worked on", fixed: "Fixed: check it again", verified: "Fixed, and confirmed", reopened: "Back with the team" };

function stages(f: Feedback, t: Ticket | undefined) {
  const outcome: Record<string, string> = { ticketed: `Ticket ${f.ticketId ?? ""}`, idea: "In the ideas backlog", answered: "Answered", thanked: "Passed to the team" };
  const decided = !!outcome[f.status];
  return [
    { label: "Sent", sub: "Received", state: "done" },
    { label: "Understood", sub: f.analysis ? "Dumpling read it" : "Reading…", state: f.analysis ? "done" : "now" },
    { label: "Reviewed", sub: f.status === "asked" ? "Question for you" : decided ? "By a person" : "Waiting for a person", state: decided ? "done" : "now" },
    { label: decided ? outcome[f.status]! : "Outcome", sub: t ? TICKET_SUB[t.status ?? "open"] : decided ? "Decided" : "Not decided yet", state: decided ? (t && t.status !== "verified" ? (t.status === "fixed" ? "now" : "done") : "done") : "todo" },
  ];
}

/** Fixes waiting on this tester, at the top: the one thing only they can do. */
function Checks({ s, notes, open, skip, hidden }: { s: State; notes: Feedback[]; open: (id: string) => void; skip?: string; hidden?: boolean }) {
  const waiting = notes.filter((f) => f.id !== skip).map((f) => ({ f, q: retestOf(f) })).filter((x): x is { f: Feedback; q: Message } => !!x.q);
  if (!waiting.length || hidden) return null;
  return (
    <section className="checks" aria-label="Fixes to check">
      <div className="checks-head"><b>{waiting.length === 1 ? "A fix to check" : `${waiting.length} fixes to check`}</b><span className="small muted">You found {waiting.length === 1 ? "this" : "these"}. Does it work now?</span></div>
      {waiting.map(({ f, q }) => {
        const t = s.tickets.find((x) => x.id === q.retest);
        return (
          <div key={f.id} className="check-card">
            <div>
              <div className="ttl">{t ? `${t.id}: ${t.title}` : `Ticket ${q.retest}`}</div>
              <div className="sub">Fixed {ago(q.at)} · from your note “{f.text.length > 80 ? `${f.text.slice(0, 80)}…` : f.text}”</div>
            </div>
            <RetestAnswer f={f} extra={<button className="link small open-note" onClick={() => open(f.id)}>See the note</button>} />
          </div>
        );
      })}
    </section>
  );
}

/** "Fixed for me" or "Still broken", with an optional word about what they saw. */
function RetestAnswer({ f, extra }: { f: Feedback; extra?: React.ReactNode }) {
  const { refresh, toast } = useStore();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  async function send(ok: boolean) {
    setBusy(ok ? "yes" : "no");
    try {
      await post("/api/reply", { feedbackId: f.id, retest: true, ok, note: note.trim() });
      await refresh();
      toast(ok ? "Thanks. Marked as fixed for you." : "Thanks. It’s back with the team, with your note.");
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <div className="check-actions">
      <input className="input" placeholder="What did you see? (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="What did you see? (optional)" />
      <button className="btn primary" disabled={!!busy} onClick={() => send(true)}>{busy === "yes" ? <Dots /> : <Check size={14} />}Fixed for me</button>
      <button className="btn" disabled={!!busy} onClick={() => send(false)}>{busy === "no" ? <Dots /> : <RotateCcw size={14} />}Still broken</button>
      {extra}
    </div>
  );
}

function Note({ s, f, back }: { s: State; f: Feedback; back: () => void }) {
  const { refresh, toast } = useStore();
  const q = [...f.messages].reverse().find((m) => m.question && !m.answered && m.from === "manager" && !m.retest);
  const rq = retestOf(f);
  const ticket = f.ticketId ? s.tickets.find((t) => t.id === f.ticketId) : undefined;
  const [pick, setPick] = useState<string | null>(null);
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  const manager = s.manager.split(" (")[0]!;
  const st = stepOf(s, f);

  async function answer() {
    setBusy(true);
    try {
      await post("/api/reply", { feedbackId: f.id, text: [pick, extra.trim()].filter(Boolean).join(". ") });
      await refresh();
      toast("Sent. Thank you.");
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <section className="note stack-16">
      <button className="btn ghost back-btn" onClick={back}><ChevronLeft size={16} />My notes</button>
      <div>
        <div className="small muted">{st.label} · {ago(f.at)}</div>
        <div className="quote" style={{ marginTop: 8 }}>{f.text}</div>
      </div>

      <div className="tracker">
        {stages(f, ticket).map((x) => (
          <div key={x.label} className={`tstep ${x.state}`}>
            <span className="tb" />
            <b>{x.label}</b>
            <span>{x.sub}</span>
          </div>
        ))}
      </div>

      {rq && (
        <div className="ask stack">
          <div className="row"><RotateCcw size={16} /><b style={{ fontWeight: 500 }}>Ticket {rq.retest} was fixed</b></div>
          <p className="ask-q">Can you check it again, the way you found it?</p>
          <RetestAnswer f={f} />
        </div>
      )}

      {q && (
        <div className="ask stack">
          <div className="row"><MessageCircleQuestion size={16} /><b style={{ fontWeight: 500 }}>{manager} asked you something</b></div>
          <p className="ask-q">{q.text}</p>
          {!!q.options?.length && (
            <div className="row wrap">
              {q.options.map((o) => <button key={o} className={`chipbtn ${pick === o ? "on" : ""}`} onClick={() => setPick(pick === o ? null : o)}>{o}</button>)}
            </div>
          )}
          <div className="reply-row">
            <input className="input" placeholder="Anything else? (optional)" value={extra} onChange={(e) => setExtra(e.target.value)} />
            <button className="btn primary" disabled={busy || (!pick && !extra.trim())} onClick={answer}>{busy ? <Dots /> : <>Send <Send size={14} /></>}</button>
          </div>
        </div>
      )}

      <div>
        <div className="label" style={{ marginBottom: 12 }}>Conversation</div>
        <div className="stack">
          {f.messages.map((m) => {
            if (m.from === "tester") return (
              <div key={m.id} className="msg mine"><Avatar t={testerOf(s, f.testerId)} size="sm" /><div><div className="who"><b>You</b> · {ago(m.at)}</div><div className="bubble">{m.text}</div></div></div>
            );
            const team = personal(m);
            return (
              <div key={m.id} className={`msg ${team ? "manager" : "dumpling"}`}>
                {team ? <Avatar t={{ name: manager }} size="sm" /> : <span className="hmark md"><DumplingMark size={14} /></span>}
                <div><div className="who"><b>{team ? manager : "Dumpling"}</b>{team ? " · UAT manager" : ""} · {ago(m.at)}</div><div className="bubble">{m.text}</div></div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
