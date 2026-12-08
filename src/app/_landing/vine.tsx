"use client";
import { useEffect, useRef } from "react";

// One painted vine down the page. It is laid out once from where the flowers sit
// (again on resize), as a smooth line through the margins that crosses sides in
// the white space between steps. Scrolling draws it: the drawn length follows the
// scroll position, so scrolling back up takes it back. Leaves unfurl and tendrils
// uncoil as it passes. Where it reaches a frame, that frame's flowers grow, on a
// short timer of their own, and fold away again if the vine goes back past them.
// Nothing moves on load, and with reduced motion it is fully grown, flowers open.
//
// Kept cheap to scroll: the line is cut into short pieces, so a frame only redraws
// the piece the tip is in; every measurement is taken at layout, never on scroll;
// and the flowers are flat shapes with no filters, swapped in once, after load.

type Pt = { x: number; y: number };
/** a waypoint, with the scroll depth at which the vine should have reached it */
type Wp = Pt & { k: number };
type Leaf = { g: SVGGElement; at: number; base: string; s: number };
type Curl = { p: SVGPathElement; at: number; s: number };
type Flower = { el: HTMLElement; at: number; open: boolean };
type Piece = { paths: SVGPathElement[]; from: number; len: number; shown: number };

const SVGNS = "http://www.w3.org/2000/svg";
const LEAF_COLS = ["#1FA35C", "#127A40", "#7FCB6A", "#0C5B33"];
// the junction where the vine meets a cluster, as a share of the cluster's box
const JX = 70 / 240, JY = 90 / 220;
const TEXT = "h1, h2, h3, p, figcaption, li, dt, dd, .lp-chips, .lp-btn";

/** the cubic from b to c on a smooth curve through a, b, c, d (centripetal Catmull-Rom, so it never loops) */
function seg(a: Pt, b: Pt, c: Pt, d: Pt): Pt[] {
  const d1 = Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)) || 1e-3;
  const d2 = Math.sqrt(Math.hypot(c.x - b.x, c.y - b.y)) || 1e-3;
  const d3 = Math.sqrt(Math.hypot(d.x - c.x, d.y - c.y)) || 1e-3;
  const m1 = 3 * d1 * (d1 + d2), m2 = 3 * d3 * (d3 + d2);
  const p1 = (u: "x" | "y") => (d1 * d1 * c[u] - d2 * d2 * a[u] + (2 * d1 * d1 + 3 * d1 * d2 + d2 * d2) * b[u]) / m1;
  const p2 = (u: "x" | "y") => (d3 * d3 * b[u] - d2 * d2 * d[u] + (2 * d3 * d3 + 3 * d3 * d2 + d2 * d2) * c[u]) / m2;
  return [b, { x: p1("x"), y: p1("y") }, { x: p2("x"), y: p2("y") }, c];
}
/** a tendril: a short reach out of the stem that coils into a spiral, in its own coordinates */
function curlPath(r0: number, turns: number) {
  const reach = r0 * 2.6;
  let d = `M0,0 Q${(reach * 0.55).toFixed(1)},${(r0 * 0.15).toFixed(1)} ${reach.toFixed(1)},${(-r0 * 0.1).toFixed(1)}`;
  const cx = reach, cy = -r0 * 1.1, n = 34;
  for (let j = 1; j <= n; j++) {
    const t = j / n, th = Math.PI / 2 - t * turns * 2 * Math.PI, r = r0 * (1 - 0.78 * t);
    d += ` L${(cx + r * Math.cos(th)).toFixed(1)},${(cy + r * Math.sin(th)).toFixed(1)}`;
  }
  return d;
}
function bez(c: Pt[], t: number): Pt {
  const u = 1 - t;
  return { x: u * u * u * c[0].x + 3 * u * u * t * c[1].x + 3 * u * t * t * c[2].x + t * t * t * c[3].x, y: u * u * u * c[0].y + 3 * u * u * t * c[1].y + 3 * u * t * t * c[2].y + t * t * t * c[3].y };
}
/** each cluster's drawing, fetched once and shared by every frame that uses it */
const blooms = new Map<string, Promise<string>>();
const bloomArt = (n: string) => {
  if (!blooms.has(n)) blooms.set(n, fetch(`/home/bloom-${n}.svg`).then((r) => (r.ok ? r.text() : "")).catch(() => ""));
  return blooms.get(n)!;
};
/** how long a piece of the line is, at most, so a frame repaints only a little of it */
const PIECE = 420;
/** a small seeded random, so the leaves land in the same places every time */
function rng(seed: number) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

