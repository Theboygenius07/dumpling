"use client";
import Link from "next/link";
import { ArrowRight, FlaskConical, Plug, UserPlus } from "lucide-react";
import { Empty } from "../ui";

/** Review before any note has arrived: where notes come from, and how to get the first one. */
export function NoNotes() {
  return (
    <div className="review-empty">
      <Empty title="No notes yet">Notes from your testers and your app land here, one case for each problem. You decide every one.</Empty>
      <div className="onb-next">
        <Link href="/test" className="onb-row"><FlaskConical size={16} /><span className="grow"><b>Try your script as a tester</b><span>See exactly what your testers will see, and send a first note.</span></span><ArrowRight size={14} /></Link>
        <Link href="/settings/people" className="onb-row"><UserPlus size={16} /><span className="grow"><b>Invite testers</b><span>Each one gets a link to your scripts.</span></span><ArrowRight size={14} /></Link>
        <Link href="/connect" className="onb-row"><Plug size={16} /><span className="grow"><b>Add the feedback button to your app</b><span>Real users’ notes join the same queue.</span></span><ArrowRight size={14} /></Link>
      </div>
    </div>
  );
}
