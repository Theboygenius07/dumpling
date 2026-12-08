// Email goes through Resend when RESEND_API_KEY is set. Without it, messages are
// written to the server log and the caller gets the link back, so a manager can
// copy an invite or a reset link by hand on a developer's machine.
import { CONTACT_EMAIL } from "./contact";

// Resend only sends from a domain you have verified with it. Until MAIL_FROM is set to one,
// its shared test sender is used, which only delivers to the Resend account's own address.
const FROM = () => process.env.MAIL_FROM || "Dumpling <onboarding@resend.dev>";
export const mailOn = () => !!process.env.RESEND_API_KEY;

type Mail = { to: string; subject: string; lines: string[]; action?: { label: string; url: string }; footer?: string };

function html(m: Mail) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const p = m.lines.map((l) => `<p style="margin:0 0 14px;font:15px/1.55 -apple-system,Segoe UI,Inter,sans-serif;color:#1c1c1a">${esc(l)}</p>`).join("");
  const btn = m.action
    ? `<p style="margin:22px 0"><a href="${m.action.url}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#1c1c1a;color:#fff;text-decoration:none;font:600 14px -apple-system,Segoe UI,Inter,sans-serif">${esc(m.action.label)}</a></p><p style="margin:0 0 14px;font:12px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#75746f">Or paste this link: ${esc(m.action.url)}</p>`
    : "";
  const foot = `<p style="margin:28px 0 0;font:12px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#75746f">${esc(m.footer ?? "Dumpling: user acceptance testing, from first test to sign-off.")}</p>`;
  return `<div style="max-width:520px;margin:0 auto;padding:32px 24px">${p}${btn}${foot}</div>`;
}

export async function send(m: Mail): Promise<{ sent: boolean }> {
  const text = [...m.lines, m.action ? `${m.action.label}: ${m.action.url}` : "", m.footer ?? ""].filter(Boolean).join("\n\n");
  if (!mailOn()) {
    console.log(`[dumpling] email (not sent, no RESEND_API_KEY) to ${m.to}: ${m.subject}\n${text}`);
    return { sent: false };
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: FROM(), reply_to: CONTACT_EMAIL, to: m.to, subject: m.subject, html: html(m), text }),
  }).catch(() => null);
  if (!r?.ok) console.error("[dumpling] email failed:", r?.status, await r?.text().catch(() => ""));
  return { sent: !!r?.ok };
}

const ROLE_WORDS = { manager: "manage UAT for", tester: "test", developer: "pick up tickets for" } as const;

export const inviteMail = (to: string, by: string, product: string, role: keyof typeof ROLE_WORDS, url: string) =>
  send({
    to,
    subject: `${by} invited you to ${role === "tester" ? "test" : "join"} ${product} on Dumpling`,
    lines: [`Hi,`, `${by} has invited you to ${ROLE_WORDS[role]} ${product} on Dumpling.`, role === "tester" ? "You’ll follow a short script and say how each step went, in your own words. Every note is read by a person, and you’ll hear what happened to it." : "Dumpling folds feedback from every tester into clear cases, and a person decides every step."],
    action: { label: "Accept the invitation", url },
  });

export const resetMail = (to: string, url: string) =>
  send({
    to,
    subject: "Reset your Dumpling password",
    lines: ["Hi,", "Someone asked to reset the password for this email on Dumpling. If it was you, choose a new one below. The link works for 1 hour.", "If it wasn’t you, ignore this email: your password stays the same."],
    action: { label: "Choose a new password", url },
  });

export const welcomeMail = (to: string, name: string, url: string) =>
  send({
    to,
    subject: "Welcome to Dumpling",
    lines: [`Hi ${name.split(" ")[0]},`, "Your team is set up. Next: write the steps your testers will follow, then invite them. Every note they send is read, folded with the same problem from other testers, and waits for a person to decide."],
    action: { label: "Open Dumpling", url },
  });

export const joinRequestMail = (to: string, who: string, email: string, team: string, note: string, url: string) =>
  send({
    to,
    subject: `${who} asked to join ${team} on Dumpling`,
    lines: ["Hi,", `${who} (${email}) signed up with your company address and asked to join ${team}.`, ...(note ? [`They wrote: “${note}”`] : []), "Nobody joins on their address alone. Choose their role and which products they can see, or decline."],
    action: { label: "Review the request", url },
  });

export const joinDecidedMail = (to: string, team: string, approved: boolean, url: string) =>
  send({
    to,
    subject: approved ? `You’re in: ${team} on Dumpling` : `About your request to join ${team}`,
    lines: approved
      ? ["Hi,", `A manager at ${team} let you in. Your products are waiting for you.`]
      : ["Hi,", `A manager at ${team} didn’t approve your request this time. If you think that’s a mistake, ask them directly, or start a team of your own.`],
    action: { label: approved ? "Open Dumpling" : "Start your own team", url },
  });
