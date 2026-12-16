"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { useOffice } from "@/lib/store";
import { Button } from "./ui";

export function JoinDialog() {
  const open = useOffice((s) => s.joinOpen);
  const game = useOffice((s) => s.game);
  // mounted fresh each time it opens, so the fields start from the saved profile
  return open && game ? <JoinForm /> : null;
}

function JoinForm() {
  const game = useOffice((s) => s.game);
  const looks = useOffice((s) => s.looks);
  const me = useOffice((s) => s.me);
  const [name, setName] = useState(() => me?.name ?? game?.savedProfile().name ?? "");
  const [look, setLook] = useState(() => me?.lookName ?? game?.savedProfile().look ?? "hoodie");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const firstTime = !me;

  const submit = () => {
    const n = name.trim().slice(0, 20) || "guest";
    game?.join(n, look);
    useOffice.setState({ joinOpen: false });
    input.current?.blur();
    if (firstTime && !localStorage.getItem("cw.helped")) {
      localStorage.setItem("cw.helped", "1");
      useOffice.setState({ helpOpen: true });
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => !firstTime && useOffice.setState({ joinOpen: false })}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="w-full max-w-[420px] animate-pop rounded-3xl border border-line bg-panel p-6 shadow-2xl"
      >
        <div className="text-2xl">🏢</div>
        <h2 className="mt-2 text-[20px] font-bold tracking-tight">{firstTime ? "Welcome to the office" : "Your name and look"}</h2>
        <p className="mt-1 text-[13.5px] text-dim">
          {firstTime ? "Pick a name and a look, then walk around, chat, and check on the agents at work." : "Everyone in the office sees the change right away."}
        </p>

        <label className="mt-5 block text-[12px] font-semibold text-dim">Name</label>
        <input
          ref={input}
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
          placeholder="What should people call you?"
          className="mt-1.5 h-11 w-full rounded-xl border border-line bg-base px-3.5 text-[14px] outline-none placeholder:text-faint focus:border-accent/60"
        />

        <div className="mt-5 text-[12px] font-semibold text-dim">Look</div>
        <div className="mt-1.5 grid grid-cols-4 gap-2">
          {looks.map((l) => (
            <button
              type="button"
              key={l.key}
              onClick={() => setLook(l.key)}
              aria-pressed={look === l.key}
              className={clsx(
                "flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 pb-2 text-[12px] font-semibold transition",
                look === l.key ? "border-accent bg-accent/15 text-fg" : "border-line bg-raised/60 text-dim hover:bg-raised",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.preview} alt="" className="pixel h-12 w-[38px]" />
              {l.label}
            </button>
          ))}
        </div>

        <div className="mt-6 flex gap-2">
          {!firstTime && (
            <Button variant="ghost" className="h-11 flex-1" onClick={() => useOffice.setState({ joinOpen: false })}>
              Cancel
            </Button>
          )}
          <Button type="submit" className="h-11 flex-[2] text-[14px]">
            {firstTime ? "Enter the office" : "Save"}
          </Button>
        </div>
      </form>
    </div>
  );
}
