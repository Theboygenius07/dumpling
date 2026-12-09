"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Check, ChevronDown, ChevronRight, Clock, GitMerge, Lightbulb, MessageCircleQuestion, Minus, Plus, Sparkles, Split, Ticket as TicketIcon,
} from "lucide-react";
import type { Feedback, Group, Kind, Link, Severity, Ticket, TicketDraft } from "@/lib/types";
import { followUps } from "@/lib/ticketText";
import {
  Avatar, Dots, KIND, Meter, Priority, SEV, ago, fbOf, first, linkLabel, linksOf, otherEnd, post, stepOf, sureWords, testerOf, topSeverity, type State,
} from "../ui";
import { Captured, SourceTag, toolName } from "./Captured";

// One case, as the review queue and the board's side panel both show it.

export type Act = (body: object, done: string, advance?: boolean) => Promise<boolean>;

/** People who tested in Dumpling read replies in My notes. Notes from an app's widget or a connected tool keep no inbox and no email address. */
const reachable = (f: Feedback) => f.source === "tester";

/** How an unreachable note arrived: "from your app", "through Intercom", "by email". */
function fromWords(f: Feedback) {
  const tool = toolName(f);
  if (tool) return `through ${tool}`;
  return f.origin?.provider?.toLowerCase() === "email" ? "by email" : "from your app";
}

/** "Lee", "Lee and Ada", "Lee, Ada and Femi" */
const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Who of a case's people hear back, said plainly for the button that decides it. */
function toldWords(s: State, members: Feedback[]) {
  const n = members.length;
  const told = members.filter(reachable).length;
  if (n === 1) return told ? "The tester is told." : `${first(testerOf(s, members[0]!.testerId))} sent this ${fromWords(members[0]!)} and can’t be contacted here, so nobody is told.`;
  if (told === n) return `All ${n} testers are told and credited.`;
  if (!told) return "These came from your app or a connected tool, so nobody can be told here.";
  return `${told} of ${n} are told and credited. ${n - told === 1 ? "The other one" : "The others"} came from your app or a connected tool and can’t be contacted here.`;
}

/** Dumpling's read of the case in one slim line; the reasoning sits behind each part. */
function Read({ parts }: { parts: { icon: React.ReactNode; text: React.ReactNode; why: string }[] }) {
  return (
    <div className="read">
      <span className="read-label"><Sparkles size={12} />Dumpling’s read</span>
      {parts.map((p, i) => <span key={i} className="read-part" title={p.why}>{p.icon}{p.text}</span>)}
    </div>
  );
}

