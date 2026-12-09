import Stripe from "stripe";
import { fromLookupKey, lookupKey, PLANS, seatLookupKey, TRIAL_DAYS, type Interval, type PlanId } from "./plans";
import { DEMO_TEAM, extraSeatsOf, getTeam, saveTeam, type BillingStatus, type Team } from "./teams";
import { db } from "./docs";
import { CONTACT_EMAIL } from "./contact";

// Billing runs through Stripe Checkout and the Stripe customer portal: card
// details never touch Dumpling. A webhook keeps each team's plan in step with
// its subscription.
//
// Without STRIPE_SECRET_KEY, billing runs in "sandbox" mode on a developer's
// machine (plans change at once, nothing is charged) and is switched off on a
// live site, where the pricing page says how to get in touch instead.

let stripe: Stripe | null | undefined;
export function stripeClient(): Stripe | null {
  if (stripe === undefined) stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2025-02-24.acacia" }) : null;
  return stripe;
}

export type BillingMode = "stripe" | "sandbox" | "off";
export function billingMode(): BillingMode {
  if (stripeClient()) return "stripe";
  if (process.env.DUMPLING_BILLING === "sandbox" || process.env.NODE_ENV !== "production") return "sandbox";
  return "off";
}

export const appUrl = (req: Request) => process.env.APP_URL?.replace(/\/$/, "") || new URL(req.url).origin;

async function priceFor(s: Stripe, plan: PlanId, interval: Interval): Promise<string> {
  const key = lookupKey(plan, interval);
  const r = await s.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  const p = r.data[0];
  if (!p) throw new Error(`No Stripe price with lookup key ${key}. Run: npm run stripe:setup`);
  return p.id;
}

async function seatPrice(s: Stripe, interval: Interval): Promise<string> {
  const key = seatLookupKey(interval);
  const r = await s.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  const p = r.data[0];
  if (!p) throw new Error(`No Stripe price with lookup key ${key}. Run: npm run stripe:setup`);
  return p.id;
}

const isSeat = (i: Stripe.SubscriptionItem) => !!i.price.lookup_key?.startsWith("dumpling_manager_seat_");

/**
 * Keeps the extra manager seats on a team's subscription equal to the managers
 * it has beyond its plan's included ones. Called whenever someone becomes or
 * stops being a manager, and after Stripe changes the plan. Prorated, so a seat
 * added mid-month costs only the rest of the month.
 */
export async function syncSeats(t: Team): Promise<number> {
  if (t.id === DEMO_TEAM) return 0;
  const extra = await extraSeatsOf(t);
  const mode = billingMode();
  if (mode === "stripe" && t.stripeSubscriptionId && t.interval) {
    const s = stripeClient()!;
    const sub = await s.subscriptions.retrieve(t.stripeSubscriptionId);
    const seat = sub.items.data.find(isSeat);
    if ((seat?.quantity ?? 0) !== extra) {
      if (!extra && seat) await s.subscriptionItems.del(seat.id, { proration_behavior: "create_prorations" });
      else if (seat) await s.subscriptionItems.update(seat.id, { quantity: extra, proration_behavior: "create_prorations" });
      else if (extra) await s.subscriptionItems.create({ subscription: sub.id, price: await seatPrice(s, t.interval), quantity: extra, proration_behavior: "create_prorations" });
    }
  }
  if ((t.extraManagers ?? 0) !== extra) {
    t.extraManagers = extra;
    await saveTeam(t);
  }
  return extra;
}

/** For routes: bill seat changes without ever failing the change itself. */
export async function syncSeatsQuietly(t: Team) {
  await syncSeats(t).catch((e) => console.error("[dumpling] seat sync failed:", e));
}

async function customerFor(s: Stripe, t: Team, email: string): Promise<string> {
  if (t.stripeCustomerId) return t.stripeCustomerId;
  const c = await s.customers.create({ name: t.name, email: t.billingEmail || email, metadata: { teamId: t.id } });
  t.stripeCustomerId = c.id;
  t.billingEmail ||= email;
  await saveTeam(t);
  return c.id;
}

