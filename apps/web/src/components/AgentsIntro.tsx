"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { showHelpOnce, useOffice } from "@/lib/store";
import { Button } from "./ui";
import { BringAgents } from "./BringAgents";

// Shown once per browser, right after you first walk in: the steps and the exact
// commands that bring the AI agents on your computer into this office. It's also
// always in the Agents panel (G).
export function AgentsIntro() {
  const open = useOffice((s) => s.agentsIntro);
  const name = useOffice((s) => s.me?.name ?? "");
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-sm" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="agents-intro-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-[520px] animate-pop overflow-y-auto rounded-3xl border border-line bg-panel p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-2xl">🤖</div>
            <h2 id="agents-intro-title" className="mt-2 text-[20px] font-bold tracking-tight">
              Bring your AI agents in
            </h2>
            <p className="mt-1 text-[13.5px] text-dim">
              Run these on your computer and the agents you have in Agent Orchestrator walk into the office with you. Everyone sees what they&apos;re working on, and you can message yours from here.
            </p>
          </div>
          <button onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-dim hover:bg-hover hover:text-fg">
            <X size={18} />
          </button>
        </div>
        <BringAgents name={name} open className="mt-5" />
        <p className="mt-3 text-[12px] text-faint">You can find these steps again any time in Agents (G).</p>
        <div className="mt-5 flex gap-2">
          <Button variant="ghost" className="h-11 flex-1" onClick={close}>
            Later
          </Button>
          <Button className="h-11 flex-[2] text-[14px]" onClick={close}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

function close() {
  useOffice.setState({ agentsIntro: false });
  showHelpOnce();
}