export function GroupCase({ s, g, members, family, act }: { s: State; g: Group; members: Feedback[]; family: "bug" | "idea"; act: Act }) {
  const near = useMemo(() => nearby(s, g), [s, g]);
  const testers = new Set(members.map((m) => m.testerId)).size;
  const browsers = [...new Set(members.map((m) => testerOf(s, m.testerId)?.env.browser.split(" ")[0]))];

  // "All of these are one problem" is only as sure as its least-sure pair.
  const inner = members.slice(1).map((f) => linksOf(s, f.id).find((l) => g.memberIds.includes(otherEnd(l, f.id)))).filter(Boolean) as Link[];
  const weakest = [...inner].sort((a, b) => a.score - b.score)[0];
  const ev = members.some((f) => f.analysis?.evidence === "strong") ? "strong" : members.some((f) => f.analysis?.evidence === "some") ? "some" : "thin";
  const missing = [...new Set(members.flatMap((f) => f.analysis?.missing ?? []))].slice(0, 2);
  const sev = topSeverity(members);
  const sevWhy = members.find((f) => f.analysis?.severity === sev)?.analysis?.severityWhy ?? "";

  return (
    <>
      <div className="case-title">{g.draft?.title ?? g.title}</div>
      <div className="case-meta">
        {family === "bug" ? "Bug" : "Idea"} · {members.length} {members.length === 1 ? "report" : "reports"} from {testers} {testers === 1 ? "tester" : "testers"} · {browsers.join(", ")}
      </div>
      {family === "bug" ? (
        <Read parts={[
          members.length > 1 && weakest
            ? { icon: <GitMerge size={13} />, text: <>{linkLabel(weakest).text.replace("the same", "one problem")} <Meter value={weakest.score} tone={linkLabel(weakest).tone} width={36} /></>, why: "The least certain match in this group. Open any report to see the reasons." }
            : { icon: <GitMerge size={13} />, text: "Only report so far", why: "No other note matches yet." },
          { icon: ev === "thin" ? <Clock size={13} /> : <Check size={13} />, text: ev === "strong" ? "Enough to act on" : ev === "some" ? "Mostly enough to act on" : "Needs a little more", why: ev === "thin" ? `Missing: ${missing.join(", ")}` : "Steps, setup and what happened are clear." },
          { icon: <Priority sev={sev} size={13} />, text: SEV[sev].label, why: sevWhy },
        ]} />
      ) : (
        <Read parts={[
          { icon: <Lightbulb size={13} />, text: "A product idea, not a bug", why: "A suggestion to make it better." },
          { icon: <Plus size={13} />, text: `${testers} ${testers === 1 ? "tester" : "testers"} asked`, why: "Dumpling gathers similar ideas into one theme." },
        ]} />
      )}

      <div className="case-body">
        <div>
          <div className="stack">
            {members.map((f, i) => <Report key={f.id} s={s} f={f} g={g} first={i === 0} act={act} />)}
          </div>
          {near.length > 0 && (
            <>
              <div className="section-label"><span className="label">Might be the same problem: you decide</span></div>
              <div className="stack">{near.map(({ f, l }) => <Maybe key={f.id} s={s} f={f} l={l} g={g} act={act} />)}</div>
            </>
          )}
        </div>
        <div className="decide">
          {family === "bug" ? <TicketPanel s={s} g={g} members={members} act={act} /> : <IdeaPanel s={s} g={g} members={members} act={act} />}
        </div>
      </div>
    </>
  );
}

function nearby(s: State, g: Group) {
  const out = new Map<string, { f: Feedback; l: Link }>();
  // A note on its own may also belong to a ticket already made; a group of several can't be split onto one.
  const alone = g.memberIds.length === 1 && fbOf(s, g.memberIds[0]!)?.status !== "ticketed";
  for (const id of g.memberIds) {
    for (const l of linksOf(s, id)) {
      const o = fbOf(s, otherEnd(l, id));
      if (!o || g.memberIds.includes(o.id) || l.human === "different") continue;
      const ticketed = o.status === "ticketed";
      if (ticketed && !(alone && s.tickets.some((t) => t.id === o.ticketId))) continue;
      if (l.score < 0.45 || l.verdict === "different") continue;
      const key = ticketed ? `t:${o.ticketId}` : o.id;
      const prev = out.get(key);
      if (!prev || prev.l.score < l.score) out.set(key, { f: o, l });
    }
  }
  return [...out.values()].sort((a, b) => b.l.score - a.l.score).slice(0, 3);
}

// ---------- a report ----------

function Who({ s, f }: { s: State; f: Feedback }) {
  const t = testerOf(s, f.testerId);
  const where = stepOf(s, f).step ? `Step ${stepOf(s, f).step!.n}` : f.origin?.page ? (f.origin.page.replace(/^https?:\/\/[^/]+/, "") || "/") : f.source === "tester" ? "General note" : "In the app";
  return (
    <div className="row who-line" style={{ minWidth: 0 }}>
      <Avatar t={t} size="sm" />
      <span style={{ fontWeight: 500, whiteSpace: "nowrap" }}>{t?.name}</span>
      <SourceTag f={f} />
      <span className="small muted clip">{t?.env.browser} · {where} · {ago(f.at)}</span>
    </div>
  );
}

