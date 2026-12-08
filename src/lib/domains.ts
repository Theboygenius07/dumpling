// Work email or personal email. Anyone can sign up with either: testers are
// often a client's business users on a personal address, and agencies and
// freelancers have no company domain to speak of. A work address only adds
// something: teammates at the same domain can find the team and ask to join,
// and a manager approves each one.

const FREE = new Set(
  [
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "live.co.uk", "msn.com",
    "yahoo.com", "yahoo.co.uk", "ymail.com", "rocketmail.com", "icloud.com", "me.com", "mac.com", "aol.com",
    "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.de", "gmx.net", "mail.com", "zoho.com", "zohomail.com",
    "yandex.com", "yandex.ru", "qq.com", "163.com", "126.com", "fastmail.com", "hey.com", "tutanota.com", "tuta.io",
    "btinternet.com", "sky.com", "virginmedia.com", "talktalk.net", "web.de", "orange.fr", "free.fr", "laposte.net",
    "libero.it", "rediffmail.com", "duck.com", "comcast.net", "verizon.net", "att.net", "naver.com", "daum.net",
  ],
);

// Throwaway inboxes can't receive an invitation a week later, so they can't sign up.
const DISPOSABLE = new Set(
  ["mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com"],
);

export const domainOf = (email: string) => email.trim().toLowerCase().split("@")[1] ?? "";
export const isDisposable = (email: string) => DISPOSABLE.has(domainOf(email));
// Names reserved for examples and tests (RFC 2606, RFC 6761): never a real company.
const RESERVED = /(^|\.)(example\.(com|org|net)|test|example|invalid|localhost|local)$/;

/** A company's own domain, not a webmail provider's (and not the demo's guests or a test address). */
export const isWorkEmail = (email: string) => {
  const d = domainOf(email);
  return !!d && d.includes(".") && !FREE.has(d) && !DISPOSABLE.has(d) && !RESERVED.test(d) && !d.endsWith("demo.dumpling");
};

/** "acme-labs.co.uk" → "Acme Labs". A starting point for the team's name, never a rule. */
export function nameFromDomain(domain: string): string {
  const parts = domain.toLowerCase().split(".");
  // Drop the public suffix, including two-part ones like .co.uk and .com.au.
  const two = parts.length > 2 && ["co", "com", "org", "net", "ac", "gov"].includes(parts[parts.length - 2]!);
  const core = parts.slice(0, parts.length - (two ? 2 : 1)).pop() ?? domain;
  return core
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}
