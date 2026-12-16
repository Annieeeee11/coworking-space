"use client";

import { useEffect } from "react";
import clsx from "clsx";
import { openChat, togglePane, useOffice } from "@/lib/store";
import { Stage } from "./Stage";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { Dock } from "./Dock";
import { AgentCard } from "./AgentCard";
import { Toasts } from "./Toasts";
import { JoinDialog } from "./JoinDialog";
import { HelpDialog } from "./HelpDialog";

const typing = () => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
};

export function Office() {
  const sideOpen = useOffice((s) => s.sideOpen);

  useEffect(() => {
    // the panel starts closed on phones so the map is visible
    if (window.innerWidth < 900) useOffice.setState({ sideOpen: false });
    const onKey = (e: KeyboardEvent) => {
      if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useOffice.getState();
      const k = e.key.toLowerCase();
      if (k === "t" && s.me) { e.preventDefault(); openChat(); }
      else if (k === "p") togglePane("people");
      else if (k === "g") togglePane("agents");
      else if (k === "?" || (k === "/" && e.shiftKey)) useOffice.setState({ helpOpen: true });
      else if (k === "enter" && s.selectedId && s.me) { e.preventDefault(); useOffice.setState({ cardFocus: s.cardFocus + 1 }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-base">
      <Sidebar />
      <main className={clsx("relative min-w-0 flex-1 overflow-hidden", sideOpen && "max-[899px]:pointer-events-none")}>
        <Stage />
        <TopBar />
        <AgentCard />
        <Toasts />
        <Dock />
      </main>
      <JoinDialog />
      <HelpDialog />
    </div>
  );
}
