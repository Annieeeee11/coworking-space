"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { signInURL, signOut, useOffice } from "@/lib/store";
import { Button } from "./ui";
import { AvatarMaker, startCode } from "./AvatarMaker";
import { parseLook } from "@/engine/looks";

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
  const auth = useOffice((s) => s.auth);
  const acct = auth.account;
  // signed in: start from the saved profile; otherwise from this browser
  const [name, setName] = useState(() => me?.name ?? (acct?.name || game?.savedProfile().name) ?? "");
  const [look, setLook] = useState(() => me?.lookName ?? (acct?.look || game?.savedProfile().look) ?? "hoodie");
  const [custom, setCustom] = useState(() => !!parseLook(look));
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const firstTime = !me;

  const submit = () => {
    const n = name.trim().slice(0, 20) || "guest";
    game?.join(n, look);
    // the server saves it to the account; keep our copy in step
    useOffice.setState((s) => ({ joinOpen: false, auth: s.auth.account ? { ...s.auth, account: { ...s.auth.account, name: n, look } } : s.auth }));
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
        className="max-h-[92dvh] w-full max-w-[460px] animate-pop overflow-y-auto rounded-3xl border border-line bg-panel p-6 shadow-2xl"
      >
        <div className="text-2xl">🏢</div>
        <h2 className="mt-2 text-[20px] font-bold tracking-tight">{firstTime ? "Welcome to the office" : "Your name and look"}</h2>
        <p className="mt-1 text-[13.5px] text-dim">
          {firstTime ? "Pick a name and a look, then walk around, chat, and check on the agents at work." : "Everyone in the office sees the change right away."}
        </p>

        {auth.enabled && <AccountRow />}

        <label className="mt-5 block text-[12px] font-semibold text-dim">Name</label>
        <input
          ref={input}
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
          placeholder="What should people call you?"
          className="mt-1.5 h-11 w-full rounded-xl border border-line bg-base px-3.5 text-[14px] outline-none placeholder:text-faint focus:border-accent/60"
        />

        <div className="mt-5 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-dim">Look</span>
          <div className="flex rounded-lg bg-raised p-0.5 text-[12px] font-semibold">
            {(["Presets", "Make your own"] as const).map((t, i) => (
              <button
                key={t}
                type="button"
                aria-pressed={custom === (i === 1)}
                onClick={() => {
                  setCustom(i === 1);
                  if (i === 1) setLook(startCode(look));
                }}
                className={clsx("rounded-md px-2.5 py-1 transition", custom === (i === 1) ? "bg-panel text-fg shadow-sm" : "text-dim hover:text-fg")}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        {custom ? (
          <div className="mt-2.5">
            <AvatarMaker value={look} onChange={setLook} />
          </div>
        ) : (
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
        )}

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

// Signed in: who you are, and sign out. Signed out: sign in to keep your
// name, look and desk on every device.
function AccountRow() {
  const acct = useOffice((s) => s.auth.account);
  if (acct)
    return (
      <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-raised px-3 py-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {acct.avatar && <img src={acct.avatar} alt="" className="size-7 rounded-full" />}
        <div className="min-w-0 flex-1 text-[12.5px] leading-tight">
          <div className="font-semibold">Signed in as @{acct.login}</div>
          <div className="text-dim">Your name, look and desk are saved.</div>
        </div>
        <button type="button" onClick={signOut} className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold text-dim hover:bg-hover hover:text-fg">
          Sign out
        </button>
      </div>
    );
  return (
    <a
      href={signInURL()}
      className="mt-4 flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-raised text-[13.5px] font-semibold transition hover:bg-hover"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
      </svg>
      Sign in with GitHub to save your profile
    </a>
  );
}
