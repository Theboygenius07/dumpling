import type { Metadata } from "next";
import { InPageLinks } from "./_landing/client";
import { mono, serif } from "./_landing/fonts";
import { Landing } from "./_landing/landing";
import { Footer, Nav } from "./_landing/parts";
import "./_landing/landing.css";

export const metadata: Metadata = {
  title: "Dumpling: user acceptance testing, from first test to sign-off",
  description: "Clear feedback from every tester, with a person deciding every step.",
};

export default function Home() {
  return (
    <div className={`lp ${serif.variable} ${mono.variable}`}>
      <InPageLinks />
      <Nav here="home" />
      <Landing />
      <Footer here="home" />
    </div>
  );
}
