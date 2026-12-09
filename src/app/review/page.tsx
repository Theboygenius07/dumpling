"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Dots, Empty, KIND, Priority, Status, ago, first, post, queue, testerOf, topSeverity, useStore, type Item, type State } from "../ui";
import { GroupCase, KnownCase, SingleCase, type Act } from "./Case";
import { NoNotes } from "./NoNotes";
import { ViewSwitch } from "./ViewSwitch";

const phone = () => typeof window !== "undefined" && matchMedia("(max-width: 860px)").matches;

export default function ReviewPage() {
  const { s, refresh, toast } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  // On a phone the queue and a case take turns: the list first, then one case with a way back.
  const [open, setOpen] = useState(false);
  const listY = useRef(0);
  const items = useMemo(() => (s ? queue(s) : []), [s]);
  const idx = Math.max(0, items.findIndex((i) => i.id === sel));
  const current = items[idx];

  const go = useCallback((d: number) => { const n = items[idx + d]; if (n) { setSel(n.id); if (phone()) scrollTo(0, 0); } }, [items, idx]);
  const pick = (id: string) => {
    setSel(id);
    if (phone()) { listY.current = scrollY; setOpen(true); scrollTo(0, 0); }
  };
  const back = () => { setOpen(false); requestAnimationFrame(() => scrollTo(0, listY.current)); };
  // The board links here with ?case=<id> to open one case in the queue.
  useEffect(() => {
    const c = new URLSearchParams(location.search).get("case");
    if (c) { setSel(c); history.replaceState(null, "", location.pathname); }
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "j" || e.key === "ArrowDown") { go(1); e.preventDefault(); }
      if (e.key === "k" || e.key === "ArrowUp") { go(-1); e.preventDefault(); }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [go]);

  if (!s) return <div className="page loading"><Dots /></div>;

  const act: Act = async (body, done, advance = true) => {
    const next = items[idx + 1]?.id ?? items[idx - 1]?.id ?? null;
    const was = current?.id;
    try {
      await post("/api/decide", body);
      await refresh();
      toast(done);
      // Move on only if they're still looking at the case they just decided.
      if (advance) setSel((cur) => (cur === was || cur === null ? next : cur));
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const waiting = s.feedback.filter((f) => f.status === "asked");
  // Each kind of case keeps one of the home page's paints, as a rule over its group.
  const groups: { label: string; paint: string; items: Item[] }[] = [
    { label: "Bugs", paint: "blossom", items: items.filter((i) => i.type === "group" && i.family === "bug") },
    { label: "Already known", paint: "celadon", items: items.filter((i) => i.type === "known") },
    { label: "Ideas", paint: "sky", items: items.filter((i) => i.type === "group" && i.family === "idea") },
    { label: "Questions & praise", paint: "sun", items: items.filter((i) => i.type === "single") },
  ];

  return (
    <div className={`review${open && current ? " detail" : ""}${current ? "" : " done"}${sel === null ? " fresh" : ""}`}>
      <aside className="queue" aria-label="To decide">
        <ViewSwitch view="queue" />
        <div className="queue-head">
          <h3>To decide</h3>
          <span className="small muted">{items.length}</span>
        </div>
        {groups.filter((g) => g.items.length).map((g) => (
          <div key={g.label}>
            <div className="qgroup" data-paint={g.paint}>{g.label}<span className="n">{g.items.length}</span></div>
            {g.items.map((i) => <QueueRow key={i.id} i={i} on={current?.id === i.id} onClick={() => pick(i.id)} />)}
          </div>
        ))}
        {waiting.length > 0 && (
          <div>
            <div className="qgroup" data-paint="ink">Waiting on testers<span className="n">{waiting.length}</span></div>
            {waiting.map((f) => (
              <div key={f.id} className="qrow static">
                <Status kind="progress" />
                <div><div className="t clip" style={{ color: "var(--text-2)" }}>{f.text}</div><div className="m">{first(testerOf(s, f.testerId))} · asked {ago(f.messages.at(-1)!.at)}</div></div>
              </div>
            ))}
          </div>
        )}
      </aside>

      {current ? (
        <Case key={current.id} s={s} item={current} n={idx + 1} total={items.length} go={go} act={act} back={back} />
      ) : (
        <div className="case">{s.feedback.length ? <Empty mood="sleep" title="All decided">Every note has had a person’s decision. New notes appear here as they arrive.</Empty> : <NoNotes />}</div>
      )}
    </div>
  );
}

function QueueRow({ i, on, onClick }: { i: Item; on: boolean; onClick: () => void }) {
  let icon: React.ReactNode, meta: string;
  if (i.type === "group") {
    const sev = topSeverity(i.members);
    icon = i.family === "bug" ? <Priority sev={sev} /> : <Status kind="idea" />;
    meta = i.family === "bug" ? `${i.members.length} ${i.members.length === 1 ? "report" : "reports"}` : `${i.members.length} ${i.members.length === 1 ? "tester" : "testers"}`;
  } else if (i.type === "known") {
    icon = <Status kind="known" />; meta = `${i.t.id} · new report`;
  } else {
    const k = i.f.analysis?.kind ?? "unclear";
    icon = <span className={`kind-dot ${k}`} />; meta = KIND[k];
  }
  return (
    <button className={`qrow ${on ? "on" : ""}`} onClick={onClick}>
      {icon}
      <span style={{ minWidth: 0 }}><div className="t clip">{i.title}</div><div className="m">{meta}</div></span>
    </button>
  );
}

// ---------- one case ----------

function Case({ s, item, n, total, go, act, back }: { s: State; item: Item; n: number; total: number; go: (d: number) => void; act: Act; back: () => void }) {
  return (
    <section className="case">
      <div className="case-nav">
        <button className="btn ghost back-btn" onClick={back}><ChevronLeft size={16} />To decide</button>
        <span className="spacer only-phone" />
        <button className="icon-btn" onClick={() => go(-1)} disabled={n <= 1} aria-label="Previous case"><ChevronLeft size={16} /></button>
        <button className="icon-btn" onClick={() => go(1)} disabled={n >= total} aria-label="Next case"><ChevronRight size={16} /></button>
        <span className="count">{n} of {total}</span>
      </div>
      {item.type === "group" && <GroupCase s={s} g={item.g} members={item.members} family={item.family} act={act} />}
      {item.type === "known" && <KnownCase s={s} g={item.g} t={item.t} fresh={item.fresh} act={act} />}
      {item.type === "single" && <SingleCase s={s} f={item.f} act={act} />}
    </section>
  );
}
