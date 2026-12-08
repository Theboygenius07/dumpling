import { email } from "./email";
import { intercom } from "./intercom";
import { slack } from "./slack";
import { typeform } from "./typeform";
import { webhook } from "./webhook";
import { zendesk } from "./zendesk";
import type { Ctx, HookKind, Outcome } from "./common";

/** One reader per connected app. Each checks its own signature and turns its payload into notes. */
export const PROVIDERS: Record<HookKind, (c: Ctx) => Promise<Outcome>> = { webhook, email: (c) => email(c), slack, intercom, zendesk, typeform };
