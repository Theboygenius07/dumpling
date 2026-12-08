import { aiGate } from "./ai";
import { aiAllowance, chargeAi } from "./teams";

// Opens the AI for one workspace's request, if its team's plan includes AI and
// the month's allowance isn't spent. Everything inside fn() that would call the
// model falls back to plain rules otherwise.
export async function withAi<T>(ws: string, fn: () => Promise<T>): Promise<T> {
  const a = await aiAllowance(ws).catch(() => null);
  return aiGate.run({ allowed: !!a?.allowed, calls: 0 }, fn);
}

/** A note the model read counts once against the team's monthly allowance. */
export async function chargeNote(ws: string, by: "model" | "rules" | undefined) {
  if (by !== "model") return;
  const a = await aiAllowance(ws).catch(() => null);
  if (a) await chargeAi(a.teamId, 1);
}

// The live "what Dumpling understood" preview runs as a tester types. It isn't
// charged as a note, so it is rate-limited per person instead.
const recent = new Map<string, number[]>();
export function previewAllowed(userId: string, perHour = 80): boolean {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= perHour) return false;
  list.push(now);
  recent.set(userId, list);
  return true;
}