/** Where to send someone who chose a plan: Stripe Checkout, or straight back in sandbox mode. */
export async function checkout(req: Request, t: Team, plan: PlanId, interval: Interval, email: string): Promise<string> {
  const base = appUrl(req);
  if (!["team", "business"].includes(plan)) throw new Error("Choose Team or Business.");
  const mode = billingMode();
  if (mode === "off") throw new Error(`Paid plans are opened by contacting us for now. Email ${CONTACT_EMAIL} and we’ll set you up.`);
  if (mode === "sandbox") {
    // A trial starts the first time a team upgrades, and survives a change of plan.
    const trial = t.trialEnd === null;
    const inTrial = trial || (t.status === "trialing" && !!t.trialEnd && t.trialEnd > new Date().toISOString());
    t.plan = plan;
    t.interval = interval;
    t.status = inTrial ? "trialing" : "active";
    t.trialEnd = trial ? new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString() : t.trialEnd;
    t.currentPeriodEnd = inTrial ? t.trialEnd : new Date(Date.now() + (interval === "year" ? 365 : 30) * 86_400_000).toISOString();
    t.cancelAtPeriodEnd = false;
    t.billingEmail ||= email;
    await saveTeam(t);
    await syncSeats(t);
    await logInvoice(t, inTrial ? 0 : amountOf(plan, interval, t.extraManagers ?? 0));
    return `${base}/settings/billing?checkout=done`;
  }
  const s = stripeClient()!;
  const customer = await customerFor(s, t, email);
  // Already subscribed: swap the plan (and the seats' interval with it) on the same
  // subscription. Stripe's portal can't change a subscription that has seats on it.
  if (t.stripeSubscriptionId && ["active", "trialing", "past_due"].includes(t.status)) {
    const sub = await s.subscriptions.retrieve(t.stripeSubscriptionId);
    const planItem = sub.items.data.find((i) => fromLookupKey(i.price.lookup_key));
    const seat = sub.items.data.find(isSeat);
    const items: Stripe.SubscriptionUpdateParams.Item[] = [planItem ? { id: planItem.id, price: await priceFor(s, plan, interval) } : { price: await priceFor(s, plan, interval) }];
    if (seat) items.push({ id: seat.id, price: await seatPrice(s, interval) });
    await s.subscriptions.update(sub.id, { items, proration_behavior: "create_prorations" });
    return `${base}/settings/billing?checkout=done`;
  }
  const extra = await extraSeatsOf(t, plan);
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: t.id,
    line_items: [{ price: await priceFor(s, plan, interval), quantity: 1 }, ...(extra ? [{ price: await seatPrice(s, interval), quantity: extra }] : [])],
    subscription_data: { metadata: { teamId: t.id }, ...(t.trialEnd === null ? { trial_period_days: TRIAL_DAYS } : {}) },
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    automatic_tax: { enabled: process.env.STRIPE_AUTOMATIC_TAX === "1" },
    success_url: `${base}/settings/billing?checkout=done`,
    cancel_url: `${base}/settings/billing?checkout=cancelled`,
    metadata: { teamId: t.id, plan, interval },
  });
  return session.url!;
}

/** The Stripe customer portal: change plan, update the card, download invoices, cancel. */
export async function portal(req: Request, t: Team): Promise<string> {
  const base = appUrl(req);
  const mode = billingMode();
  if (mode !== "stripe" || !t.stripeCustomerId) return `${base}/settings/billing`;
  const s = stripeClient()!;
  const p = await s.billingPortal.sessions.create({ customer: t.stripeCustomerId, return_url: `${base}/settings/billing` });
  return p.url;
}

/** Sandbox only: what the portal would do. */
export async function sandboxChange(t: Team, action: "cancel" | "resume" | "downgrade" | "fail" | "pay") {
  if (billingMode() !== "sandbox") throw new Error("Only in sandbox mode.");
  if (action === "cancel") t.cancelAtPeriodEnd = true;
  if (action === "resume") t.cancelAtPeriodEnd = false;
  if (action === "downgrade") Object.assign(t, { plan: "free", interval: null, status: "canceled", cancelAtPeriodEnd: false, currentPeriodEnd: null, extraManagers: 0 });
  if (action === "fail") t.status = "past_due";
  if (action === "pay") {
    t.status = "active";
    await logInvoice(t, amountOf(t.plan, t.interval ?? "month", t.extraManagers ?? 0));
  }
  await saveTeam(t);
}