/** What someone answered on a note, under the question they were asked. */
function Answers({ s, f }: { s: State; f: Feedback }) {
  const list = followUps(f);
  if (!list.length) return null;
  const name = first(testerOf(s, f.testerId));
  const manager = s.manager.split(" (")[0] || "You";
  return (
    <>
      {list.map(({ q, a }) => (
        <div key={a.id} className="qa">
          {q && <p><span className="muted">{q.from === "manager" ? manager : "Dumpling"} asked:</span> {q.text}</p>}
          <p><span className="muted">{name} {q ? "answered" : "added"}:</span> {a.text}</p>
        </div>
      ))}
    </>
  );
}

function Reasons({ l }: { l: Link }) {
  return (
    <div className="why-panel">
      <ul className="reasons">
        {l.same.slice(0, 3).map((x) => <li key={x}><Plus size={12} color="var(--green)" strokeWidth={2.6} />{x}</li>)}
        {l.differ.slice(0, 2).map((x) => <li key={x}><Minus size={12} color="var(--orange)" strokeWidth={2.6} />{x}</li>)}
      </ul>
      <p className="small muted" style={{ marginTop: 12 }}>
        From: wording {Math.round(l.textScore * 100)}% alike{l.sameStep ? " · same step" : ""} · {l.by === "model" ? "the model compared both notes" : "rules only"}{l.testerSaid ? " · the tester said it’s the same" : ""}.
      </p>
    </div>
  );
}

function Report({ s, f, g, first: isFirst, act }: { s: State; f: Feedback; g: Group; first: boolean; act: Act }) {
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState(false);
  const best = isFirst ? null : linksOf(s, f.id).find((l) => g.memberIds.includes(otherEnd(l, f.id)));
  const name = first(testerOf(s, f.testerId));
  const thin = f.analysis?.evidence === "thin";
  return (
    <div className="report">
      <div className="report-head">
        <Who s={s} f={f} />
        {f.status === "asked" && <span className="pill warn"><Clock size={11} />Waiting on {name}</span>}
        {best && (
          <button className="mchip" onClick={() => setWhy(!why)} aria-expanded={why} title={linkLabel(best).text} aria-label={`${linkLabel(best).text}: show why`}>
            <Meter value={best.score} tone={linkLabel(best).tone} width={30} />
            <ChevronDown size={12} className="chev" />
          </button>
        )}
      </div>
      <div className="quote">{f.text}</div>
      <Answers s={s} f={f} />
      {!!f.origin?.errors?.length && !f.attachments?.some((x) => x.kind === "console") && <p className="report-note"><span className="muted">Captured by the app:</span> <span className="mono">{f.origin.errors.join(" · ")}</span></p>}
      <Captured f={f} />
      {thin && !!f.analysis?.missing.length && <p className="report-note" style={{ color: "var(--warn)" }}>Needs a little more: {f.analysis.missing.join(", ")}</p>}
      {why && best && <><div className="why-title">{linkLabel(best).text} as {first(testerOf(s, fbOf(s, otherEnd(best, f.id))?.testerId ?? ""))}’s note</div><Reasons l={best} /></>}
      <ReportTools>
        {g.memberIds.length > 1 && f.status !== "ticketed" && (
          <button className="btn ghost sm" title="Take this report out of the group" onClick={() => act({ action: "split", feedbackId: f.id }, `${name}’s note is now its own case.`, false)}><Split size={13} />Not the same</button>
        )}
        {/* App users have no inbox in Dumpling, so there is no one to ask. */}
        {f.status === "new" && reachable(f) && <button className="btn ghost sm" onClick={() => setAsking(!asking)} aria-expanded={asking}><MessageCircleQuestion size={13} />Ask {name}</button>}
        <KindSwitch f={f} act={act} />
      </ReportTools>
      {asking && <AskBox s={s} f={f} act={act} onDone={() => setAsking(false)} />}
    </div>
  );
}

