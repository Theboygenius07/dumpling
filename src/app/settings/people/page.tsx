"use client";
import { Dots, useStore } from "../../ui";
import { PeopleTab, SettingsHead } from "../parts";

export default function PeoplePage() {
  const { s } = useStore();
  if (!s) return <div className="page loading"><Dots /></div>;
  return (
    <div className="page w-md">
      <SettingsHead title="People">Who works on {s.cycle.product}. Managers decide, testers test, developers fix. Testers and developers are free on paid plans; managers use the team’s seats.</SettingsHead>
      <PeopleTab s={s} />
    </div>
  );
}
