"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, CircleCheck, ExternalLink, Heart, ImagePlus, Lightbulb, ListChecks, Lock, MessageSquarePlus, Monitor, Send, TriangleAlert, X } from "lucide-react";
import type { Analysis, Feedback, Script, Step, Verdict } from "@/lib/types";
import { Avatar, Dots, Empty, EVIDENCE, DumplingMark, KIND, Meter, post, testerOf, useStore, type State } from "../ui";
import "../capture.css";

type Similar = { id: string; summary: string; count: number; ticketId: string | null; score: number; sameStep: boolean };
type Coach = { analysis: Analysis | null; similar: Similar[] };

type ChoiceId = "worked" | "failed" | "off" | "idea" | "praise";
const CHOICES: { id: ChoiceId; v: Verdict; label: string; hint: string; icon: React.ReactNode; bg: string; fg: string; prompt: string }[] = [
  { id: "worked", v: "worked", label: "It worked", hint: "Happened as expected", icon: <Check size={14} strokeWidth={3} />, bg: "var(--green)", fg: "#fff", prompt: "" },
  { id: "failed", v: "failed", label: "It didn’t work", hint: "Broke, stuck or wrong", icon: <X size={14} strokeWidth={3} />, bg: "var(--red)", fg: "#fff", prompt: "What happened instead? Your own words are perfect." },
  { id: "off", v: "off", label: "Something felt off", hint: "Worked, but…", icon: <TriangleAlert size={13} strokeWidth={2.6} />, bg: "var(--orange)", fg: "#fff", prompt: "What felt off? Even “it was weird” is a good start." },
  { id: "idea", v: "idea", label: "I have an idea", hint: "Could be better", icon: <Lightbulb size={13} strokeWidth={2.6} />, bg: "var(--violet)", fg: "#fff", prompt: "What would make this better?" },
  // Praise counts as a pass: the step worked, and they want to say so.
  { id: "praise", v: "worked", label: "I liked something", hint: "Worth passing on", icon: <Heart size={13} strokeWidth={2.6} />, bg: "var(--pink)", fg: "#fff", prompt: "What did you like? The team will hear it." },
];
const choice = (id: ChoiceId) => CHOICES.find((c) => c.id === id)!;
// On a phone the chosen answer is all that shows, with "Change": tapping it again brings the others back.
const PHONE = () => typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches;

// A note that isn't about one step, sorted the way the feedback button in an app sorts them.
const KINDS: { id: ChoiceId; label: string; prompt: string }[] = [
  { id: "failed", label: "Problem", prompt: "What went wrong, and where? Your own words are perfect." },
  { id: "idea", label: "Idea", prompt: "What would make it better?" },
  { id: "praise", label: "Praise", prompt: "What did you like?" },
];

// ---------- drafts ----------
// A half-written note is kept in this browser for each script and step, so a
// reload or a closed tab doesn't lose it. It's cleared once the note is sent.

type Draft = { v: ChoiceId; text: string; at: number };
const draftKey = (ws: string, testerId: string, scriptId: string, stepId: string | null) => `dumpling.draft:${ws}:${testerId}:${scriptId}:${stepId ?? "general"}`;
function loadDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? "null") as Draft | null;
    return d && typeof d.text === "string" && CHOICES.some((c) => c.id === d.v) ? d : null;
  } catch { return null; }
}
function saveDraft(key: string, v: ChoiceId, text: string) {
  try { localStorage.setItem(key, JSON.stringify({ v, text, at: Date.now() } satisfies Draft)); } catch {}
}
function dropDraft(key: string) {
  try { localStorage.removeItem(key); } catch {}
}

export default function TestPage() {
  const { s, testerId } = useStore();
  if (!s) return <div className="page loading"><Dots /></div>;
  if (!s.scripts.length) return <div className="page panel"><Empty title="No test scripts yet">Write the steps testers will follow in <Link className="link" href="/settings?tab=scripts">Settings › Test scripts</Link>.</Empty></div>;
  if (s.me.role === "developer") return <div className="page panel"><Empty title="Testing isn’t part of your role here">Developers see the tickets testers’ notes become. <Link className="link" href="/tickets">Go to Tickets</Link></Empty></div>;
  if (!testerOf(s, testerId)) return <EnsureTester />;
  return <Runner key={`${s.workspace}:${testerId}`} s={s} testerId={testerId} />;
}

