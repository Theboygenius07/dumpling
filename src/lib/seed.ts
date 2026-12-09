import type { Attachment, Feedback, Link, Script, Store, Tester, Verdict } from "./types";

// The product under test is chalk, an AI teaching whiteboard. The cycle is made
// up: every tester and note is invented, and the scripts use only chalk's public
// feature names ("Draw it", "Plan my course", "Replay"). It is messy the way real
// UAT feedback is: one bug reported several ways, notes too thin to fix from,
// ideas mixed in with bugs.

export const testers: Tester[] = [
  { id: "t_ada", name: "Ada Okafor", env: { browser: "Chrome 141", os: "macOS 26", device: "MacBook Air" } },
  { id: "t_bayo", name: "Bayo Adeyemi", env: { browser: "Safari 26", os: "macOS 26", device: "MacBook Pro" } },
  { id: "t_chen", name: "Chen Wei", env: { browser: "Edge 141", os: "Windows 11", device: "Surface Laptop" } },
  { id: "t_dami", name: "Dami Bello", env: { browser: "Chrome 141", os: "Windows 11", device: "Dell XPS" } },
  { id: "t_esme", name: "Esme Hart", env: { browser: "Firefox 144", os: "Windows 11", device: "ThinkPad" } },
  { id: "t_femi", name: "Femi Lawal", env: { browser: "Safari 26", os: "iPadOS 26", device: "iPad Air" } },
  { id: "t_grace", name: "Grace Mensah", env: { browser: "Safari 26", os: "macOS 26", device: "MacBook Air" } },
];

export const scripts: Script[] = [
  {
    id: "s_board",
    title: "Draw your first board",
    area: "Board",
    steps: [
      { id: "b1", n: 1, action: "Sign in to chalk.", expected: "You land on Home." },
      { id: "b2", n: 2, action: "Type “How do vaccines train the immune system?” and press Draw it.", expected: "The cursor starts placing the first section within 10 seconds." },
      { id: "b3", n: 3, action: "Wait for the board to finish drawing.", expected: "Every section appears with its diagrams, and chalk offers the walkthrough." },
      { id: "b4", n: 4, action: "Press play on the walkthrough.", expected: "The cursor walks each section in order and reads it aloud." },
      { id: "b5", n: 5, action: "Circle one diagram with the pen and ask “what does this mean?”", expected: "The answer is about the part you circled, and the circle stays visible while it answers." },
      { id: "b6", n: 6, action: "Press Share and open the link in a private window.", expected: "The board opens for someone who is not signed in." },
    ],
  },
  {
    id: "s_course",
    title: "Plan a course",
    area: "Learn",
    steps: [
      { id: "c1", n: 1, action: "Open Learn, press Plan my course and enter “Intro to statistics”.", expected: "A course plan with lessons appears." },
      { id: "c2", n: 2, action: "Open lesson 1.", expected: "The lesson opens on a board and starts teaching." },
      { id: "c3", n: 3, action: "Finish the quiz at the end of the lesson.", expected: "You see your score and which answers were wrong." },
    ],
  },
  {
    id: "s_replay",
    title: "Replay a board",
    area: "Replay",
    steps: [
      { id: "v1", n: 1, action: "Open a finished board and press Replay.", expected: "The board redraws stroke by stroke, with the narration." },
      { id: "v2", n: 2, action: "Export the replay as a video.", expected: "A video of the whole lesson is ready within two minutes." },
      { id: "v3", n: 3, action: "Play the video to the end.", expected: "The video covers the whole lesson." },
    ],
  },
];

type Raw = [tester: string, script: string | null, step: string | null, verdict: Verdict, text: string, minutesAgo: number];

