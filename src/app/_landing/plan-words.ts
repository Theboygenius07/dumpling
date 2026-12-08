import { fmtLimit, planOf, type Plan } from "@/lib/plans";

// Prices and limits in words, all read from PLANS, so the home page, the pricing
// page and billing always say the same thing.

export const free = planOf("free"), team = planOf("team"), business = planOf("business"), enterprise = planOf("enterprise");

export const money = (n: number) => `£${Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toFixed(2)}`;

/** What paying yearly saves, in months, read from Team's 2 prices. */
export const FREE_MONTHS = team.monthly && team.yearly ? Math.round(12 - (team.yearly * 12) / team.monthly) : 0;

/** A plan's monthly allowance of AI-read notes. Enterprise's is where it starts. */
export const notes = (p: Plan) => `${fmtLimit(p.aiNotes)}${p.monthly === null ? "+" : ""}`;

/** The monthly price of each manager beyond those a plan includes. */
export const each = (p: Plan, yearly: boolean) => (p.extraManager ? money(yearly ? p.extraManager.yearly : p.extraManager.monthly) : "");

export const products = (n: number) => `${fmtLimit(n)} ${n === 1 ? "product" : "products"}`;

/** A plan's price a month, as a short line: "£0", "£69 a month", "From £599 a month". */
export function priceLine(p: Plan, yearly: boolean) {
  if (p.monthly === null) return `From ${money(p.yearly ?? 0)} a month`;
  if (!p.monthly) return money(0);
  return `${money(yearly ? p.yearly ?? p.monthly : p.monthly)} a month`;
}
