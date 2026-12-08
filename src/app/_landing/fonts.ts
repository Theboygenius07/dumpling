import { DM_Mono, Fraunces } from "next/font/google";

// Fraunces for headlines and DM Mono for labels, self-hosted by Next. Inter, for
// everything else, comes from the root layout.

export const serif = Fraunces({ subsets: ["latin"], axes: ["SOFT", "WONK", "opsz"], variable: "--lp-font-serif", display: "swap" });
export const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--lp-font-mono", display: "swap" });
