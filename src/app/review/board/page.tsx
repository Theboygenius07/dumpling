"use client";
import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Clock, Maximize, Minus, Plus, X } from "lucide-react";
import type { Feedback, Kind } from "@/lib/types";
import { Avatar, Dots, Empty, KIND, Priority, SEV, Status, family, fbOf, first, post, queue, stepOf, testerOf, topSeverity, useStore, type Item, type State } from "../../ui";
import { GroupCase, KnownCase, SingleCase, type Act } from "../Case";
import { sourceWords } from "../Captured";
import { NoNotes } from "../NoNotes";
import { ViewSwitch } from "../ViewSwitch";
import "../board.css";

// The board: every open case as a frame, every note as a sticky inside it.
// Drag a sticky onto another case to join them, or onto empty space to split it
// out. Each drop is one decision, sent the same way the queue sends it.

type FrameKind = "bug" | "idea" | "known" | "unsorted";
type Frame = {
  id: string;
  kind: FrameKind;
  title: string;
  item: Item | null;
  notes: Feedback[];
  cols: number;
  droppable: boolean;
  pending?: boolean;
  x: number; y: number; w: number; h: number;
};
type Band = { label: string; y: number; n: number };
type View = { x: number; y: number; k: number };
type Drag = { id: string; from: string; x: number; y: number; over: string | null };
type Move = { fid: string; kind: "join" | "split"; from: string | null };

// World units: a sticky is 200 by 136 at 100%.
const SW = 200, SH = 136, G = 12, PAD = 16, HEAD = 72, FGAP = 40, MAXW = 2000, BAND_HEAD = 64, BAND_GAP = 72;
const KMIN = 0.25, KMAX = 2;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const BANDS: { label: string; kinds: FrameKind[] }[] = [
  { label: "Bugs", kinds: ["bug"] },
  { label: "Already known", kinds: ["known"] },
  { label: "Ideas", kinds: ["idea"] },
  { label: "Unsorted", kinds: ["unsorted"] },
];

