"use client";
import { Dots, useStore } from "../../ui";
import { NoProduct, SettingsHead } from "../parts";
import { Integrations } from "./Integrations";

export default function IntegrationsPage() {
  const { s, empty } = useStore();
  if (empty) return <NoProduct title="Integrations" />;
  if (!s) return <div className="page loading"><Dots /></div>;
  return (
    <div className="page w-md">
      <SettingsHead title="Integrations">Where approved tickets go, and how word of a fix comes back. Each ticket is sent by a person, once.</SettingsHead>
      <Integrations key={s.workspace} />
    </div>
  );
}
