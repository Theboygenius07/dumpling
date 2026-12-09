"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Dots, useStore } from "../ui";
import { DeleteProduct, NoProduct, SettingsHead, WorkspaceTab } from "./parts";

const OLD_TABS = ["people", "scripts", "integrations", "billing", "account"];

export default function SettingsPage() {
  const { s, empty } = useStore();
  const router = useRouter();
  // Old links used ?tab=people; each section now has its own address.
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    if (t && OLD_TABS.includes(t)) router.replace(`/settings/${t}`);
  }, [router]);
  if (empty) return <NoProduct title="General" />;
  if (!s) return <div className="page loading"><Dots /></div>;
  return (
    <div className="page w-md">
      <SettingsHead title="General">What Dumpling knows about {s.cycle.product}: it reads every note with this in mind, and numbers tickets with its prefix.</SettingsHead>
      <div className="stack-16">
        <WorkspaceTab s={s} />
        {!s.demo && s.me.role === "manager" && <DeleteProduct s={s} />}
      </div>
    </div>
  );
}
