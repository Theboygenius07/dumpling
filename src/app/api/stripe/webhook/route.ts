import { handleWebhook } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Stripe tells Dumpling when a subscription starts, changes, renews, fails or ends. */
export async function POST(req: Request) {
  try {
    return await handleWebhook(req);
  } catch (e) {
    console.error("[dumpling] webhook failed:", e);
    return Response.json({ message: "Webhook failed." }, { status: 500 });
  }
}