function Maybe({ s, f, l, g, act }: { s: State; f: Feedback; l: Link; g: Group; act: Act }) {
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState(false);
  const name = first(testerOf(s, f.testerId));
  const lab = linkLabel(l);
  const ticket = f.status === "ticketed" ? s.tickets.find((t) => t.id === f.ticketId) : undefined;
  const mine = fbOf(s, g.memberIds[0]!);
  return (
    <div className="report maybe">
      <div className="report-head">
        <Who s={s} f={f} />
        {ticket && <span className="pill sm">{ticket.id}</span>}
        {f.status === "asked" && <span className="pill warn"><Clock size={11} />Waiting on {name}</span>}
        <button className="mchip" onClick={() => setWhy(!why)} aria-expanded={why}>
          <span>{lab.text}</span>
          <Meter value={l.score} tone={lab.tone} width={30} />
          <ChevronDown size={12} className="chev" />
        </button>
      </div>
      <div className="quote">{f.text}</div>
      <Answers s={s} f={f} />
      <Captured f={f} />
      {why && <Reasons l={l} />}
      <div className="report-actions">
        {ticket && mine ? (
          <button className="btn sm" onClick={() => act({ action: "add-witness", feedbackId: mine.id, ticketId: ticket.id }, `Added to ${ticket.id}.${reachable(mine) ? ` ${first(testerOf(s, mine.testerId))} has been told.` : ""}`)}><GitMerge size={13} />Same problem: add to {ticket.id}</button>
        ) : (
          <button className="btn sm" onClick={() => act({ action: "join", feedbackId: f.id, groupId: g.id }, `Added ${name}’s note to this case.`, false)}><GitMerge size={13} />Same problem: add it</button>
        )}
        {f.status === "new" && reachable(f) && <button className="btn ghost sm" onClick={() => setAsking(!asking)} aria-expanded={asking}><MessageCircleQuestion size={13} />Ask {name} first</button>}
      </div>
      {asking && <AskBox s={s} f={f} act={act} onDone={() => setAsking(false)} />}
    </div>
  );
}

/** A report's tools: on hover with a mouse, in plain view on a touch screen. */
function ReportTools({ children }: { children: React.ReactNode }) {
  return <div className="hover-actions">{children}</div>;
}

function KindSwitch({ f, act }: { f: Feedback; act: Act }) {
  const k = f.analysis?.kind;
  if (!k || f.status === "ticketed") return null;
  return (
    <label className="btn ghost sm" style={{ position: "relative" }} title={`Dumpling read this as ${KIND[k].toLowerCase()} (${sureWords(f.analysis!.kindConfidence).toLowerCase()})`}>
      {KIND[k]}
      <ChevronDown size={12} />
      <select aria-label="Change what this is" value="" style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
        onChange={(e) => e.target.value && act({ action: "set-kind", feedbackId: f.id, kind: e.target.value }, `Changed to ${KIND[e.target.value as Kind].toLowerCase()}. Logged as your call.`, false)}>
        <option value="">Change to…</option>
        {(["bug", "idea", "question", "praise"] as Kind[]).filter((x) => x !== k).map((x) => <option key={x} value={x}>{KIND[x]}</option>)}
      </select>
    </label>
  );
}

