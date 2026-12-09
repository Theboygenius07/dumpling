"use client";
import { Dots, useStore } from "../../ui";
import { NoProduct, SettingsHead, TestersTab } from "../parts";

export default function TestersPage() {
  const { s, empty } = useStore();
  if (empty) return <NoProduct title="Testers" />;
  if (!s) return <div className="page loading"><Dots /></div>;
  return (
    <div className="page w-md">
      <SettingsHead title="Testers">The people who test {s.cycle.product}. They follow your scripts and say how each step went, in their own words.</SettingsHead>
      <TestersTab s={s} />
    </div>
  );
}
