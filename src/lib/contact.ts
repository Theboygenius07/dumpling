// Where people reach the person behind Dumpling: the site's footer, the legal
// pages, Enterprise enquiries and billing messages all point here.
export const CONTACT_EMAIL = "ogemgoldsmith07@gmail.com";
export const contactHref = (subject?: string) => `mailto:${CONTACT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`;