function AskBox({ s, f, act, onDone }: { s: State; f: Feedback; act: Act; onDone: () => void }) {
  const [text, setText] = useState(f.analysis?.question ?? "");
  const [options, setOptions] = useState<string[]>(f.analysis?.options ?? []);
  const [busy, setBusy] = useState(!f.analysis?.question);
  const name = first(testerOf(s, f.testerId));
  useEffect(() => {
    if (f.analysis?.question) return;
    post<{ text: string; options: string[] }>("/api/draft", { feedbackId: f.id, purpose: "ask" }).then((r) => { setText(r.text); setOptions(r.options); setBusy(false); }).catch(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="why-panel ask-box stack">
      <div className="ask-box-head"><MessageCircleQuestion size={14} /><b>A kind question for {name}</b><span className="small muted">Drafted by Dumpling: edit freely</span></div>
      <textarea className="textarea" style={{ minHeight: 64 }} value={busy ? "Drafting…" : text} onChange={(e) => setText(e.target.value)} aria-label={`Question for ${name}`} />
      <input className="input" value={options.join("  ·  ")} onChange={(e) => setOptions(e.target.value.split("·").map((x) => x.trim()))} aria-label="One-tap answers" title="One-tap answers they can pick" />
      <div className="row wrap">
        <button className="btn primary sm" disabled={busy || !text.trim()} onClick={async () => { if (await act({ action: "ask", feedbackId: f.id, text, options: options.filter(Boolean) }, `Asked ${name}. Their answer will come back here.`, false)) onDone(); }}>Send to {name}</button>
        <button className="btn ghost sm" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

// ---------- deciding ----------

type Draft = TicketDraft & { credits: Record<string, string>; by: string };

function TicketPanel({ s, g, members, act }: { s: State; g: Group; members: Feedback[]; act: Act }) {
  const [draft, setDraft] = useState<Draft | null>(g.draft);
  const [d, setD] = useState<TicketDraft | null>(g.draft);
  const [details, setDetails] = useState(false);
  const [replying, setReplying] = useState(false);
  const key = g.memberIds.join(",");

  useEffect(() => {
    if (g.draft) { setDraft(g.draft); setD((cur) => cur ?? g.draft); return; }
    let live = true;
    setDraft(null); setD(null);
    post<Draft>("/api/draft", { groupId: g.id }).then((r) => { if (live) { setDraft(r); setD(r); } }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.id, key]);

  const thin = members.every((f) => f.analysis?.evidence === "thin");
  const asked = members.some((f) => f.status === "asked");
  if (!d || !draft) {
    return <div className="decide-body end-pad"><div className="row"><Dots /><span className="small muted">Drafting the ticket from {members.length === 1 ? "this note" : `${members.length} notes`}…</span></div></div>;
  }
  const set = <K extends keyof TicketDraft>(k: K, v: TicketDraft[K]) => setD({ ...d, [k]: v });
  const changed = (k: keyof TicketDraft) => JSON.stringify(d[k]) !== JSON.stringify(draft[k]);
  const next = `${s.cycle.ticketPrefix || "T"}-${s.nextTicket}`;
  const edits = (["steps", "expected", "actual", "notes"] as const).filter(changed).length;

  return (
    <>
      <div className="decide-body stack-16">
        <div className="panel-head"><span className="label">New ticket · {next}</span><span className="drafted"><Sparkles size={12} />Drafted by Dumpling</span></div>
        {thin && (
          <div className="ask small">
            <b style={{ fontWeight: 500 }}>Not enough to act on yet.</b> That isn’t a no: {asked ? "a question is with the tester." : "ask one question first; Dumpling will read the answer into this draft."}
          </div>
        )}
        <textarea className="title-input" rows={2} value={d.title} onChange={(e) => set("title", e.target.value)} aria-label="Title" />
        <div className="field">
          <span className="label">Severity {changed("severity") && <span className="edited">You overruled Dumpling</span>}</span>
          <div className="seg" role="radiogroup" aria-label="Severity" style={{ marginTop: 8 }}>
            {(["blocker", "major", "minor", "cosmetic"] as Severity[]).map((x) => (
              <button key={x} role="radio" aria-checked={d.severity === x} className={d.severity === x ? "on" : ""} onClick={() => set("severity", x)}>
                {x}{draft.severity === x && <span className="ai">Dumpling</span>}
              </button>
            ))}
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>{draft.severityWhy}</p>
        </div>
        <div>
          <button className="details-toggle" onClick={() => setDetails(!details)} aria-expanded={details}>
            <ChevronRight size={14} className="chev" />
            <span className="grow">Details</span>
            <span className="small muted">{d.steps.filter(Boolean).length} steps · expected · what happened{edits ? ` · ${edits} edited` : ""}</span>
          </button>
          {details && (
            <div className="stack" style={{ marginTop: 12 }}>
              <label className="field"><span className="label">Steps to reproduce</span><textarea className="textarea" rows={Math.min(7, d.steps.length + 1)} value={d.steps.join("\n")} onChange={(e) => set("steps", e.target.value.split("\n"))} /></label>
              <label className="field"><span className="label">Expected</span><textarea className="textarea" style={{ minHeight: 56 }} value={d.expected} onChange={(e) => set("expected", e.target.value)} /></label>
              <label className="field"><span className="label">What happened</span><textarea className="textarea" style={{ minHeight: 70 }} value={d.actual} onChange={(e) => set("actual", e.target.value)} /></label>
              <label className="field"><span className="label">Notes for the developer</span><textarea className="textarea" style={{ minHeight: 56 }} value={d.notes} onChange={(e) => set("notes", e.target.value)} /></label>
            </div>
          )}
        </div>
        {members.length === 1 && (
          <div>
            <button className="link" onClick={() => setReplying(!replying)} aria-expanded={replying}>{reachable(members[0]!) ? "Works as designed? Explain kindly instead" : "Works as designed? Close it instead"}</button>
            {replying && <div style={{ marginTop: 12 }}>{reachable(members[0]!) ? <ReplyBox s={s} f={members[0]!} purpose="not-a-bug" act={act} /> : <CloseBox s={s} f={members[0]!} as="not-a-bug" act={act} />}</div>}
          </div>
        )}
      </div>
      <div className="decide-foot">
        <button className="btn primary lg block" disabled={!d.title.trim()}
          onClick={() => act({ action: "create-ticket", groupId: g.id, draft: { ...d, severityWhy: draft.severityWhy } }, `${next} created.${toldToast(members)}`)}>
          <TicketIcon size={15} />Create ticket
        </button>
        <p className="small muted">{toldWords(s, members)}</p>
      </div>
    </>
  );
}

/** The end of a toast once a case is decided: who has heard. */
function toldToast(members: Feedback[]) {
  const told = members.filter(reachable).length;
  if (!told) return "";
  if (members.length === 1) return " The tester has been told.";
  return told === members.length ? ` All ${told} testers have been told.` : ` ${told} of ${members.length} have been told.`;
}

/** For someone who can't be contacted: close the case with a decision, and say plainly that nobody is told. */
function CloseBox({ s, f, as, act }: { s: State; f: Feedback; as: "not-a-bug" | "question" | "praise"; act: Act }) {
  const [why, setWhy] = useState("");
  const name = first(testerOf(s, f.testerId));
  const tool = toolName(f);
  const label = as === "not-a-bug" ? "Close as not a bug" : as === "praise" ? "Close it" : "Close the question";
  return (
    <div className="stack">
      <p className="small muted">
        {name} sent this {fromWords(f)} and can’t be contacted here, so nobody is told.
        {tool && f.origin?.url && <> You can <a className="link" href={f.origin.url} target="_blank" rel="noreferrer">reply to them in {tool}</a>.</>}
      </p>
      {as !== "praise" && (
        <input className="input" value={why} onChange={(e) => setWhy(e.target.value)} aria-label={as === "not-a-bug" ? "Why it works this way" : "The answer"}
          placeholder={as === "not-a-bug" ? "Why it works this way, for the decision log" : "The answer, for the decision log"} />
      )}
      <button className="btn primary block" onClick={() => act({ action: "close", feedbackId: f.id, as, reason: why.trim() }, as === "not-a-bug" ? "Closed as not a bug. Logged as your call." : as === "praise" ? "Closed. Logged as read." : "Question closed. Logged as your call.")}>{label}</button>
    </div>
  );
}

/** Where an idea goes, and who hears about it. */
function ideaWords(s: State, members: Feedback[], who: string) {
  const told = members.filter(reachable).length;
  const left = members.length - told;
  const lead = "Not a ticket: it joins a theme the product team plans from";
  if (!left) return `${lead}, and everyone who asked is told.`;
  if (!told) return `${lead}. ${members.length === 1 ? `${first(testerOf(s, members[0]!.testerId))} sent this ${fromWords(members[0]!)}` : "These came from your app or a connected tool"} and can’t be contacted here, so nobody is told.`;
  return `${lead}. ${who[0]!.toUpperCase()}${who.slice(1)} ${told === 1 ? "is" : "are"} told. ${left === 1 ? "1 note came from your app or a connected tool, so that person isn’t" : `${left} notes came from your app or a connected tool, so those people aren’t`} told.`;
}

function IdeaPanel({ s, g, members, act }: { s: State; g: Group; members: Feedback[]; act: Act }) {
  const told = members.filter(reachable);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(told.length > 0);
  useEffect(() => {
    if (!told.length) return;
    let live = true;
    // One person sees their greeting in the editor. Several each get their own name, added when it's sent.
    post<{ text: string }>("/api/draft", { feedbackId: told[0]!.id, purpose: "idea", greet: told.length === 1 }).then((r) => { if (live) { setText(r.text); setLoading(false); } }).catch(() => setLoading(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.id]);
  const firsts = [...new Set(told.map((f) => first(testerOf(s, f.testerId))))];
  const who = told.length === members.length && told.length > 1 ? `all ${told.length} testers` : names(firsts);
  return (
    <>
      <div className="decide-body stack">
        <div className="panel-head"><span className="label">Ideas backlog</span>{told.length > 0 && <span className="drafted"><Sparkles size={12} />Drafted by Dumpling</span>}</div>
        <p className="small muted">{ideaWords(s, members, who)}</p>
        {told.length > 0 && (
          <label className="field"><span className="label">Message to {who}</span>
            {told.length > 1 && <span className="small muted">Each message starts with “Hi” and the person’s first name.</span>}
            <textarea className="textarea" style={{ minHeight: 120 }} value={loading ? "Drafting…" : text} onChange={(e) => setText(e.target.value)} />
          </label>
        )}
      </div>
      <div className="decide-foot">
        <button className="btn primary lg block" disabled={loading || (told.length > 0 && !text.trim())} onClick={() => act({ action: "file-idea", groupId: g.id, text }, `Filed in the ideas backlog.${told.length ? ` ${who[0]!.toUpperCase()}${who.slice(1)} told.` : ""}`)}>
          <Lightbulb size={15} />{told.length ? `File idea and tell ${told.length === members.length && told.length > 1 ? `all ${told.length}` : names(firsts)}` : "File idea"}
        </button>
      </div>
    </>
  );
}

// ---------- already known ----------

export function KnownCase({ s, g, t, fresh, act }: { s: State; g: Group; t: Ticket; fresh: Feedback[]; act: Act }) {
  const l = fresh[0] ? linksOf(s, fresh[0].id).find((x) => t.witnessIds.includes(otherEnd(x, fresh[0]!.id))) : undefined;
  return (
    <>
      <div className="case-title">{t.title}</div>
      <div className="case-meta">Already known · {t.id} · {t.witnessIds.length} {t.witnessIds.length === 1 ? "tester" : "testers"} on the ticket</div>
      <Read parts={[
        { icon: <GitMerge size={13} />, text: <>{l ? linkLabel(l).text : "Looks the same"} as {t.id} {l && <Meter value={l.score} tone={linkLabel(l).tone} width={36} />}</>, why: "Open the report to see the reasons." },
        { icon: <Priority sev={t.severity} size={13} />, text: SEV[t.severity].label, why: t.severityWhy },
      ]} />
      <div className="case-body">
        <div className="stack">{fresh.map((f) => <Report key={f.id} s={s} f={f} g={g} first={false} act={act} />)}</div>
        <div className="decide">
          <div className="decide-body end-pad stack">
            <span className="label">Add to {t.id}?</span>
            <p className="small muted">
              {fresh.every(reachable) ? `${fresh.length === 1 ? "The tester is" : "Each tester is"} told their note counted, and which ticket it joined.`
                : !fresh.some(reachable) ? `${fresh.length === 1 ? `${first(testerOf(s, fresh[0]!.testerId))} sent this ${fromWords(fresh[0]!)}` : "These came from your app or a connected tool"} and can’t be contacted here, so nobody is told.`
                : "People who tested here are told which ticket their note joined. Notes from your app or a connected tool can’t be answered here."}
            </p>
          </div>
          <div className="decide-foot stack">
            {fresh.map((f) => (
              <div key={f.id} className="decide-row">
                <button className="btn primary" onClick={() => act({ action: "add-witness", feedbackId: f.id }, `Added to ${t.id}.${reachable(f) ? ` ${first(testerOf(s, f.testerId))} has been told.` : ""}`)}><Check size={14} />Add {first(testerOf(s, f.testerId))}’s note</button>
                <button className="btn" onClick={() => act({ action: "split", feedbackId: f.id }, "It’s its own case now.")}>Not the same</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- questions and praise ----------

export function SingleCase({ s, f, act }: { s: State; f: Feedback; act: Act }) {
  const k = f.analysis?.kind ?? "unclear";
  return (
    <>
      <div className="case-title">“{f.text}”</div>
      <div className="case-meta">{KIND[k]} from {testerOf(s, f.testerId)?.name} · {k === "praise" ? "worth passing on" : "a short answer saves a duplicate later"}</div>
      <div className="case-body">
        <div className="report" style={{ alignSelf: "start" }}>
          <div className="report-head"><Who s={s} f={f} /></div>
          <div className="quote">{f.text}</div>
          <Answers s={s} f={f} />
          <Captured f={f} />
          <ReportTools><KindSwitch f={f} act={act} /></ReportTools>
        </div>
        <div className="decide">
          <div className="decide-body end-pad stack">
            {reachable(f) ? (
              <>
                <span className="label">{k === "praise" ? "Say thank you" : `Answer ${first(testerOf(s, f.testerId))}`}</span>
                <ReplyBox s={s} f={f} purpose={k === "praise" ? "thank" : "answer"} act={act} />
              </>
            ) : (
              <>
                <span className="label">{k === "praise" ? "Pass it on" : "Close the question"}</span>
                <CloseBox s={s} f={f} as={k === "praise" ? "praise" : "question"} act={act} />
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function ReplyBox({ s, f, purpose, act }: { s: State; f: Feedback; purpose: "answer" | "not-a-bug" | "thank"; act: Act }) {
  const needsFacts = purpose !== "thank";
  const [facts, setFacts] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const name = first(testerOf(s, f.testerId));
  async function draft() {
    setBusy(true);
    try { setText((await post<{ text: string }>("/api/draft", { feedbackId: f.id, purpose, reason: facts })).text); } finally { setBusy(false); }
  }
  useEffect(() => { if (!needsFacts) draft(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <div className="stack">
      {needsFacts && (
        <div className="reply-facts">
          <input className="input" value={facts} onChange={(e) => setFacts(e.target.value)} placeholder={purpose === "not-a-bug" ? "Why it works this way, in a few words" : "The answer, in a few words"} />
          <button className="btn" disabled={!facts.trim() || busy} onClick={draft} title="Draft a kind reply">{busy ? <Dots /> : <Sparkles size={13} />}Draft</button>
        </div>
      )}
      {(text || !needsFacts) && (
        <>
          <textarea className="textarea" style={{ minHeight: 112 }} value={busy && !text ? "Drafting…" : text} onChange={(e) => setText(e.target.value)} aria-label={`Message to ${name}`} />
          <button className="btn primary block" disabled={!text.trim()} onClick={() => act({ action: purpose === "thank" ? "thank" : "answer", feedbackId: f.id, text }, `Sent to ${name}.`)}>Send to {name}</button>
        </>
      )}
    </div>
  );
}
