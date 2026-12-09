import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms: Dumpling",
  description: "The terms for using Dumpling: accounts, your content, plans and payment.",
};

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