export function Vine() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    const root = svg?.parentElement;
    if (!svg || !root) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lineLayer = svg.querySelector<SVGGElement>(".lp-vine-lines")!;
    const leafLayer = svg.querySelector<SVGGElement>(".lp-vine-leaves")!;
    let ys: number[] = [], ls: number[] = [], ks: number[] = [], total = 0, rootTop = 0;
    let leaves: Leaf[] = [], curls: Curl[] = [], flowers: Flower[] = [], pieces: Piece[] = [];
    let raf = 0, lastD = -1, gone = false;

    // the flowers' drawings, into every empty cluster box
    for (const el of root.querySelectorAll<HTMLElement>(".lp-bloom[data-n]")) {
      bloomArt(el.dataset.n!).then((html) => { if (!gone && html && !el.firstChild) el.innerHTML = html; });
    }

    const layout = () => {
      const W = root.clientWidth, H = root.scrollHeight;
      const rr = root.getBoundingClientRect();
      rootTop = rr.top + scrollY;
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.style.height = `${H}px`;
      const phone = matchMedia("(max-width: 860px)").matches;
      // the lanes run just outside the frames, which on wide screens are wider than the text column
      const wrap = (root.querySelector(".lp-step .lp-frame") ?? root.querySelector(".lp-step .lp-wrap"))?.getBoundingClientRect();
      const laneL = phone ? 7 : Math.max(10, (wrap?.left ?? 24) - rr.left - 46);
      const laneR = phone ? 7 : Math.min(W - 10, (wrap?.right ?? W - 24) - rr.left + 46);
      // how far above and below a cluster the vine leaves its margin; short on a phone,
      // where the words come close to the edge
      const ap = phone ? 34 : 80;
      const lane = (s: string) => (s === "l" ? laneL : laneR);
      // the words on the page, so no leaf or tendril lands on them
      const words = [...root.querySelectorAll<HTMLElement>(TEXT)].map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left - rr.left - 8, r: r.right - rr.left + 8, t: r.top - rr.top - 8, b: r.bottom - rr.top + 8 };
      });
      const clear = (...ps: Pt[]) => !ps.some((p) => words.some((w) => p.x > w.l && p.x < w.r && p.y > w.t && p.y < w.b));
      const els = [...root.querySelectorAll<HTMLElement>(".lp-bloom")];
      const spots = els.map((el) => {
        const r = el.getBoundingClientRect();
        const side = phone ? "l" : el.dataset.side ?? "l";
        const x = (side === "l" ? r.left + r.width * JX : r.right - r.width * JX) - rr.left;
        // the white gap above this cluster's section: from the end of the last section's
        // content to the first words of this one, where a crossing can run
        const sec = el.closest("section");
        const st = (sec?.getBoundingClientRect().top ?? r.top) - rr.top;
        const prev = sec?.previousElementSibling;
        let gapTop = st - 40;
        if (prev) { const rg = document.createRange(); rg.selectNodeContents(prev); gapTop = Math.max(gapTop, rg.getBoundingClientRect().bottom - rr.top); }
        const firsts = sec ? [...sec.querySelectorAll<HTMLElement>(TEXT)].map((t) => t.getBoundingClientRect().top - rr.top) : [];
        const gapBot = Math.max(gapTop + 60, Math.min(st + 184, ...firsts));
        return { el, side, x, y: r.top - rr.top + r.height * JY, gapTop, gapBot };
      });
      if (!spots.length) return;

      // waypoints: out of the first cluster, down a margin, across in the gaps, into each cluster.
      // Each carries a scroll depth (k): in the margins that is its own height; across a gap
      // it is spread over a longer stretch of scroll than the gap is tall, so the crossing
      // grows steadily instead of shooting over the page.
      const rand = rng(1208);
      const pts: Wp[] = [];
      const add = (x: number, y: number, k = y) => pts.push({ x, y, k: Math.max(k, pts.length ? pts[pts.length - 1].k : -Infinity) });
      let side = spots[0].side;
      add(spots[0].x, spots[0].y);
      add(lane(side), spots[0].y + ap);
      let flip = 1;
      const sway = (to: number) => {
        // a gentle wander down the margin, so the line looks grown rather than ruled
        const from = pts[pts.length - 1].y;
        const n = Math.floor((to - from) / 280);
        for (let i = 1; i <= n; i++) { flip = -flip; add(lane(side) + flip * (phone ? 3 : 9 + rand() * 9), from + ((to - from) * i) / (n + 1)); }
      };
      const cross = (to: string, gapTop: number, gapBot: number) => {
        // over the gap in a loose meander, the way a runner hangs between two posts
        const xa = lane(side), xb = lane(to), dir = Math.sign(xb - xa), span = Math.abs(xb - xa);
        const gap = gapBot - gapTop, amp = Math.min(18, gap * 0.08);
        const y0 = gapTop + gap * 0.3, y1 = gapTop + gap * 0.66, k0 = y0 - 150, k1 = y1 + 150;
        add(xa, y0 - 80, k0 - 60);
        const n = Math.max(2, Math.round(span / 230));
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const wave = i === 0 || i === n ? 0 : (i % 2 ? -1 : 1) * amp * (0.5 + rand() * 0.5);
          add(xa + dir * (70 + (span - 140) * t), y0 + (y1 - y0) * t + wave, k0 + (k1 - k0) * t);
        }
        add(xb, y1 + 80, k1 + 60);
        side = to;
      };
      for (const s of spots.slice(1)) {
        if (s.side !== side) { sway(s.gapTop + (s.gapBot - s.gapTop) * 0.3 - 110); cross(s.side, s.gapTop, s.gapBot); }
        sway(s.y - ap - 30);
        add(lane(side), s.y - ap);
        add(s.x, s.y);
        add(lane(side), s.y + ap);
      }
      const end = pts[pts.length - 1];
      add(end.x + (side === "l" ? 6 : -6), end.y + 150);

      // the line, in short pieces, and its own measure of length against scroll depth
      ys = [pts[0].y]; ls = [0]; ks = [pts[0].k];
      const xs = [pts[0].x];
      const atWp = [0];
      let len = 0;
      const cuts: { d: string; from: number; len: number }[] = [];
      let cur = { d: `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`, from: 0, len: 0 };
      for (let i = 0; i < pts.length - 1; i++) {
        const P = pts[i], Q = pts[i + 1];
        const A = pts[i - 1] ?? { x: 2 * P.x - Q.x, y: 2 * P.y - Q.y };
        const B = pts[i + 2] ?? { x: 2 * Q.x - P.x, y: 2 * Q.y - P.y };
        const c = seg(A, P, Q, B);
        const n = Math.max(8, Math.ceil(Math.hypot(Q.x - P.x, Q.y - P.y) / 10));
        let prev = c[0], segLen = 0;
        for (let j = 1; j <= n; j++) {
          const p = bez(c, j / n);
          const step = Math.hypot(p.x - prev.x, p.y - prev.y);
          len += step; segLen += step;
          ls.push(len); ys.push(p.y); xs.push(p.x); ks.push(P.k + (Q.k - P.k) * (j / n));
          prev = p;
        }
        atWp.push(len);
        cur.d += `C${c[1].x.toFixed(1)},${c[1].y.toFixed(1)} ${c[2].x.toFixed(1)},${c[2].y.toFixed(1)} ${c[3].x.toFixed(1)},${c[3].y.toFixed(1)}`;
        cur.len += segLen;
        if (cur.len >= PIECE || i === pts.length - 2) {
          cuts.push(cur);
          cur = { d: `M${Q.x.toFixed(1)},${Q.y.toFixed(1)}`, from: len, len: 0 };
        }
      }
      total = len;
      // each piece is drawn by its own dash, measured in the same units as the scroll
      lineLayer.replaceChildren();
      pieces = cuts.map((c) => {
        const g = document.createElementNS(SVGNS, "g");
        const paths = ["is-stem", "is-shine"].map((k) => {
          const p = document.createElementNS(SVGNS, "path");
          p.setAttribute("class", `lp-vine-line ${k}`);
          p.setAttribute("d", c.d);
          p.setAttribute("pathLength", c.len.toFixed(2));
          p.style.strokeDasharray = `${c.len.toFixed(2)} ${(c.len + 2).toFixed(2)}`;
          p.style.strokeDashoffset = (c.len + 1).toFixed(2);
          g.appendChild(p);
          return p;
        });
        lineLayer.appendChild(g);
        return { paths, from: c.from, len: c.len, shown: 0 };
      });
      // leaves along the vine, kept clear of the clusters, alternating sides; now and then a tendril
      const near = pts.flatMap((p, i) => (spots.some((s) => s.x === p.x && s.y === p.y) ? [atWp[i]] : []));
      leafLayer.replaceChildren();
      leaves = [];
      curls = [];
      const tangent = (i: number) => (Math.atan2(ys[i] - ys[i - 1], xs[i] - xs[i - 1]) * 180) / Math.PI;
      /** a point reach px from sample i, at angle a */
      const out = (i: number, a: number, reach: number): Pt => ({ x: xs[i] + Math.cos((a * Math.PI) / 180) * reach, y: ys[i] + Math.sin((a * Math.PI) / 180) * reach });
      const addCurl = (i: number, a: number, r0: number, mirror: boolean, lead = 0) => {
        if (!clear(out(i, a, r0 * 1.5), out(i, a, r0 * 3.2))) return;
        const path = document.createElementNS(SVGNS, "path");
        path.setAttribute("d", curlPath(r0, 1.6));
        path.setAttribute("class", "lp-vine-curl");
        path.setAttribute("pathLength", "1");
        path.setAttribute("transform", `translate(${xs[i].toFixed(1)} ${ys[i].toFixed(1)}) rotate(${a.toFixed(1)})${mirror ? " scale(1 -1)" : ""}`);
        leafLayer.appendChild(path);
        curls.push({ p: path, at: ls[i] - lead, s: -1 });
      };
      let next = 120, nextCurl = 420;
      flip = 1;
      for (let i = 1; i < ls.length; i++) {
        if (ls[i] >= nextCurl) {
          nextCurl = ls[i] + 520 + rand() * 300;
          if (!near.some((n) => Math.abs(n - ls[i]) < 140)) addCurl(i, tangent(i) + flip * 52, phone ? 6 : 8 + rand() * 3, flip > 0);
        }
        if (ls[i] < next) continue;
        next = ls[i] + (phone ? 150 : 170) + rand() * 90;
        if (near.some((n) => Math.abs(n - ls[i]) < 110)) continue;
        const a = tangent(i) + flip * (50 + rand() * 20);
        flip = -flip;
        const sz = (phone ? 0.7 : 1) * (0.8 + rand() * 0.45);
        if (!clear(out(i, a, 11 * sz), out(i, a, 22 * sz))) continue;
        const g = document.createElementNS(SVGNS, "g");
        const base = `translate(${xs[i].toFixed(1)} ${ys[i].toFixed(1)}) rotate(${a.toFixed(1)})`;
        const col = LEAF_COLS[Math.floor(rand() * LEAF_COLS.length)];
        const L = 22 * sz, w = L * 0.36;
        g.innerHTML = `<path d="M0,0 C${(L * 0.25).toFixed(1)},${(-w).toFixed(1)} ${(L * 0.75).toFixed(1)},${(-w * 0.7).toFixed(1)} ${L.toFixed(1)},0 C${(L * 0.7).toFixed(1)},${(w * 0.75).toFixed(1)} ${(L * 0.25).toFixed(1)},${w.toFixed(1)} 0,0Z" fill="${col}"/><path d="M${(L * 0.1).toFixed(1)},0 L${(L * 0.85).toFixed(1)},0" stroke="#C3DF63" stroke-width="1" stroke-linecap="round" opacity="0.7"/>`;
        leafLayer.appendChild(g);
        leaves.push({ g, at: ls[i], base, s: -1 });
      }
      // the growing tip ends in a curl
      addCurl(ls.length - 1, tangent(ls.length - 1) - (side === "l" ? 20 : -20), phone ? 7 : 10, side !== "l", 90);
      const was = new Map(flowers.map((f) => [f.el, f.open]));
      flowers = spots.map((s, i) => ({ el: s.el, at: near[i] ?? 0, open: was.get(s.el) ?? false }));
      lastD = -1;
      draw();
    };

    /** how much of the vine is drawn: the length whose scroll depth is 62% down the window */
    const drawnAt = () => {
      if (calm) return total;
      const target = scrollY - rootTop + innerHeight * 0.62;
      if (!ks.length || target <= ks[0]) return 0;
      if (target >= ks[ks.length - 1]) return total;
      let lo = 0, hi = ks.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ks[m] <= target) lo = m; else hi = m; }
      const t = ks[hi] === ks[lo] ? 0 : (target - ks[lo]) / (ks[hi] - ks[lo]);
      return ls[lo] + (ls[hi] - ls[lo]) * t;
    };

    const draw = () => {
      raf = 0;
      const D = drawnAt();
      if (Math.abs(D - lastD) < 0.25) return;
      lastD = D;
      // only the pieces whose drawn length changed are touched: usually just the one at the tip
      for (const pc of pieces) {
        const shown = Math.max(0, Math.min(pc.len, D - pc.from));
        if (Math.abs(shown - pc.shown) < 0.25 && !(shown === pc.len && pc.shown !== pc.len) && !(shown === 0 && pc.shown !== 0)) continue;
        pc.shown = shown;
        const off = (shown <= 0 ? pc.len + 1 : pc.len - shown).toFixed(2);
        for (const p of pc.paths) p.style.strokeDashoffset = off;
      }
      for (const l of leaves) {
        const s = Math.max(0, Math.min(1, (D - l.at) / 70));
        if (Math.abs(s - l.s) < 0.01 && !(s === 1 && l.s !== 1) && !(s === 0 && l.s !== 0)) continue;
        l.s = s;
        // a leaf unfurls from its base: it grows and swings out from against the stem
        l.g.setAttribute("transform", `${l.base} rotate(${((1 - s) * -60).toFixed(1)}) scale(${(0.02 + s * 0.98).toFixed(3)})`);
      }
      for (const c of curls) {
        // a tendril uncoils from the stem outwards once the vine has passed it
        const s = Math.max(0, Math.min(1, (D - c.at) / 90));
        if (Math.abs(s - c.s) < 0.01 && !(s === 1 && c.s !== 1) && !(s === 0 && c.s !== 0)) continue;
        c.s = s;
        c.p.style.strokeDashoffset = (1 - s).toFixed(3);
        c.p.style.visibility = s > 0 ? "visible" : "hidden";
      }
      // a cluster grows once the vine reaches it, and folds away if the vine draws back
      // well past it, so a scroll that hovers at the point doesn't flicker it
      for (const f of flowers) {
        const open = calm || (f.open ? D > Math.max(0, f.at - 60) : D >= f.at + 1);
        if (open === f.open) continue;
        f.open = open;
        f.el.toggleAttribute("data-open", open);
      }
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(draw); };
    let pending = 0;
    const relayout = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { layout(); }); };

    layout();
    // lazy screenshots and fonts change the page's height: lay the vine out again when they do
    const ro = new ResizeObserver(relayout);
    ro.observe(root);
    if (!calm) addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", relayout);
    return () => { gone = true; ro.disconnect(); removeEventListener("scroll", ask); removeEventListener("resize", relayout); cancelAnimationFrame(raf); cancelAnimationFrame(pending); };
  }, []);
  return (
    <svg ref={ref} className="lp-vine" aria-hidden="true" focusable="false">
      <g className="lp-vine-lines" />
      <g className="lp-vine-leaves" />
    </svg>
  );
}
