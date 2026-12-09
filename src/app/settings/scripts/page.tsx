"use client";
import { Dots, useStore } from "../../ui";
import { NoProduct, ScriptsTab, SettingsHead } from "../parts";

export default function ScriptsPage() {
  const { s, empty } = useStore();
  if (empty) return <NoProduct title="Test scripts" />;
  if (!s) return <div className="page loading"><Dots /></div>;
  return (
    <div className="page w-md">
      <SettingsHead title="Test scripts">What testers follow: a few steps, each with what should happen. They say how each step went in their own words.</SettingsHead>
      <ScriptsTab key={s.workspace} s={s} />
    </div>
  );
}
