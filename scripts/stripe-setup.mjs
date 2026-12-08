// One-off: creates Dumpling's products and prices in your Stripe account, and a
// billing portal people can use to change plan, update their card or cancel.
// Safe to run again: prices are found by lookup key, and existing ones are kept.
//
//   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs
//   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs https://your-app.vercel.app   (also makes the webhook)
//
// Prices match src/lib/plans.ts. Change both together.
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Set STRIPE_SECRET_KEY first (use a test key, sk_test_..., until you're ready to charge).");
  process.exit(1);
}
const stripe = new Stripe(key, { apiVersion: "2025-02-24.acacia" });
const live = key.startsWith("sk_live_");

const PLANS = [
  { id: "team", name: "Dumpling Team", description: "Unlimited testers and developers, 3 managers, 3 products, 1,500 AI-read notes a month.", month: 6900, year: 69000 },
  { id: "business", name: "Dumpling Business", description: "Unlimited testers and developers, 10 managers, 10 products, 5,000 AI-read notes a month.", month: 24900, year: 249000 },
];
// Managers beyond a plan's included ones: one flat price per seat, per interval.
const SEAT = { name: "Dumpling manager seat", description: "One more manager, beyond those your plan includes.", month: 1500, year: 15000 };

const prices = {};
for (const p of PLANS) {
  const keys = [`dumpling_${p.id}_monthly`, `dumpling_${p.id}_yearly`];
  const found = await stripe.prices.list({ lookup_keys: keys, expand: ["data.product"], limit: 10 });
  let product = found.data[0]?.product;
  if (!product || typeof product === "string") {
    product = await stripe.products.create({ name: p.name, description: p.description, metadata: { dumpling_plan: p.id } });
    console.log(`made product ${p.name}`);
  }
  for (const [interval, amount] of [["month", p.month], ["year", p.year]]) {
    const lookup_key = `dumpling_${p.id}_${interval}ly`;
    let price = found.data.find((x) => x.lookup_key === lookup_key);
    if (!price) {
      price = await stripe.prices.create({ product: product.id, currency: "gbp", unit_amount: amount, recurring: { interval }, lookup_key, tax_behavior: "exclusive", metadata: { dumpling_plan: p.id } });
      console.log(`made price ${lookup_key}: £${amount / 100} a ${interval}`);
    } else console.log(`kept price ${lookup_key}`);
    (prices[product.id] ??= []).push(price.id);
  }
}

{
  const keys = ["dumpling_manager_seat_monthly", "dumpling_manager_seat_yearly"];
  const found = await stripe.prices.list({ lookup_keys: keys, expand: ["data.product"], limit: 10 });
  let product = found.data[0]?.product;
  if (!product || typeof product === "string") {
    product = await stripe.products.create({ name: SEAT.name, description: SEAT.description, metadata: { dumpling_seat: "manager" } });
    console.log(`made product ${SEAT.name}`);
  }
  for (const [interval, amount] of [["month", SEAT.month], ["year", SEAT.year]]) {
    const lookup_key = `dumpling_manager_seat_${interval}ly`;
    if (found.data.some((x) => x.lookup_key === lookup_key)) { console.log(`kept price ${lookup_key}`); continue; }
    await stripe.prices.create({ product: product.id, currency: "gbp", unit_amount: amount, recurring: { interval }, lookup_key, tax_behavior: "exclusive", metadata: { dumpling_seat: "manager" } });
    console.log(`made price ${lookup_key}: £${amount / 100} a ${interval}`);
  }
}

// The portal: card, invoices and cancelling at the end of the period. Dumpling changes
// plans itself, because the portal can't change a subscription that carries seats.
const portal = await stripe.billingPortal.configurations.create({
  business_profile: { headline: "Dumpling: manage your plan" },
  features: {
    customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end", cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] } },
    subscription_update: { enabled: true, default_allowed_updates: ["price"], proration_behavior: "create_prorations", products: Object.entries(prices).map(([product, ids]) => ({ product, prices: ids })) },
  },
  default_return_url: process.argv[2] ? `${process.argv[2].replace(/\/$/, "")}/settings/billing` : undefined,
});
await stripe.billingPortal.configurations.update(portal.id, { active: true });
console.log(`made billing portal ${portal.id}. Make it the default in the Stripe dashboard (Settings, Billing, Customer portal) if it isn't.`);

if (process.argv[2]) {
  const url = `${process.argv[2].replace(/\/$/, "")}/api/stripe/webhook`;
  const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
  if (hooks.data.some((h) => h.url === url)) console.log(`webhook already points at ${url}`);
  else {
    const hook = await stripe.webhookEndpoints.create({
      url,
      enabled_events: ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.payment_failed"],
    });
    console.log(`made webhook ${url}\nSet STRIPE_WEBHOOK_SECRET=${hook.secret} in your deploy.`);
  }
} else console.log("For webhooks while developing: stripe listen --forward-to localhost:4100/api/stripe/webhook");
console.log(live ? "\nThese are LIVE prices." : "\nTest mode. Run again with a live key when you're ready to charge.");