const amountOf = (plan: PlanId, interval: Interval, seats = 0) => {
  const p = PLANS.find((x) => x.id === plan);
  const seat = p?.extraManager ? (interval === "year" ? p.extraManager.yearly * 12 : p.extraManager.monthly) : 0;
  return (interval === "year" ? (p?.yearly ?? 0) * 12 : p?.monthly ?? 0) + seat * seats;
};

export type Invoice = { id: string; at: string; amount: number; currency: string; status: string; url: string | null; number: string | null };

async function logInvoice(t: Team, amount: number) {
  const list = (await db().get<{ list: Invoice[] }>("invoices", t.id))?.list ?? [];
  list.unshift({ id: `in_sbx_${Date.now()}`, at: new Date().toISOString(), amount, currency: "gbp", status: "paid", url: null, number: `SBX-${String(list.length + 1).padStart(4, "0")}` });
  await db().put("invoices", t.id, { list: list.slice(0, 24) });
}

export async function invoicesOf(t: Team): Promise<Invoice[]> {
  const s = stripeClient();
  if (s && t.stripeCustomerId) {
    const r = await s.invoices.list({ customer: t.stripeCustomerId, limit: 12 }).catch(() => null);
    return (r?.data ?? []).map((i) => ({ id: i.id!, at: new Date(i.created * 1000).toISOString(), amount: i.total / 100, currency: i.currency, status: i.status ?? "", url: i.hosted_invoice_url ?? null, number: i.number }));
  }
  return (await db().get<{ list: Invoice[] }>("invoices", t.id))?.list ?? [];
}

// ---------- webhook ----------

const STATUS: Record<string, BillingStatus> = { trialing: "trialing", active: "active", past_due: "past_due", unpaid: "past_due", canceled: "canceled", incomplete: "incomplete", incomplete_expired: "canceled", paused: "canceled" };

async function teamForCustomer(customer: string | Stripe.Customer | Stripe.DeletedCustomer | null, hint?: string | null): Promise<Team | null> {
  if (hint) {
    const t = await getTeam(hint);
    if (t) return t;
  }
  const id = typeof customer === "string" ? customer : customer?.id;
  if (!id) return null;
  for (const { data } of await db().list<Team>("teams")) if (data.stripeCustomerId === id) return data;
  return null;
}

async function applySubscription(sub: Stripe.Subscription) {
  const t = await teamForCustomer(sub.customer, sub.metadata?.teamId);
  if (!t) return;
  const which = sub.items.data.map((i) => fromLookupKey(i.price.lookup_key)).find(Boolean) ?? null;
  const seat = sub.items.data.find(isSeat);
  t.stripeSubscriptionId = sub.id;
  t.stripeCustomerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  t.status = STATUS[sub.status] ?? "none";
  if (which) {
    t.plan = which.plan;
    t.interval = which.interval;
  }
  t.currentPeriodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
  t.cancelAtPeriodEnd = sub.cancel_at_period_end;
  if (sub.trial_end) t.trialEnd = new Date(sub.trial_end * 1000).toISOString();
  t.extraManagers = seat?.quantity ?? 0;
  if (t.status === "canceled") {
    t.plan = "free";
    t.interval = null;
    t.stripeSubscriptionId = null;
    t.extraManagers = 0;
  }
  await saveTeam(t);
  // A plan change moves the included seats, so the billed extras may need to follow.
  if (t.stripeSubscriptionId && t.status !== "canceled") await syncSeatsQuietly(t);
}

export async function handleWebhook(req: Request): Promise<Response> {
  const s = stripeClient();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) return Response.json({ message: "Billing isn’t set up." }, { status: 400 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return Response.json({ message: "Bad signature." }, { status: 400 });
  }
  switch (event.type) {
    case "checkout.session.completed": {
      const cs = event.data.object;
      if (cs.subscription) await applySubscription(await s.subscriptions.retrieve(typeof cs.subscription === "string" ? cs.subscription : cs.subscription.id));
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await applySubscription(event.data.object);
      break;
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const t = await teamForCustomer(inv.customer, null);
      if (t) {
        t.status = "past_due";
        await saveTeam(t);
      }
      break;
    }
  }
  return Response.json({ received: true });
}