/** The first time someone tests, they get a tester record, with their setup read from this browser. */
function EnsureTester() {
  const { refresh } = useStore();
  useEffect(() => { post("/api/me/tester", {}).then(() => refresh()).catch(() => {}); }, [refresh]);
  return <div className="page loading"><Dots /></div>;
}

function Runner({ s, testerId }: { s: State; testerId: string }) {
  const [scriptId, setScriptId] = useState(s.scripts[0]!.id);
  const [local, setLocal] = useState<Record<string, Verdict>>({});
  // "It worked" passes are kept on the server, so they survive a reload. The later of a pass and a note wins.
  const [passes, setPasses] = useState<Record<string, { v: Verdict; at: string }> | null>(null);
  const tester = testerOf(s, testerId)!;
  useEffect(() => {
    fetch(`/api/runs?testerId=${encodeURIComponent(testerId)}`).then((r) => (r.ok ? r.json() : null)).then((j) => setPasses(j?.marks ?? {})).catch(() => setPasses({}));
  }, [testerId]);

  const marks = useMemo(() => {
    const m: Record<string, { v: Verdict; at: string }> = { ...passes };
    for (const f of s.feedback) if (f.testerId === testerId && f.stepId && !(m[f.stepId] && m[f.stepId]!.at > f.at)) m[f.stepId] = { v: f.verdict, at: f.at };
    return { ...Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x.v])), ...local } as Record<string, Verdict>;
  }, [s.feedback, testerId, local, passes]);

  const script = s.scripts.find((x) => x.id === scriptId)!;
  const keyOf = (stepId: string | null) => draftKey(s.workspace, testerId, script.id, stepId);
  // Open where they were: the step with the latest half-written note, else the first one not done.
  const opening = () => {
    let best: { id: string; at: number } | null = null;
    for (const st of script.steps) {
      const d = loadDraft(keyOf(st.id));
      if (d && (!best || d.at > best.at)) best = { id: st.id, at: d.at };
    }
    return best?.id ?? script.steps.find((st) => !marks[st.id])?.id ?? null;
  };
  const [current, setCurrent] = useState<string | null>(opening);
  useEffect(() => { setCurrent(opening()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [scriptId, passes === null]);

  const done = script.steps.filter((st) => marks[st.id]).length;
  // On a phone the scripts are a sheet from the bottom, opened from the script's name.
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(false); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [sheet]);
  // Moving on puts the keyboard on the next step, so nobody has to find their place again.
  const focusNext = useRef(false);
  const finished = useRef<HTMLDivElement>(null);
  const advance = (st: Step) => {
    focusNext.current = true;
    // The next step still to do after this one, else the first one still to do anywhere.
    setCurrent((script.steps.find((x) => x.n > st.n && !marks[x.id]) ?? script.steps.find((x) => x.id !== st.id && !marks[x.id]))?.id ?? null);
  };
  useEffect(() => {
    if (current !== null || !focusNext.current) return;
    focusNext.current = false;
    finished.current?.focus();
  }, [current, done]);

  return (
    <div className="page runner">
      <aside className="scripts stack-16 not-phone">
        <div>
          <div className="eyebrow" style={{ padding: "0 12px 8px" }}>Your test scripts</div>
          {s.scripts.map((x) => {
            const n = x.steps.filter((st) => marks[st.id]).length;
            return (
              <button key={x.id} className={`script-btn ${x.id === scriptId ? "on" : ""}`} onClick={() => setScriptId(x.id)}>
                <div className="row between"><span className="t">{x.title}</span><span className="small muted">{n}/{x.steps.length}</span></div>
                <div className="progress"><i style={{ width: `${(n / x.steps.length) * 100}%` }} /></div>
              </button>
            );
          })}
        </div>
        <div className="well">
          <div className="row"><Avatar t={tester} size="sm" /><b style={{ fontWeight: 500 }}>Testing as {tester.name.split(" ")[0]}</b></div>
          <p className="small muted" style={{ marginTop: 8 }}>{tester.env.browser} · {tester.env.os} · {tester.env.device}. Attached to every note for you. No need to type it.</p>
        </div>
      </aside>

      <section>
        {/* A phone: the script's name opens the others; the steps are a bar of segments, each one tappable. */}
        <div className="run-top only-phone">
          <button className="run-pick" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label={`${script.title}. Change script`}>
            <span className="eyebrow">{script.area}</span>
            <span className="run-title">{script.title}<ChevronDown size={20} strokeWidth={2.2} /></span>
          </button>
          <div className="run-segs" aria-label={`${done} of ${script.steps.length} steps done`}>
            {script.steps.map((st) => (
              <button key={st.id} className={`run-seg ${marks[st.id] ?? ""}${current === st.id ? " cur" : ""}`} onClick={() => setCurrent(st.id)}
                aria-label={`Step ${st.n}${marks[st.id] ? `, ${CHOICES.find((c) => c.v === marks[st.id])!.label.toLowerCase()}` : ""}`} aria-current={current === st.id ? "step" : undefined} />
            ))}
          </div>
          <div className="run-meta">
            <span>{done} of {script.steps.length} done</span>
            {s.cycle.productUrl && <a className="link" href={s.cycle.productUrl} target="_blank" rel="noreferrer">Open {s.cycle.product} <ExternalLink size={13} /></a>}
          </div>
        </div>
        {sheet && (
          <div className="sheet-wrap only-phone" onClick={(e) => { if (e.target === e.currentTarget) setSheet(false); }}>
            <div className="sheet" role="dialog" aria-modal="true" aria-label="Your test scripts">
              <div className="sheet-grip" aria-hidden />
              <div className="eyebrow" style={{ padding: "0 12px 8px" }}>Your test scripts</div>
              {s.scripts.map((x) => {
                const n = x.steps.filter((st) => marks[st.id]).length;
                return (
                  <button key={x.id} className={`script-btn ${x.id === scriptId ? "on" : ""}`} onClick={() => { setScriptId(x.id); setSheet(false); }}>
                    <div className="row between"><span className="t">{x.title}</span><span className="small muted">{n}/{x.steps.length}</span></div>
                    <div className="progress"><i style={{ width: `${(n / x.steps.length) * 100}%` }} /></div>
                  </button>
                );
              })}
              <p className="small muted sheet-note">Testing as {tester.name.split(" ")[0]}. {tester.env.browser} · {tester.env.os} · {tester.env.device} is attached to every note, so there&rsquo;s nothing to type.</p>
            </div>
          </div>
        )}
        <div className="head not-phone" style={{ alignItems: "flex-start" }}>
          <div>
            <div className="eyebrow">{script.area}</div>
            <h1>{script.title}</h1>
            <p>Follow each step in {s.cycle.product}, then tell us how it went. There are no wrong answers.</p>
          </div>
          {s.cycle.productUrl && <a className="btn head-aside" href={s.cycle.productUrl} target="_blank" rel="noreferrer">Open {s.cycle.product} <ExternalLink size={14} /></a>}
        </div>
        <div className="row run-progress not-phone">
          <div className="progress lg grow"><i style={{ width: `${(done / script.steps.length) * 100}%` }} /></div>
          <span className="small muted">{done} of {script.steps.length} done</span>
        </div>

        <div>
          {script.steps.map((st, i) => {
            const mark = marks[st.id];
            const isCur = current === st.id;
            const last = i === script.steps.length - 1;
            return (
              <div key={st.id} className={`srow${isCur ? " is-cur" : ""}`}>
                <div className="srail">
                  <span className={`snum ${mark ?? (isCur ? "cur" : "")}`}>{mark === "worked" ? <Check size={15} strokeWidth={3} /> : st.n}</span>
                  {!last && <span className="sline" />}
                </div>
                <div className="sbody">
                  {isCur ? (
                    <StepCard s={s} script={script} step={st} testerId={testerId} mark={mark} storeKey={keyOf(st.id)} focusRef={focusNext}
                      onWorked={() => { dropDraft(keyOf(st.id)); setLocal((m) => ({ ...m, [st.id]: "worked" })); advance(st); post("/api/runs", { testerId, scriptId: script.id, stepId: st.id, verdict: "worked" }).catch(() => {}); }}
                      onSent={(v) => setLocal((m) => ({ ...m, [st.id]: v }))}
                      onNext={() => advance(st)} />
                  ) : (
                    <button className="scollapsed" onClick={() => setCurrent(st.id)}>
                      <span className="grow clip">{st.action}</span>
                      {mark && <span className={`pill ${mark === "worked" ? "good" : mark === "failed" ? "bug" : mark === "off" ? "warn" : "idea"}`}>{CHOICES.find((c) => c.v === mark)!.label}</span>}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {current === null && done === script.steps.length && (
            <div className="success inset" ref={finished} tabIndex={-1}>
              <span className="tick"><Check size={16} strokeWidth={3} /></span>
              <div><h3>Script finished. Thank you.</h3><p className="small" style={{ marginTop: 4 }}>Everything you sent is with the team. <Link href="/notes" className="link">See what happens to it</Link>.</p></div>
            </div>
          )}
        </div>
        <GeneralNote key={script.id} s={s} script={script} testerId={testerId} storeKey={keyOf(null)} />
      </section>
    </div>
  );
}

function StepCard({ s, script, step, testerId, mark, storeKey, focusRef, onWorked, onSent, onNext }: {
  s: State; script: Script; step: Step; testerId: string; mark?: Verdict; storeKey: string; focusRef: React.RefObject<boolean>;
  onWorked: () => void; onSent: (v: Verdict) => void; onNext: () => void;
}) {
  const [picked, setPicked] = useState<ChoiceId | null>(() => loadDraft(storeKey)?.v ?? null);
  const [sent, setSent] = useState<Feedback | null>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusRef.current) return;
    focusRef.current = false;
    firstChoice.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="scard">
      <div className="scard-top">
        <span className="eyebrow">Step {step.n} of {script.steps.length}</span>
        {mark && !sent && <span className="label">You’ve reported on this step. You can add another note.</span>}
      </div>
      <div className="sact">{step.action}</div>
      <div className="expect"><CircleCheck size={16} /><span><b>What should happen: </b>{step.expected}</span></div>

      {sent ? (
        <Sent s={s} f={sent} next={{ label: "Next step", onClick: onNext }} />
      ) : (
        <>
          <div className="answers" data-picked={picked ?? undefined}>
            <div className="label">How did it go?</div>
            <div className="choices">
              {CHOICES.map((c, i) => (
                <button key={c.id} ref={i === 0 ? firstChoice : undefined} data-id={c.id} className={`choice ${picked === c.id ? "on" : ""}`} aria-pressed={c.id === "worked" ? undefined : picked === c.id}
                  onClick={() => (c.id === "worked" ? onWorked() : setPicked(picked === c.id && PHONE() ? null : c.id))}>
                  <span className="ic" style={{ background: c.bg, color: c.fg }}>{c.icon}</span>
                  <span><b>{c.label}</b><span>{c.hint}</span></span>
                  {picked === c.id && <span className="choice-change only-phone">Change</span>}
                </button>
              ))}
            </div>
          </div>
          {picked && picked !== "worked" && (
            <Composer key={picked} s={s} testerId={testerId} scriptId={script.id} step={step} picked={picked} storeKey={storeKey} onSent={(f) => { setSent(f); onSent(choice(picked).v); }} />
          )}
        </>
      )}
    </div>
  );
}

/** A note that isn't about one step: Problem, Idea or Praise, like the feedback button in an app. */
function GeneralNote({ s, script, testerId, storeKey }: { s: State; script: Script; testerId: string; storeKey: string }) {
  const saved = useMemo(() => loadDraft(storeKey), [storeKey]);
  const [open, setOpen] = useState(!!saved);
  const [kind, setKind] = useState<ChoiceId>(saved && KINDS.some((k) => k.id === saved.v) ? saved.v : "failed");
  const [sent, setSent] = useState<Feedback | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const close = () => { dropDraft(storeKey); setOpen(false); setSent(null); requestAnimationFrame(() => opener.current?.focus()); };
  if (!open) {
    return (
      <div className="run-general">
        <button ref={opener} className="btn ghost sm" onClick={() => { setOpen(true); requestAnimationFrame(() => card.current?.querySelector<HTMLElement>(".seg button.on")?.focus()); }}>
          <MessageSquarePlus size={14} />Something else to tell us?
        </button>
      </div>
    );
  }
  const k = KINDS.find((x) => x.id === kind)!;
  return (
    <div className="run-general scard" ref={card}>
      <div className="scard-top">
        <span className="eyebrow">A note about {script.title}</span>
        <button className="icon-btn" onClick={close} aria-label={sent ? "Close" : "Close and discard this note"} title={sent ? "Close" : "Close and discard"}><X size={16} /></button>
      </div>
      <div className="sact">Anything that isn’t about one step</div>
      {sent ? (
        <Sent s={s} f={sent} next={{ label: "Send another", onClick: () => setSent(null) }} />
      ) : (
        <>
          <div className="seg run-kinds" role="radiogroup" aria-label="What kind of note">
            {KINDS.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={kind === x.id} className={kind === x.id ? "on" : ""} onClick={() => setKind(x.id)}>{x.label}</button>
            ))}
          </div>
          <Composer key={kind} s={s} testerId={testerId} scriptId={script.id} step={null} picked={kind} prompt={k.prompt} storeKey={storeKey} onSent={setSent} />
        </>
      )}
    </div>
  );
}

function Composer({ s, testerId, scriptId, step, picked, prompt, storeKey, onSent }: {
  s: State; testerId: string; scriptId: string; step: Step | null; picked: ChoiceId; prompt?: string; storeKey: string; onSent: (f: Feedback) => void;
}) {
  const verdict = choice(picked).v;
  const [text, setText] = useState(() => loadDraft(storeKey)?.text ?? "");
  // Kept as they type, so a reload brings it back.
  // A step keeps the choice even before a word is typed; a note about no step only once there's something in it.
  useEffect(() => { if (text || step) saveDraft(storeKey, picked, text); else dropDraft(storeKey); }, [storeKey, picked, text, step]);
  const [coach, setCoach] = useState<Coach | null>(null);
  const [thinking, setThinking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [same, setSame] = useState<Record<string, "yes" | "no">>({});
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  const tester = testerOf(s, testerId)!;
  const shots = useShots();

  useEffect(() => {
    if (text.trim().split(/\s+/).filter(Boolean).length < 2) { setCoach(null); setThinking(false); return; }
    const mine = ++seq.current;
    setThinking(true);
    const t = setTimeout(async () => {
      try {
        const r = await post<Coach>("/api/coach", { testerId, scriptId, stepId: step?.id ?? null, verdict, text });
        if (seq.current === mine) setCoach(r);
      } catch {} finally {
        if (seq.current === mine) setThinking(false);
      }
    }, 850);
    return () => clearTimeout(t);
  }, [text, testerId, scriptId, step?.id, verdict]);

  const a = coach?.analysis;
  const sameAs = Object.entries(same).find(([, v]) => v === "yes")?.[0] ?? null;
  const notSame = Object.entries(same).filter(([, v]) => v === "no").map(([k]) => k);
  const pick = (id: string, v: "yes" | "no") => setSame((m) => {
    const n = { ...m };
    if (n[id] === v) delete n[id];
    else { if (v === "yes") for (const k of Object.keys(n)) if (n[k] === "yes") delete n[k]; n[id] = v; }
    return n;
  });

  async function send() {
    setSending(true); setErr(null);
    try {
      const f = await post<Feedback>("/api/feedback", { testerId, scriptId, stepId: step?.id ?? null, verdict, text, sameAs, notSame, asked: answer ? a?.question : undefined, answer: answer ?? undefined, images: shots.images.length ? shots.images : undefined });
      dropDraft(storeKey);
      onSent(f);
    } catch (e) { setErr((e as Error).message); } finally { setSending(false); }
  }

  return (
    <div className="compose">
      <div className={`cap-drop${shots.over ? " over" : ""}`} {...shots.dropProps}>
        <label className="field">
          <span className="label">Tell us in your own words</span>
          <textarea className="textarea" autoFocus value={text} onChange={(e) => setText(e.target.value)} onPaste={shots.onPaste} placeholder={prompt ?? choice(picked).prompt} />
        </label>
        <Shots shots={shots} />
        <div className="attached">
          <span><Lock size={12} />Attached for you</span>
          <span><Monitor size={13} />{tester.env.browser} · {tester.env.os} · {tester.env.device}</span>
          <span><ListChecks size={13} />{step ? `Step ${step.n}` : "Not about one step"}</span>
        </div>
      </div>

      <div className="coach" aria-live="polite">
        <div className="coach-head">
          <span className="hmark"><DumplingMark size={14} /></span>
          Dumpling
          <span className="spacer" />
          {thinking && <Dots />}
        </div>
        {!a && !thinking && <p className="small muted" style={{ marginTop: 12 }}>As you type, I’ll say back what I understood, check whether someone already reported it, and ask one quick question if anything’s missing.</p>}
        {a && (
          <>
            <div className="bubble">
              <div className="label">Here’s what I understood</div>
              {a.summary}
              <div className="small muted" style={{ marginTop: 8 }}>Sounds like {a.kind === "idea" ? "an idea" : a.kind === "unclear" ? "something’s wrong" : `a ${KIND[a.kind].toLowerCase()}`} · {EVIDENCE[a.evidence].label.toLowerCase()}</div>
            </div>
            {a.question && (
              <div className="bubble ask">
                <div className="label">One quick question (optional)</div>
                {a.question}
                <div className="row wrap" style={{ marginTop: 8 }}>
                  {a.options.map((o) => <button key={o} className={`chipbtn ${answer === o ? "on" : ""}`} onClick={() => setAnswer(answer === o ? null : o)}>{o}</button>)}
                </div>
              </div>
            )}
            {coach!.similar.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div className="label">Others reported something like this</div>
                {coach!.similar.map((x) => (
                  <div key={x.id} className={`match ${same[x.id] === "yes" ? "on" : ""}`}>
                    <div className="match-title">{x.summary}</div>
                    <div className="row between" style={{ marginTop: 8 }}>
                      <span className="small muted">{x.count} {x.count === 1 ? "report" : "reports"}{x.sameStep ? " · same step" : ""}{x.ticketId ? ` · ${x.ticketId}` : ""}</span>
                      <Meter value={x.score} tone={x.score >= 0.8 ? "good" : "warn"} width={48} />
                    </div>
                    <div className="row" style={{ marginTop: 8 }}>
                      <button className={`chipbtn ${same[x.id] === "yes" ? "on" : ""}`} onClick={() => pick(x.id, "yes")}>Same as mine</button>
                      <button className={`chipbtn ${same[x.id] === "no" ? "on" : ""}`} onClick={() => pick(x.id, "no")}>Different</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* After Dumpling's question, so a phone reaches it before the button; docked above the tabs there. */}
      <div className="compose-foot">
        <div className="row compose-send">
          <button className="btn primary lg" disabled={sending || text.trim().length < 2} onClick={send}>
            {sending ? <>Sending <Dots /></> : <>Send to the team <Send size={15} /></>}
          </button>
          <span className="small muted">A person reads every note.</span>
        </div>
        {err && <p className="err" role="alert" style={{ marginTop: 8 }}>{err}</p>}
      </div>
    </div>
  );
}

// ---------- screenshots on a note ----------
// Pasted, dropped or picked. Made into a JPEG of at most 1600px wide and 1MB
// here, in the browser, so a phone photo never has to travel at full size.

const MAX_SHOTS = 3;

async function toJpeg(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  let w = Math.min(bmp.width, 1600), h = Math.round(bmp.height * (w / bmp.width));
  for (let q = 0.85, tries = 0; tries < 6; tries++) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const url = c.toDataURL("image/jpeg", q);
    if (url.length * 0.75 <= 1_000_000) return url;
    if (q > 0.65) q -= 0.1;
    else { w = Math.round(w * 0.75); h = Math.round(h * 0.75); }
  }
  throw new Error("That picture is too big.");
}

function useShots() {
  const [images, setImages] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const add = async (files: Blob[]) => {
    const pics = files.filter((f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type));
    if (!pics.length) return;
    setNote(null);
    const room = MAX_SHOTS - images.length;
    if (room <= 0) { setNote(`Up to ${MAX_SHOTS} pictures a note.`); return; }
    if (pics.length > room) setNote(`Up to ${MAX_SHOTS} pictures a note, so ${room === 1 ? "only the first was" : `only the first ${room} were`} added.`);
    const out: string[] = [];
    for (const f of pics.slice(0, room)) {
      try { out.push(await toJpeg(f)); } catch { setNote("One picture couldn’t be read. Try a PNG or JPEG."); }
    }
    setImages((cur) => [...cur, ...out].slice(0, MAX_SHOTS));
  };
  return {
    images,
    over,
    note,
    add,
    remove: (i: number) => setImages((cur) => cur.filter((_, j) => j !== i)),
    onPaste: (e: React.ClipboardEvent) => {
      // files is the steadiest list across Chrome, Safari and Firefox; items is the fallback.
      const cd = e.clipboardData;
      const files = cd.files.length ? [...cd.files] : ([...cd.items].filter((x) => x.kind === "file").map((x) => x.getAsFile()).filter(Boolean) as File[]);
      if (files.some((f) => f.type.startsWith("image/"))) { e.preventDefault(); void add(files); }
    },
    dropProps: {
      onDragOver: (e: React.DragEvent) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setOver(true); } },
      onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); },
      onDrop: (e: React.DragEvent) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); },
    },
  };
}

function Shots({ shots }: { shots: ReturnType<typeof useShots> }) {
  const pick = useRef<HTMLInputElement>(null);
  return (
    <div className="cap-shots">
      {shots.images.map((src, i) => (
        <span key={i} className="cap-thumb">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`Screenshot ${i + 1}`} />
          <button type="button" className="cap-x" onClick={() => shots.remove(i)} aria-label={`Remove screenshot ${i + 1}`}><X size={12} strokeWidth={2.6} /></button>
        </span>
      ))}
      {shots.images.length < MAX_SHOTS && (
        <button type="button" className="btn ghost sm" onClick={() => pick.current?.click()}><ImagePlus size={14} />{shots.images.length ? "Add another" : "Add a screenshot"}</button>
      )}
      <span className="small muted">{shots.note ?? (shots.images.length ? "" : "or paste or drop one here")}</span>
      <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void shots.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </div>
  );
}

function Sent({ s, f, next }: { s: State; f: Feedback; next: { label: string; onClick: () => void } }) {
  // Focus moves here from the button that sent it, which is gone now.
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { go.current?.focus(); }, []);
  const g = s.groups.find((x) => x.id === f.groupId);
  const others = g ? g.memberIds.filter((id) => id !== f.id).length : 0;
  const name = testerOf(s, f.testerId)?.name.split(" ")[0];
  const heard = f.messages.find((m) => m.from === "dumpling")?.text.match(/We heard: “([^”]*)”/)?.[1];
  return (
    <div className="success">
      <span className="tick"><Check size={16} strokeWidth={3} /></span>
      <div>
        <h3>Sent. Thank you, {name}.</h3>
        {heard && <p style={{ marginTop: 8 }}>We heard: “{heard}”</p>}
        <p className="small" style={{ marginTop: 8, color: "var(--ink-2)" }}>
          {others > 0 ? `You’re not the only one: ${others} other ${others === 1 ? "report says" : "reports say"} the same, so yours helps pin it down. ` : ""}
          A person reads every note, and you’ll see what happens to it in My notes.
        </p>
        <div className="row wrap" style={{ marginTop: 16 }}>
          <button ref={go} className="btn primary" onClick={next.onClick}>{next.label} <ArrowRight size={15} /></button>
          <Link href="/notes" className="btn ghost">Track it in My notes</Link>
        </div>
      </div>
    </div>
  );
}
