import { TRIAL_DAYS, fmtLimit } from "@/lib/plans";
import { business, each, free, notes, products, team } from "./plan-words";

// The pricing questions. Every number is read from PLANS.

const QUESTIONS: [string, string][] = [
  ["Do testers cost extra?", `No. Every paid plan includes unlimited testers, so you can invite a client’s whole team. Developers are free on every plan. Free includes ${fmtLimit(free.testers)} testers. Each person counts once, however many products they test, and so does each invitation still waiting.`],
  ["What’s a manager?", `The people who review reports, decide what becomes a ticket and sign off releases. Team includes ${team.managers} and Business ${business.managers}. Each extra manager is ${each(team, false)} a month (${each(team, true)} on yearly), added when you make someone a manager and prorated. One person is one seat, however many products they manage.`],
  ["What counts as a product?", `One thing you test, with its own scripts, testers, reports and tickets: a web app, a mobile app, or a client’s project if you’re an agency. A new release of the same product doesn’t count again. Free includes ${products(free.workspaces)}, Team ${team.workspaces} and Business ${business.workspaces}.`],
  ["What happens when AI-read notes run out?", `Dumpling’s AI reads each note to group it with others like it. Team includes ${notes(team)} AI-read notes a month and Business ${notes(business)}. If a month’s allowance runs out, Dumpling keeps working with its built-in rules until it resets on the 1st. Nothing stops. Free uses the built-in rules throughout.`],
  ["Is there a free trial?", `Yes. Team and Business come with ${TRIAL_DAYS} days free the first time a team upgrades.`],
  ["Can I change plans?", "Yes, any time, from the billing page in Settings. Moving between plans, or between monthly and yearly, is prorated, so you only pay for what you use."],
  ["Do prices include VAT?", "Prices are in pounds (GBP) and exclude VAT. Where VAT applies, it’s added at checkout."],
  ["Can I cancel?", "Yes, any time. Your plan runs to the end of the period you’ve paid for, then you move to Free and keep all your data. Everyone already in stays in, but you can’t add more than Free allows until you upgrade again."],
];

export function PricingFaq() {
  return (
    <div className="lp-faq">
      <h2 id="faq-h" className="lp-cmp-h">Pricing questions</h2>
      <dl>
        {QUESTIONS.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
      </dl>
    </div>
  );
}
