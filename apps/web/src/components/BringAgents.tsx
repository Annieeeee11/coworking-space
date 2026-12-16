"use client";

import { useState, useSyncExternalStore } from "react";
import { Bot, Check, ChevronDown, Copy } from "lucide-react";
import clsx from "clsx";
import { useOffice } from "@/lib/store";
import { TabChip, usePalette } from "./Crayon";

// Where teammates get the office app from. Set NEXT_PUBLIC_REPO_URL to use a fork.
const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL ?? "https://github.com/Annieeeee11/coworking-space";
const DOWNLOAD = `${REPO_URL}/releases/latest/download`;
const noop = () => () => {};

// The ready-made downloads a release has (see .github/workflows/release.yml).
type Platform = "mac-arm" | "mac-intel" | "linux" | "linux-arm" | "windows" | "source";
const PLATFORMS: { id: Platform; label: string; file?: string }[] = [
  { id: "mac-arm", label: "Mac · Apple chip", file: "coworking-space-darwin-arm64" },
  { id: "mac-intel", label: "Mac · Intel", file: "coworking-space-darwin-amd64" },
  { id: "windows", label: "Windows", file: "coworking-space-windows-amd64.exe" },
  { id: "linux", label: "Linux", file: "coworking-space-linux-amd64" },
  { id: "linux-arm", label: "Linux · ARM", file: "coworking-space-linux-arm64" },
  { id: "source", label: "Build it yourself" },
];

/** A guess at this computer's platform; people can pick another. */
function guessPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return "windows";
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return /aarch64|arm64/i.test(ua) ? "linux-arm" : "linux";
  return "mac-arm"; // browsers hide a Mac's chip; Apple chips are most Macs now
}

/** A name that's safe inside double quotes in a shell command. */
const shellName = (name: string) => name.replace(/["`$\\!]/g, "").trim() || "your-name";

// How a teammate brings the AI agents on their own computer into this office:
// get the app once, then one command streams their agents in. With `open` it's
// just the steps (for a dialog that has its own title); otherwise a card that
// folds open.
export function BringAgents({ name, open: always = false, defaultOpen = false, className }: { name: string; open?: boolean; defaultOpen?: boolean; className?: string }) {
  const palette = usePalette("agents");
  const [unfolded, setOpen] = useState(defaultOpen);
  const open = always || unfolded;
  const [picked, setPicked] = useState<Platform | null>(null);
  const admin = useOffice((s) => s.admin);
  const office = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const guessed = useSyncExternalStore(noop, guessPlatform, () => "mac-arm" as Platform);
  const platform = PLATFORMS.find((p) => p.id === (picked ?? guessed)) ?? PLATFORMS[0];
  const windows = platform.id === "windows";
  const dir = REPO_URL.split("/").pop() || "coworking-space";
  const get = !platform.file
    ? `git clone ${REPO_URL}\ncd ${dir} && pnpm install && pnpm build`
    : windows
      ? `Invoke-WebRequest ${DOWNLOAD}/${platform.file} -OutFile coworking-space.exe`
      : `curl -fLo coworking-space ${DOWNLOAD}/${platform.file}\nchmod +x coworking-space`;
  const join = `${windows ? ".\\coworking-space.exe" : "./coworking-space"} --join ${office} --join-token <JOIN_TOKEN> --name "${shellName(name)}"`;

  return (
    // in a dialog: a tinted card; in the Agents pane: plain, no box, with a line under it
    <div className={clsx(always ? "rounded-2xl border border-accent/35 bg-accent/[0.07] pt-3" : "border-b border-line", className)}>
      {!always && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 py-3 text-left">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-white">
            <Bot size={18} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold">Bring your AI agents</span>
            <span className="block text-[12px] text-dim">One command and the agents on your computer walk in with you.</span>
          </span>
          <ChevronDown size={16} className={clsx("shrink-0 text-dim transition", open && "rotate-180")} />
        </button>
      )}
      {open && (
        <ol className={clsx("space-y-3.5 pb-4 text-[12.5px]", always ? "px-3" : "pt-1")}>
          <Step n={1} title="Run your agents with Agent Orchestrator">
            The office reads the agents AO is running on your computer. Nothing to set up here if AO is already running.
          </Step>
          <Step n={2} title="Get the office app (once)">
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Your computer">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={p.id === platform.id}
                  onClick={() => setPicked(p.id)}
                  className="group shrink-0 rounded-full text-[11.5px] font-semibold"
                >
                  <TabChip on={p.id === platform.id} palette={palette} className="h-7 px-2.5">
                    {p.label}
                  </TabChip>
                </button>
              ))}
            </div>
            <Code text={get} />
            <span className="text-faint">
              {!platform.file
                ? "Needs Git, Go, Node and pnpm."
                : windows
                  ? "Run it in PowerShell, in the folder you want the app in."
                  : "Run it in a terminal, in the folder you want the app in. One file, nothing to install."}
            </span>
          </Step>
          <Step n={3} title={windows ? "Join this office (same PowerShell window)" : "Join this office (same folder)"}>
            <Code text={join} />
            <span className="text-faint">
              {admin
                ? "Replace <JOIN_TOKEN> with the office's join token: on Render it's JOIN_TOKEN in the Environment tab. Share it with teammates privately, never in chat."
                : "Ask an admin for the join token and put it in place of <JOIN_TOKEN>. Keep it private."}
            </span>
          </Step>
          <Step n={4} title="Open your personal link">
            The command prints a link ending in <code className="rounded bg-base px-1">?key=…</code>. Open it once in this browser: it&apos;s what lets you message your own agents. Treat it like a password.
          </Step>
        </ol>
      )}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-raised text-[11px] font-bold text-dim tabular-nums ring-1 ring-line">{n}</span>
      <div className="min-w-0 flex-1 space-y-1.5 leading-snug">
        <div className="font-semibold">{title}</div>
        <div className="space-y-1.5 text-dim">{children}</div>
      </div>
    </li>
  );
}

function Code({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-1.5 rounded-lg bg-[#1d1b24] p-2">
      <pre className="min-w-0 flex-1 p-0.5 font-mono text-[11.5px] leading-relaxed break-all whitespace-pre-wrap text-[#e9e6f2]">{text}</pre>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 text-[11px] font-semibold text-white hover:bg-white/20"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