function layout(s: State, moves: Record<string, string>, order: Map<string, number>) {
  const items = queue(s);
  const bases: Omit<Frame, "x" | "y" | "w" | "h" | "cols">[] = [];
  const loose: Feedback[] = [];
  for (const i of items) {
    if (i.type === "group") bases.push({ id: i.id, kind: i.family, title: i.title, item: i, notes: [...i.members], droppable: true });
    else if (i.type === "known") bases.push({ id: i.id, kind: "known", title: i.title, item: i, notes: [...i.fresh], droppable: false });
    else loose.push(i.f);
  }
  if (loose.length) bases.push({ id: "unsorted", kind: "unsorted", title: "Questions, praise and unclear notes", item: null, notes: loose, droppable: false });
  // A drop shows at once; the server's answer replaces it a moment later.
  for (const [fid, to] of Object.entries(moves)) {
    let f: Feedback | undefined;
    for (const b of bases) {
      const k = b.notes.findIndex((n) => n.id === fid);
      if (k >= 0) f = b.notes.splice(k, 1)[0];
    }
    if (!f) continue;
    if (to === "own") bases.push({ id: `pending:${fid}`, kind: family(f.analysis?.kind) ?? "bug", title: f.analysis?.summary ?? f.text, item: null, notes: [f], droppable: false, pending: true });
    else bases.find((b) => b.id === to)?.notes.push(f);
  }
  // Frames keep the place they first had, so a drop doesn't reshuffle the board.
  for (const b of bases) if (!order.has(b.id)) order.set(b.id, order.size);
  const frames: Frame[] = [];
  const bands: Band[] = [];
  let y = 0;
  for (const band of BANDS) {
    const list = bases.filter((b) => b.notes.length && band.kinds.includes(b.kind)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    if (!list.length) continue;
    bands.push({ label: band.label, y, n: band.kinds.includes("unsorted") ? list[0]!.notes.length : list.length });
    y += BAND_HEAD;
    let x = 0, rowH = 0;
    for (const b of list) {
      const cols = clamp(b.notes.length, 1, b.kind === "unsorted" ? 6 : 3);
      const rows = Math.max(1, Math.ceil(b.notes.length / cols));
      const w = cols * SW + (cols - 1) * G + PAD * 2;
      const h = HEAD + rows * SH + (rows - 1) * G + PAD;
      if (x > 0 && x + w > MAXW) { x = 0; y += rowH + FGAP; rowH = 0; }
      frames.push({ ...b, cols, x, y, w, h });
      x += w + FGAP;
      rowH = Math.max(rowH, h);
    }
    y += rowH + BAND_GAP;
  }
  return { frames, bands, cases: items.filter((i) => i.type !== "single").length, notes: frames.reduce((n, f) => n + f.notes.length, 0) };
}

const notePos = (fr: Frame, i: number) => ({ x: PAD + (i % fr.cols) * (SW + G), y: HEAD + Math.floor(i / fr.cols) * (SH + G) });

function bounds(frames: Frame[]) {
  if (!frames.length) return { x: 0, y: 0, w: 1, h: 1 };
  const x0 = Math.min(...frames.map((f) => f.x)), y0 = Math.min(...frames.map((f) => f.y)) - BAND_HEAD;
  const x1 = Math.max(...frames.map((f) => f.x + f.w)), y1 = Math.max(...frames.map((f) => f.y + f.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const DIRS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function BoardPage() {
  const { s, refresh, toast } = useStore();
  const [moves, setMoves] = useState<Record<string, string>>({});
  const order = useRef(new Map<string, number>());
  const board = useMemo(() => (s ? layout(s, moves, order.current) : null), [s, moves]);
  const frames = board?.frames ?? [];

  const canvas = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ x: 40, y: 40, k: 1 });
  const viewRef = useRef(view);
  const setView = useCallback((v: View | ((v: View) => View)) => {
    const next = typeof v === "function" ? v(viewRef.current) : v;
    viewRef.current = next;
    setViewState(next);
  }, []);
  const [sel, setSel] = useState<string | null>(null);
  const [selNote, setSelNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [panning, setPanning] = useState(false);
  const [space, setSpace] = useState(false);
  const [mod, setMod] = useState("Ctrl+");
  const undoStack = useRef<Move[]>([]);
  const sRef = useRef(s);
  sRef.current = s;
  const framesRef = useRef(frames);
  framesRef.current = frames;
  const anim = useRef(0);

  useEffect(() => { setMod(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+"); }, []);

  const size = () => {
    const r = canvas.current?.getBoundingClientRect();
    return { w: r?.width ?? 1200, h: r?.height ?? 800, left: r?.left ?? 0, top: r?.top ?? 0 };
  };
  const panelW = () => (open ? Math.min(520, size().w * 0.5) : 0);

  /** Glide to a view (instantly when reduced motion is on). */
  const animateTo = useCallback((to: View) => {
    cancelAnimationFrame(anim.current);
    if (reduced()) { setView(to); return; }
    const from = viewRef.current, t0 = performance.now(), dur = 220;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      setView({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e });
      if (p < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, [setView]);

  const fitView = useCallback((fs: Frame[], room = 0): View => {
    const { w, h } = size();
    // Room for the toolbar above and the hint below, so nothing starts hidden.
    const b = bounds(fs), side = 48, top = 64, bottom = 64;
    const k = clamp(Math.min((w - room - side * 2) / b.w, (h - top - bottom) / b.h, 1), KMIN, KMAX);
    return { k, x: (w - room - b.w * k) / 2 - b.x * k, y: top + Math.max(0, (h - top - bottom - b.h * k) / 2) - b.y * k };
  }, []);

  const zoomAt = useCallback((factor: number, px: number, py: number, smooth = false) => {
    const v = viewRef.current;
    const k = clamp(v.k * factor, KMIN, KMAX);
    const to = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    if (smooth) animateTo(to); else setView(to);
  }, [animateTo, setView]);
  const zoomCenter = (factor: number) => { const { w, h } = size(); zoomAt(factor, (w - panelW()) / 2, h / 2, true); };
  const fit = () => animateTo(fitView(framesRef.current, panelW()));
  const actual = () => { const { w, h } = size(); const v = viewRef.current; const px = (w - panelW()) / 2, py = h / 2; animateTo({ k: 1, x: px - ((px - v.x) / v.k), y: py - ((py - v.y) / v.k) }); };

  /** Bring a frame into the visible part of the canvas, if it isn't already. */
  const reveal = useCallback((id: string, room: number) => {
    const fr = framesRef.current.find((f) => f.id === id);
    if (!fr) return;
    const v = viewRef.current, { w, h } = size(), m = 32;
    const sx = fr.x * v.k + v.x, sy = fr.y * v.k + v.y, sw = fr.w * v.k, sh = fr.h * v.k;
    if (sx >= m && sy >= m && sx + sw <= w - room - m && sy + sh <= h - m) return;
    const x = sw < w - room - m * 2 ? (w - room - sw) / 2 - fr.x * v.k : m - fr.x * v.k;
    const y = sh < h - m * 2 ? (h - sh) / 2 - fr.y * v.k : m - fr.y * v.k;
    animateTo({ k: v.k, x, y });
  }, [animateTo]);

  // First view: where this board was last left in this tab, or everything in sight.
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !s || !frames.length || !canvas.current) return;
    placed.current = true;
    try {
      const saved = JSON.parse(sessionStorage.getItem(`dumpling.board.${s.workspace}`) ?? "null") as View | null;
      if (saved && Number.isFinite(saved.k)) { setView(saved); return; }
    } catch {}
    setView(fitView(frames));
  }, [s, frames, fitView, setView]);
  useEffect(() => {
    if (!placed.current || !s) return;
    const t = setTimeout(() => { try { sessionStorage.setItem(`dumpling.board.${s.workspace}`, JSON.stringify(view)); } catch {} }, 300);
    return () => clearTimeout(t);
  }, [view, s]);

  // A case that's been decided leaves the board, and its panel closes.
  useEffect(() => {
    if (open && board && !frames.some((f) => f.id === open) && !frames.some((f) => f.id === "unsorted" && f.notes.some((n) => n.id === open))) setOpen(null);
    if (sel && board && !frames.some((f) => f.id === sel)) setSel(null);
  }, [open, sel, frames, board]);

  // ---------- deciding ----------

  const act: Act = async (body, done) => {
    try {
      await post("/api/decide", body);
      await refresh();
      toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message);
      return false;
    }
  };

  const decideMove = useCallback(async (fid: string, to: string | "own", body: object, done: string, m: Move) => {
    setMoves((x) => ({ ...x, [fid]: to }));
    try {
      await post("/api/decide", body);
      undoStack.current.push(m);
      await refresh();
      toast(done);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setMoves((x) => { const n = { ...x }; delete n[fid]; return n; });
    }
  }, [refresh, toast]);

  const drop = useCallback((d: Drag) => {
    const st = sRef.current;
    const f = st ? fbOf(st, d.id) : undefined;
    if (!st || !f) return;
    const name = first(testerOf(st, f.testerId));
    const src = framesRef.current.find((x) => x.id === d.from);
    if (d.over === d.from) return;
    if (d.over) {
      const tgt = framesRef.current.find((x) => x.id === d.over);
      if (!tgt) return;
      if (!tgt.droppable) {
        toast(tgt.kind === "known" ? "That ticket already exists. Open its case to add a note to it." : tgt.pending ? "Wait a moment: that case is still being made." : "Unsorted is for notes Dumpling couldn’t place. Drop on empty space to make a note its own case.");
        return;
      }
      decideMove(f.id, tgt.id, { action: "join", feedbackId: f.id, groupId: tgt.id }, `Added ${name}’s note to “${tgt.title.slice(0, 48)}${tgt.title.length > 48 ? "…" : ""}”. ${mod}Z undoes it.`, { fid: f.id, kind: "join", from: f.groupId });
      return;
    }
    if (!f.groupId || src?.kind === "unsorted") { toast("That note is already on its own."); return; }
    if (!src || src.notes.length < 2) { toast("That note is already its own case."); return; }
    decideMove(f.id, "own", { action: "split", feedbackId: f.id }, `${name}’s note is now its own case. ${mod}Z undoes it.`, { fid: f.id, kind: "split", from: f.groupId });
  }, [decideMove, toast, mod]);

  const undo = useCallback(async () => {
    const m = undoStack.current.pop();
    const st = sRef.current;
    if (!m || !st) { toast("Nothing to undo."); return; }
    const home = m.from && st.groups.some((g) => g.id === m.from && g.status === "open");
    const body = home ? { action: "join", feedbackId: m.fid, groupId: m.from } : m.kind === "join" ? { action: "split", feedbackId: m.fid } : null;
    if (!body) { toast("That can’t be undone here. Open the case in the queue."); return; }
    setMoves((x) => ({ ...x, [m.fid]: home ? m.from! : "own" }));
    try {
      await post("/api/decide", body);
      await refresh();
      toast(home ? "Undone. The note is back where it was." : "Undone. The note is its own case again.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setMoves((x) => { const n = { ...x }; delete n[m.fid]; return n; });
    }
  }, [refresh, toast]);

  // ---------- pointer: pan, pinch, drag a sticky ----------

  type Gesture = {
    mode: "none" | "pan" | "maybe-note" | "maybe-frame" | "maybe-empty" | "drag" | "pinch";
    sx: number; sy: number; v0: View;
    note?: string; frame?: string; gx?: number; gy?: number;
    pinch?: { d: number; cx: number; cy: number; v: View };
  };
  const gest = useRef<Gesture>({ mode: "none", sx: 0, sy: 0, v0: view });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const last = useRef({ x: 0, y: 0 });
  const dragRef = useRef<Drag | null>(null);
  const setDragBoth = (d: Drag | null) => { dragRef.current = d; setDrag(d); };

  const toWorld = (cx: number, cy: number) => {
    const { left, top } = size(), v = viewRef.current;
    return { x: (cx - left - v.x) / v.k, y: (cy - top - v.y) / v.k };
  };
  const frameAt = (wx: number, wy: number) => framesRef.current.find((f) => wx >= f.x && wx <= f.x + f.w && wy >= f.y && wy <= f.y + f.h) ?? null;

  const moveDrag = (cx: number, cy: number) => {
    const g = gest.current, d = dragRef.current;
    if (!d) return;
    const p = toWorld(cx, cy);
    const over = frameAt(p.x, p.y)?.id ?? null;
    setDragBoth({ ...d, x: p.x - g.gx!, y: p.y - g.gy!, over });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.current?.setPointerCapture(e.pointerId);
    cancelAnimationFrame(anim.current);
    const g = gest.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const { left, top } = size();
      if (dragRef.current) setDragBoth(null);
      gest.current = { mode: "pinch", sx: 0, sy: 0, v0: viewRef.current, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2 - left, cy: (a.y + b.y) / 2 - top, v: viewRef.current } };
      return;
    }
    if (pointers.current.size > 2 || g.mode !== "none") return;
    const t = e.target as Element;
    const noteEl = t.closest<HTMLElement>("[data-note]");
    const frameEl = t.closest<HTMLElement>("[data-frame]");
    const base = { sx: e.clientX, sy: e.clientY, v0: viewRef.current };
    if (e.button === 1 || space || (e.pointerType === "mouse" && e.button !== 0)) { gest.current = { mode: "pan", ...base }; setPanning(true); e.preventDefault(); return; }
    if (noteEl && frameEl) gest.current = { mode: "maybe-note", ...base, note: noteEl.dataset.note, frame: frameEl.dataset.frame };
    else if (frameEl) gest.current = { mode: "maybe-frame", ...base, frame: frameEl.dataset.frame };
    else gest.current = { mode: "maybe-empty", ...base };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    last.current = { x: e.clientX, y: e.clientY };
    const g = gest.current;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (g.mode === "pinch" && g.pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const { left, top } = size();
      const cx = (a.x + b.x) / 2 - left, cy = (a.y + b.y) / 2 - top;
      const k = clamp(g.pinch.v.k * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, g.pinch.d)), KMIN, KMAX);
      const wx = (g.pinch.cx - g.pinch.v.x) / g.pinch.v.k, wy = (g.pinch.cy - g.pinch.v.y) / g.pinch.v.k;
      setView({ k, x: cx - wx * k, y: cy - wy * k });
      return;
    }
    if (g.mode === "pan") { setView({ ...g.v0, x: g.v0.x + dx, y: g.v0.y + dy }); return; }
    const far = Math.hypot(dx, dy) > 4;
    if (g.mode === "maybe-note" && far) {
      const fr = framesRef.current.find((f) => f.id === g.frame);
      const i = fr?.notes.findIndex((n) => n.id === g.note) ?? -1;
      if (!fr || i < 0) { gest.current = { ...g, mode: "none" }; return; }
      const np = notePos(fr, i);
      const p = toWorld(g.sx, g.sy);
      gest.current = { ...g, mode: "drag", gx: p.x - (fr.x + np.x), gy: p.y - (fr.y + np.y) };
      dragRef.current = { id: g.note!, from: fr.id, x: fr.x + np.x, y: fr.y + np.y, over: fr.id };
      moveDrag(e.clientX, e.clientY);
      edgeLoop();
      return;
    }
    if (g.mode === "drag") { moveDrag(e.clientX, e.clientY); return; }
    if ((g.mode === "maybe-frame" || g.mode === "maybe-empty") && far) { gest.current = { ...g, mode: "pan" }; setPanning(true); }
  };

  // While a sticky is held near an edge, the board scrolls under it.
  const edgeLoop = () => {
    const tick = () => {
      if (gest.current.mode !== "drag") return;
      const { w, h, left, top } = size(), m = 48, sp = 14;
      const x = last.current.x - left, y = last.current.y - top;
      const vx = x < m ? sp : x > w - panelWRef.current - m ? -sp : 0;
      const vy = y < m ? sp : y > h - m ? -sp : 0;
      if (vx || vy) { setView((v) => ({ ...v, x: v.x + vx, y: v.y + vy })); moveDrag(last.current.x, last.current.y); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const panelWRef = useRef(0);
  panelWRef.current = panelW();

  const openCase = (frameId: string, noteId?: string) => {
    const fr = framesRef.current.find((f) => f.id === frameId);
    if (!fr || fr.pending) return;
    setSel(frameId);
    setSelNote(noteId ?? null);
    // In Unsorted every note is its own question or praise: open that note.
    const target = fr.kind === "unsorted" ? noteId ?? null : frameId;
    if (!target) return;
    setOpen(target);
    requestAnimationFrame(() => reveal(frameId, Math.min(520, size().w * 0.5)));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const g = gest.current;
    if (g.mode === "pinch") { if (pointers.current.size === 0) gest.current = { mode: "none", sx: 0, sy: 0, v0: viewRef.current }; return; }
    gest.current = { mode: "none", sx: 0, sy: 0, v0: viewRef.current };
    setPanning(false);
    if (e.type === "pointercancel") { setDragBoth(null); return; }
    if (g.mode === "maybe-note") openCase(g.frame!, g.note);
    else if (g.mode === "maybe-frame") openCase(g.frame!);
    else if (g.mode === "maybe-empty") { setOpen(null); setSel(null); setSelNote(null); }
    else if (g.mode === "drag") {
      const d = dragRef.current;
      setDragBoth(null);
      if (d) drop(d);
    }
  };

  // Wheel: scroll to pan, pinch or ⌘/Ctrl + wheel to zoom. Not passive, so the page itself never zooms.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(anim.current);
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      // A trackpad pinch sends many small steps; a mouse wheel notch is capped to about 1.27x.
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-clamp(e.deltaY * unit, -24, 24) * 0.01), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => ({ ...v, x: v.x - e.deltaX * unit, y: v.y - e.deltaY * unit }));
    };
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    return () => { el.removeEventListener("wheel", onWheel); el.removeEventListener("gesturestart", stop); el.removeEventListener("gesturechange", stop); };
  }, [zoomAt, setView, board === null]);

  // ---------- keyboard ----------

  const moveSel = useCallback((dx: number, dy: number) => {
    const fs = framesRef.current.filter((f) => !f.pending);
    if (!fs.length) return;
    const cur = fs.find((f) => f.id === sel);
    if (!cur) { setSel(fs[0]!.id); reveal(fs[0]!.id, panelWRef.current); return; }
    const c = { x: cur.x + cur.w / 2, y: cur.y + cur.h / 2 };
    let best: Frame | null = null, bestScore = Infinity;
    for (const f of fs) {
      if (f.id === cur.id) continue;
      const fx = f.x + f.w / 2 - c.x, fy = f.y + f.h / 2 - c.y;
      const along = fx * dx + fy * dy, across = Math.abs(fx * dy - fy * dx);
      if (along <= 0) continue;
      const score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = f; }
    }
    if (best) { setSel(best.id); setSelNote(null); if (open) openCase(best.id); else reveal(best.id, panelWRef.current); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, open, reveal]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = !!t.closest?.("input, textarea, select, [contenteditable]");
      const inPanel = !!t.closest?.(".board-panel");
      if (e.key === "Escape") {
        if (dragRef.current) { gest.current = { mode: "none", sx: 0, sy: 0, v0: viewRef.current }; setDragBoth(null); return; }
        if (typing) return;
        if (open) setOpen(null); else { setSel(null); setSelNote(null); }
        return;
      }
      if (typing) return;
      const cmd = e.metaKey || e.ctrlKey;
      if (cmd && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (cmd && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomCenter(1.25); return; }
      if (cmd && e.key === "-") { e.preventDefault(); zoomCenter(0.8); return; }
      if (cmd && e.key === "0") { e.preventDefault(); actual(); return; }
      if (inPanel || cmd || e.altKey) return;
      if (e.code === "Space" && !t.closest("button, a")) { e.preventDefault(); setSpace(true); return; }
      if (e.shiftKey && e.code === "Digit1") { e.preventDefault(); fit(); return; }
      if (e.shiftKey && e.code === "Digit0") { e.preventDefault(); actual(); return; }
      if (e.key === "=" || e.key === "+") { zoomCenter(1.25); return; }
      if (e.key === "-") { zoomCenter(0.8); return; }
      if (e.key === "Enter" && sel) { e.preventDefault(); openCase(sel); return; }
      const dir = DIRS[e.key];
      if (dir) { e.preventDefault(); moveSel(dir[0], dir[1]); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sel, undo, moveSel]);

  if (!s || !board) return <div className="page loading"><Dots /></div>;

  const openItem: Item | null = open
    ? frames.find((f) => f.id === open)?.item ?? queue(s).find((i) => i.id === open) ?? null
    : null;
  const over = drag ? frames.find((f) => f.id === drag.over) ?? null : null;
  const dragNote = drag ? fbOf(s, drag.id) : undefined;
  const hint = !drag
    ? `Drag a note onto another case to join them. Drop it on empty space to split it out. ${mod}Z undoes.`
    : drag.over === drag.from ? "Move it to another case, or onto empty space."
    : over ? (over.droppable ? `Drop to add it to “${over.title}”` : over.kind === "known" ? "Known tickets take notes from their case’s page." : "Can’t drop here.")
    : frames.find((f) => f.id === drag.from)?.kind === "unsorted" ? "This note is already on its own." : "Drop to make it its own case.";
  const gridSize = view.k * 24 < 10 ? view.k * 96 : view.k * 24;

  return (
    <>
      <div className="board-phone">
        <Empty title="The board needs a bigger screen">
          Sorting notes by dragging works on a laptop or tablet. On a phone, the queue has every case. <Link className="link" href="/review">Go to the queue</Link>
        </Empty>
      </div>
      <div className={`board${space ? " space" : ""}${panning ? " panning" : ""}${drag ? " dragging" : ""}${view.k < 0.5 ? " far" : ""}`}>
        <div
          ref={canvas}
          className="board-canvas"
          tabIndex={0}
          role="application"
          aria-label="Board of cases. Arrow keys move between cases, Enter opens one, Escape closes it."
          style={{ backgroundSize: `${gridSize}px ${gridSize}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="board-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, "--k": view.k } as React.CSSProperties}>
            <World s={s} frames={frames} bands={board.bands} sel={sel} selNote={selNote} dragId={drag?.id ?? null} over={drag ? drag.over : null} from={drag?.from ?? null} />
            {drag && dragNote && (
              <div className="sticky-ghost" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
                <Sticky s={s} f={dragNote} />
              </div>
            )}
          </div>
          {!frames.length && (
            <div className="board-empty">{s.feedback.length ? <Empty mood="sleep" title="All decided">Every note has had a person’s decision. New notes appear here as they arrive.</Empty> : <div onPointerDown={(e) => e.stopPropagation()}><NoNotes /></div>}</div>
          )}
        </div>

        <div className="board-top">
          <ViewSwitch view="board" />
          <span className="board-count">{board.cases} {board.cases === 1 ? "case" : "cases"} · {board.notes} {board.notes === 1 ? "note" : "notes"}</span>
        </div>

        <div className="board-hint" aria-live="polite" style={{ right: (open ? panelWRef.current : 0) + 268 }}>{hint}</div>

        <div className="board-tools" style={{ right: (open ? panelWRef.current : 0) + 16 }}>
          <Minimap frames={frames} view={view} size={size} room={panelWRef.current} onJump={(wx, wy) => { const { w, h } = size(); setView((v) => ({ ...v, x: (w - panelWRef.current) / 2 - wx * v.k, y: h / 2 - wy * v.k })); }} />
          <div className="board-zoom" role="toolbar" aria-label="Zoom">
            <button className="icon-btn" onClick={fit} title="Fit everything (Shift+1)" aria-label="Fit everything"><Maximize size={14} /></button>
            <button className="icon-btn" onClick={() => zoomCenter(0.8)} title="Zoom out (-)" aria-label="Zoom out"><Minus size={14} /></button>
            <button className="zoom-pct" onClick={actual} title="Zoom to 100% (Shift+0)">{Math.round(view.k * 100)}%</button>
            <button className="icon-btn" onClick={() => zoomCenter(1.25)} title="Zoom in (+)" aria-label="Zoom in"><Plus size={14} /></button>
          </div>
        </div>

        {open && openItem && (
          <aside className="board-panel" aria-label="Case" style={{ width: panelWRef.current }}>
            <div className="board-panel-head">
              <span className="label">{openItem.type === "group" ? (openItem.family === "bug" ? "Bug" : "Idea") : openItem.type === "known" ? `Already known · ${openItem.t.id}` : KIND[openItem.f.analysis?.kind ?? "unclear"]}</span>
              <span className="spacer" />
              <Link className="btn ghost sm" href={`/review?case=${encodeURIComponent(openItem.id)}`}>Open in review<ArrowUpRight size={13} /></Link>
              <button className="icon-btn" onClick={() => setOpen(null)} aria-label="Close (Escape)" title="Close (Esc)"><X size={16} /></button>
            </div>
            <div className="case board-case" key={openItem.id}>
              {openItem.type === "group" && <GroupCase s={s} g={openItem.g} members={openItem.members} family={openItem.family} act={act} />}
              {openItem.type === "known" && <KnownCase s={s} g={openItem.g} t={openItem.t} fresh={openItem.fresh} act={act} />}
              {openItem.type === "single" && <SingleCase s={s} f={openItem.f} act={act} />}
            </div>
          </aside>
        )}
      </div>
    </>
  );
}

// ---------- the drawing ----------

const World = memo(function World({ s, frames, bands, sel, selNote, dragId, over, from }: { s: State; frames: Frame[]; bands: Band[]; sel: string | null; selNote: string | null; dragId: string | null; over: string | null; from: string | null }) {
  return (
    <>
      {bands.map((b) => (
        <div key={b.label} className="band-label" style={{ transform: `translate(0px, ${b.y + BAND_HEAD - 16}px) translateY(-100%)` }}>
          <span>{b.label}</span><b>{b.n}</b>
        </div>
      ))}
      {frames.map((fr) => {
        const isOver = over === fr.id && from !== fr.id;
        return (
          <section
            key={fr.id}
            data-frame={fr.id}
            className={`frame f-${fr.kind}${sel === fr.id ? " sel" : ""}${isOver ? (fr.droppable ? " over" : " no") : ""}${fr.pending ? " pending" : ""}`}
            style={{ transform: `translate(${fr.x}px, ${fr.y}px)`, width: fr.w, height: fr.h }}
            aria-label={fr.title}
          >
            <FrameHead fr={fr} />
            {fr.notes.map((f, i) => {
              const p = notePos(fr, i);
              return (
                <div key={f.id} data-note={f.id} className={`sticky-slot${dragId === f.id ? " lifted" : ""}${selNote === f.id ? " sel" : ""}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
                  <Sticky s={s} f={f} />
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
});

function FrameHead({ fr }: { fr: Frame }) {
  const n = fr.notes.length;
  let icon: React.ReactNode, meta: string;
  if (fr.kind === "bug") {
    const sev = topSeverity(fr.notes);
    icon = <Priority sev={sev} />;
    meta = `Bug · ${n} ${n === 1 ? "report" : "reports"} · ${SEV[sev].label}`;
  } else if (fr.kind === "idea") {
    const people = new Set(fr.notes.map((f) => f.testerId)).size;
    icon = <Status kind="idea" />;
    meta = `Idea · ${people} ${people === 1 ? "tester" : "testers"}`;
  } else if (fr.kind === "known") {
    icon = <Status kind="known" />;
    meta = fr.item?.type === "known" ? `${fr.item.t.id} · ${n} new ${n === 1 ? "report" : "reports"}` : "Already known";
  } else {
    icon = <span className="kind-dot unclear" />;
    meta = `${n} ${n === 1 ? "note" : "notes"} on their own`;
  }
  return (
    <header className="frame-head">
      <div className="frame-title">{icon}<span>{fr.pending ? "Making it its own case…" : fr.title}</span></div>
      <div className="frame-meta">{meta}{fr.notes.some((f) => f.status === "asked") ? " · waiting on a tester" : ""}</div>
    </header>
  );
}

function Sticky({ s, f }: { s: State; f: Feedback }) {
  const t = testerOf(s, f.testerId);
  const k: Kind = f.analysis?.kind ?? "unclear";
  const where = stepOf(s, f);
  const label = where.step ? `${where.script?.title} · Step ${where.step.n}` : f.source === "app" ? (f.origin?.page?.replace(/^https?:\/\/[^/]+/, "") || (sourceWords(f) ?? "From the app")) : where.label;
  return (
    <div className={`sticky k-${k}`} title={`${KIND[k]} from ${t?.name ?? "a tester"}`}>
      <div className="sticky-who">
        <Avatar t={t} size="sm" />
        <b>{first(t)}</b>
        {f.status === "asked" && <span className="sticky-wait" title="Waiting on the tester"><Clock size={11} /></span>}
        <span className={`kind-dot ${k}`} aria-label={KIND[k]} />
      </div>
      <p className="sticky-text">{f.text}</p>
      <div className="sticky-step">{label}</div>
    </div>
  );
}

function Minimap({ frames, view, size, room, onJump }: { frames: Frame[]; view: View; size: () => { w: number; h: number }; room: number; onJump: (wx: number, wy: number) => void }) {
  const W = 200, H = 120;
  const b = bounds(frames);
  const pad = 400;
  const bx = b.x - pad, by = b.y - pad, bw = b.w + pad * 2, bh = b.h + pad * 2;
  const sc = Math.min(W / bw, H / bh);
  const ox = (W - bw * sc) / 2, oy = (H - bh * sc) / 2;
  const { w, h } = size();
  const vx = (-view.x / view.k - bx) * sc + ox, vy = (-view.y / view.k - by) * sc + oy;
  const vw = ((w - room) / view.k) * sc, vh = (h / view.k) * sc;
  const held = useRef(false);
  const jump = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onJump((e.clientX - r.left - ox) / sc + bx, (e.clientY - r.top - oy) / sc + by);
  };
  if (!frames.length) return null;
  return (
    <svg className="minimap" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Map of the board"
      onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId); jump(e); }}
      onPointerMove={(e) => { if (held.current) jump(e); }}
      onPointerUp={() => { held.current = false; }}>
      {frames.map((f) => <rect key={f.id} className={`mm-${f.kind}`} x={(f.x - bx) * sc + ox} y={(f.y - by) * sc + oy} width={Math.max(2, f.w * sc)} height={Math.max(2, f.h * sc)} rx={1.5} />)}
      <rect className="mm-view" x={vx} y={vy} width={Math.max(4, vw)} height={Math.max(4, vh)} rx={2} />
    </svg>
  );
}
