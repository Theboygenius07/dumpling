import { contextFor, draftReply, draftTicket } from "@/lib/ai";
import { capital, greet } from "@/lib/decide";
import { access } from "@/lib/access";
import { withAi } from "@/lib/aigate";
import { change, read } from "@/lib/store";
import { clip } from "@/lib/ticketText";
import type { Store, TicketDraft } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Drafts only. Nothing here is sent or created; the review screen shows the
// draft for a person to edit and approve.

/** A greeting someone, or the model, wrote at the start anyway. */
const GREETING = /^\s*(hi|hello|hey|dear)\b[^,\n]*,\s*/i;

/** What a manager typed, as a sentence: a capital at the start, a full stop at the end. */
function sentence(t: string) {
  const x = t.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!x) return "";
  return capital(/[.!?…]$/.test(x) ? x : `${x}.`);
}

function ticketInput(s: Store, ids: string[]) {
  return ids
    .map((id) => {
      const f = s.feedback.find((x) => x.id === id)!;
      const c = contextFor(f, s.testers, s.scripts);
      const answers = f.messages.filter((m) => m.from === "tester").map((m) => m.text).join(" · ");
      return [
        `Report ${f.id} from ${c.tester?.name} (${c.tester?.env.browser}, ${c.tester?.env.os}, ${c.tester?.env.device})`,
        c.script ? `Script "${c.script.title}", steps so far:\n${c.script.steps.filter((x) => !c.step || x.n <= c.step.n).map((x) => `  ${x.n}. ${x.action} (expected: ${x.expected})`).join("\n")}` : "",
        `Marked: ${f.verdict}. Wrote: """${f.text}"""`,
        answers ? `Follow-up answers: ${answers}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
}

function ruleTicket(s: Store, ids: string[]): TicketDraft & { credits: Record<string, string> } {
  const fs = ids.map((id) => s.feedback.find((x) => x.id === id)!);
  const f = fs[0]!;
  const c = contextFor(f, s.testers, s.scripts);
  const envs = [...new Set(fs.map((x) => s.testers.find((t) => t.id === x.testerId)?.env.browser).filter(Boolean))];
  return {
    title: clip(f.analysis?.summary ?? f.text, 100).replace(/\.$/, ""),
    severity: f.analysis?.severity ?? "major",
    severityWhy: f.analysis?.severityWhy ?? "",
    steps: c.script ? c.script.steps.filter((x) => !c.step || x.n <= c.step.n).map((x) => x.action) : [],
    expected: c.step?.expected ?? "",
    actual: fs.map((x) => x.analysis?.actual || x.text).join(" "),
    notes: `Seen on: ${envs.join(", ")}.`,
    credits: Object.fromEntries(fs.map((x) => [x.id, x.analysis?.facts[0] ?? ""])),
  };
}

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  return withAi(a.ws, () => draft(req, a.ws));
}

async function draft(req: Request, ws: string) {
  const b = (await req.json().catch(() => null)) as { groupId?: string; feedbackId?: string; purpose?: string; fresh?: boolean; reason?: string; greet?: boolean } | null;
  if (!b) return Response.json({ message: "Nothing to draft." }, { status: 400 });
  if (b.groupId) {
    const out = await change(ws, async (s) => {
      const g = s.groups.find((x) => x.id === b.groupId);
      if (!g) throw new Error("No such group");
      if (g.draft && !b.fresh) return g.draft;
      const ai = await draftTicket(ticketInput(s, g.memberIds));
      g.draft = ai ? { ...ai, by: "model" } : { ...ruleTicket(s, g.memberIds), by: "rules" };
      return g.draft;
    });
    return Response.json(out);
  }

  if (b.feedbackId && b.purpose) {
    const s = await read(ws);
    const f = s?.feedback.find((x) => x.id === b.feedbackId);
    if (!s || !f) return Response.json({ message: "That note isn’t here any more." }, { status: 404 });
    const g = s.groups.find((x) => x.id === f.groupId);
    const c = contextFor(f, s.testers, s.scripts);
    const reason = sentence(b.reason ?? "");
    const input = [
      `Tester: ${c.tester?.name}. Step: ${c.step ? `${c.step.action} (expected: ${c.step.expected})` : "free feedback"}.`,
      `They wrote: """${f.text}"""`,
      f.analysis?.missing.length ? `What a developer still needs: ${f.analysis.missing.join("; ")}` : "",
      b.purpose === "idea" && g ? `Ideas backlog theme: "${g.title}". ${g.memberIds.length > 1 ? `Exactly ${g.memberIds.length - 1} OTHER tester${g.memberIds.length > 2 ? "s" : ""} asked for something similar.` : "No one else has asked for this yet."} The same message goes to everyone who asked, so don't describe their idea in detail.` : "",
      reason ? `Facts to use: ${reason}` : "",
      "Do not start with a greeting or their name; that is added for you. Start with a capital letter.",
    ]
      .filter(Boolean)
      .join("\n");
    const out = await draftReply(b.purpose, input);
    const fallback: Record<string, string> = {
      ask: f.analysis?.question || "Thanks for flagging this. What did you see on screen when it went wrong?",
      idea: `Thank you. This is a feature idea rather than a bug, so it’s gone into the ideas backlog${g && g.memberIds.length > 1 ? ` with ${g.memberIds.length - 1} ${g.memberIds.length === 2 ? "other who" : "others who"} asked for the same` : ""}. The product team reads it before planning.`,
      "not-a-bug": reason
        ? `Thanks for noticing this. It works this way on purpose. ${reason} We’ll look at making that clearer.`
        : "Thanks for noticing this. It works this way on purpose, and we’ll look at making that clearer.",
      answer: reason ? `Good question. ${reason}` : "Good question. Here’s how it works.",
      thank: "Thank you, that’s lovely to hear. It’s been passed to the team who built it.",
    };
    const text = capital((out?.text ?? fallback[b.purpose] ?? "").trim().replace(GREETING, ""));
    // Replies show their greeting in the editor, so what a manager reads is what is sent. Questions go without one.
    const name = c.tester?.name.split(" ")[0] ?? "there";
    const greeted = b.purpose !== "ask" && b.greet !== false && text ? greet(name, text) : text;
    return Response.json({ text: greeted, options: out?.options?.length ? out.options : b.purpose === "ask" ? f.analysis?.options ?? [] : [] });
  }
  return Response.json({ message: "Nothing to draft." }, { status: 400 });
}
