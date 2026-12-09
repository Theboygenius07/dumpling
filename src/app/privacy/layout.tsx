import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy: Dumpling",
  description: "What Dumpling stores, who else handles it, and how to remove it.",
};

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