// Grouped here for the reader; the tool never sees this grouping.
const raw: Raw[] = [
  // One bug, many reports: the board never finishes drawing on Safari.
  ["t_bayo", "s_board", "b3", "failed", "Pressed Draw it, the little cursor moved around for ages and nothing ever came up on the board. I waited about 3 minutes then gave up.", 410],
  ["t_femi", "s_board", "b3", "failed", "stuck loading", 380],
  ["t_esme", "s_board", "b3", "failed", "Board never finished. The cursor kept circling and no sections appeared. Console showed “WebSocket closed (1006)” right before it stalled.", 300],
  ["t_chen", "s_board", "b2", "failed", "nothing happened when i clicked draw it", 260],
  ["t_ada", "s_board", "b3", "off", "The board took forever. First section showed up after about 40 seconds, but then the rest came and it finished fine.", 240],
  ["t_femi", "s_board", "b2", "failed", "Tried again on the iPad. Cursor appears, then it just sits there. Same thing happened yesterday.", 120],

  // Share link asks a signed-out person to sign in.
  ["t_ada", "s_board", "b6", "failed", "The share link asks my friend to sign in instead of showing the board.", 230],
  ["t_dami", "s_board", "b6", "failed", "Sent the link to my sister, she got a sign-in page. Opened it myself in incognito: same, “Sign in to chalk”.", 150],

  ["t_chen", "s_board", "b4", "failed", "If you press play twice the narration starts again on top of itself, two voices at once.", 200],
  ["t_esme", "s_board", "b5", "failed", "I circled the graph but the answer explained the table next to it instead.", 190],
  ["t_dami", "s_course", "c3", "failed", "Quiz said 0/5 but I'm sure at least 3 were right. When I opened the answers, my picks were marked green.", 140],
  ["t_bayo", "s_replay", "v3", "failed", "The video stops before the end. The last section (about 20 seconds) is missing.", 100],

  // Thin evidence: not enough to start from yet.
  ["t_chen", "s_course", "c1", "off", "weird", 170],
  ["t_femi", "s_replay", "v1", "failed", "doesn't work", 90],

  // An idea, not a bug.
  ["t_femi", "s_replay", "v3", "idea", "Could the video have captions? I'd like to play it in class with the sound off.", 80],

  // Ideas, not bugs.
  ["t_ada", "s_board", "b3", "idea", "Would love to export the board as a PDF to hand out.", 220],
  ["t_chen", null, null, "idea", "Can I print a board for my class? Some of my students don't have laptops.", 160],
  ["t_esme", null, null, "idea", "Dark mode please, I study at night.", 130],
  ["t_dami", "s_board", "b4", "idea", "Let me pick the narrator's voice, a slower one would help me.", 110],

  // A question, and praise.
  ["t_dami", "s_board", "b3", "off", "Is the board saved automatically or do I need to press something?", 70],
  ["t_bayo", "s_board", "b4", "worked", "Honestly the walkthrough cursor is delightful, it feels like someone is teaching me.", 60],
];

export function seed(): Store {
  const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const feedback: Feedback[] = raw.map(([testerId, scriptId, stepId, verdict, text, m], i) => ({
    id: `f_${String(i + 1).padStart(2, "0")}`,
    testerId,
    scriptId,
    stepId,
    verdict,
    text,
    at: at(m),
    source: "tester",
    sameAs: null,
    analysis: null,
    status: "new",
    groupId: null,
    ticketId: null,
    messages: [],
  }));
  return {
    cycle: {
      id: "cy_1",
      name: "chalk beta · UAT cycle 1",
      product: "chalk",
      productAbout: "an AI teaching whiteboard",
      ticketPrefix: "CH",
      productUrl: "",
      startedAt: at(60 * 26),
      endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    },
    testers,
    scripts,
    feedback,
    links: [],
    groups: [],
    tickets: [],
    decisions: [],
    nextTicket: 101,
    manager: "Sam (UAT manager)",
  };
}

// ---------- what the widget captured ----------
// Two notes sent from inside chalk with the feedback widget, and a screenshot a
// tester added to their own note. The demo's reading was cached once, so these
// are placed by hand where Dumpling put their twins: the same groups, with the
// working shown. Times in the logs are milliseconds before the note was sent.

/** Sample attachments, the same for every copy of the demo. Pictures and the replay are static files. */
export const DEMO_MEDIA: Record<string, { kind: Attachment["kind"]; href?: string; data?: unknown[] }> = {
  demo_board_shot: { kind: "screenshot", href: "/demo/capture/board-stuck.jpg" },
  demo_board_replay: { kind: "replay", href: "/demo/capture/board-replay.json" },
  demo_board_console: {
    kind: "console",
    data: [
      { t: -52400, level: "warn", msg: "[board] first section took 12.4s to place" },
      { t: -31050, level: "error", msg: "WebSocket closed (1006) /api/boards/b_7hq2/stream" },
      { t: -31020, level: "warn", msg: "[board] stream lost, trying again in 2s (1 of 3)" },
      { t: -28870, level: "error", msg: "WebSocket closed (1006) /api/boards/b_7hq2/stream" },
      { t: -24800, level: "error", msg: "Unhandled rejection: Cannot read properties of undefined (reading 'sections')" },
    ],
  },
  demo_board_network: {
    kind: "network",
    data: [
      { t: -31100, method: "GET", url: "/api/boards/b_7hq2/stream", status: 0, ms: 30012 },
      { t: -26400, method: "POST", url: "/api/boards/b_7hq2/sections", status: 502, ms: 8211 },
    ],
  },
  demo_share_shot: { kind: "screenshot", href: "/demo/capture/share-signin.jpg" },
  demo_share_console: { kind: "console", data: [{ t: -5900, level: "warn", msg: "Not signed in, sending to /signin" }] },
  demo_share_network: {
    kind: "network",
    data: [
      { t: -6200, method: "GET", url: "/api/boards/shared/k2v9", status: 401, ms: 184 },
      { t: -6010, method: "GET", url: "/api/session", status: 401, ms: 92 },
    ],
  },
};

const att = (id: string, label: string, bytes: number): Attachment => ({ id, kind: DEMO_MEDIA[id]!.kind, bytes, at: "", label });

const appUsers: Tester[] = [
  { id: "u_mia", name: "Mia Clarke", env: { browser: "Chrome 142", os: "macOS 26", device: "Mac" } },
  { id: "u_jonah", name: "Jonah Reid", env: { browser: "Safari 26", os: "iOS", device: "iPhone" } },
];

/** Adds the widget's notes to a demo store, once. Safe to call on a store that already has them. */
export function demoCapture(s: Store) {
  if (s.feedback.some((f) => f.id.startsWith("fa_"))) return;
  const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const twin = (id: string) => s.feedback.find((f) => f.id === id);
  const board = twin("f_03"), share = twin("f_08");
  if (!board?.analysis || !share?.analysis) return;
  for (const t of appUsers) if (!s.testers.some((x) => x.id === t.id)) s.testers.push(t);

  const notes: { f: Feedback; like: Feedback; link: Omit<Link, "a" | "b"> }[] = [
    {
      like: board,
      f: {
        id: "fa_01", testerId: "u_mia", scriptId: null, stepId: null, verdict: "failed",
        text: "Board stopped drawing after the first section. The pen keeps circling and nothing else appears. Refreshing didn’t help.",
        at: at(48), source: "app",
        origin: { sourceId: "src_web", page: "https://chalk.example/board/b_7hq2", rating: null, errors: ["WebSocket closed (1006) /api/boards/b_7hq2/stream", "Cannot read properties of undefined (reading 'sections')"] },
        attachments: [att("demo_board_shot", "1440×900", 45_481), att("demo_board_console", "3 errors", 640), att("demo_board_network", "2 failed requests", 260), att("demo_board_replay", "31s", 80_828)],
        sameAs: null,
        analysis: { ...board.analysis, summary: "The board stopped drawing after the first section while the cursor kept circling.", actual: "Only the first section appeared; the cursor kept circling, and the app logged “WebSocket closed (1006)” twice before a failed request to place sections.", facts: ["stopped after the first section", "cursor kept circling", "WebSocket closed (1006) twice", "POST /sections returned 502"], evidence: "strong", missing: [], by: "rules" },
        embedding: board.embedding, status: "new", groupId: board.groupId, ticketId: null, messages: [],
      },
      link: {
        score: 0.86, textScore: 0.81, sameStep: false, testerSaid: false, verdict: "same",
        same: ["Both say the board stops drawing while the cursor keeps circling.", "Both show “WebSocket closed (1006)” just before it stalls."],
        differ: ["Mia was on Chrome on a Mac, so this isn’t only Safari or Firefox."],
        by: "rules",
      },
    },
    {
      like: share,
      f: {
        id: "fa_02", testerId: "u_jonah", scriptId: null, stepId: null, verdict: "failed",
        text: "Shared a board with my class and the link asks them to sign in. Checked on my phone, same.",
        at: at(22), source: "app",
        origin: { sourceId: "src_web", page: "https://chalk.example/s/k2v9", rating: null, errors: [] },
        attachments: [att("demo_share_network", "2 failed requests", 180), att("demo_share_console", "1 line", 90)],
        sameAs: null,
        analysis: { ...share.analysis, summary: "A shared board link asks students to sign in, on a phone as well.", actual: "The share link showed a sign-in page; the board request returned 401.", facts: ["share link asks to sign in", "on an iPhone", "GET /api/boards/shared returned 401"], evidence: "strong", missing: [], by: "rules" },
        embedding: share.embedding, status: "new", groupId: share.groupId, ticketId: null, messages: [],
      },
      link: {
        score: 0.88, textScore: 0.83, sameStep: false, testerSaid: false, verdict: "same",
        same: ["Both say the share link shows a sign-in page instead of the board."],
        differ: ["Jonah opened it on a phone, Dami on a laptop."],
        by: "rules",
      },
    },
  ];
  for (const { f, like, link } of notes) {
    s.feedback.push(f);
    const g = s.groups.find((x) => x.id === like.groupId);
    if (g && !g.memberIds.includes(f.id)) g.memberIds.push(f.id);
    const [a, b] = like.id < f.id ? [like.id, f.id] : [f.id, like.id];
    s.links.push({ a, b, ...link });
  }
  // Dami added a picture of what they saw to their own note.
  share.attachments ??= [att("demo_share_shot", "1280×800", 18_750)];
  const src = s.sources?.find((x) => x.id === "src_web");
  if (src) { src.count += notes.length; src.lastAt = notes[notes.length - 1]!.f.at; }
}
