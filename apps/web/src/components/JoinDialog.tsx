"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { afterFirstEnter, signInURL, signOut, useOffice } from "@/lib/store";
import { GithubMark } from "./ui";
import { NightArt } from "./Welcome";
import { LookPicker } from "./LookPicker";
import { PlushButton } from "./plush/plush-button";

export function JoinDialog() {
  const open = useOffice((s) => s.joinOpen);
  const game = useOffice((s) => s.game);
  const me = useOffice((s) => s.me);
  // first visit only: once you are in, your name and look live in Settings
  return open && game && !me ? <JoinForm /> : null;
}

// Two short steps instead of one tall card: who you are, then how you look.
function JoinForm() {
  const game = useOffice((s) => s.game);
  const auth = useOffice((s) => s.auth);
  const theme = useOffice((s) => s.theme);
  const acct = auth.account;
  // signed in: start from the saved profile; otherwise from this browser
  const [name, setName] = useState(() => (acct?.name || game?.savedProfile().name) ?? "");
  const [look, setLook] = useState(() => (acct?.look || game?.savedProfile().look) ?? "hoodie");
  const [step, setStep] = useState<"name" | "look">("name");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "name") input.current?.focus();
  }, [step]);

  const enter = () => {
    const n = name.trim().slice(0, 20) || "guest";
    game?.join(n, look);
    // the server saves it to the account; keep our copy in step
    useOffice.setState((s) => ({ joinOpen: false, auth: s.auth.account ? { ...s.auth, account: { ...s.auth.account, name: n, look } } : s.auth }));
    afterFirstEnter(true);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "name") setStep("look");
          else enter();
        }}
        aria-label={step === "name" ? "Welcome to the office" : "Pick your look"}
        className="max-h-[92dvh] w-full max-w-[440px] animate-pop overflow-y-auto rounded-[28px] bg-panel shadow-2xl ring-1 ring-line"
      >
        {step === "name" ? (
          <>
            {/* the art fades into the card, so repaint it when the theme changes */}
            <NightArt key={theme} word="Hello" edge="--color-panel" className="aspect-[3/1]" />
            <div className="px-6 pb-6 sm:px-8 sm:pb-7">
              <div className="text-center">
                <h2 className="text-[22px] font-bold tracking-tight">Welcome to the office</h2>
                <p className="mx-auto mt-1.5 max-w-[340px] text-[14px] leading-relaxed text-balance text-dim">Walk around, chat, and check on the agents at work.</p>
              </div>
              <AccountRow enabled={auth.enabled} />
              <label htmlFor="join-name" className="mt-5 block text-[12px] font-semibold text-dim">
                Name
              </label>
              <input
                id="join-name"
                ref={input}
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
                placeholder="What should people call you?"
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-raised px-4 text-[14px] outline-none placeholder:text-faint focus:border-accent/60"
              />
              <Steps at={0} />
              <PrimaryButton>Continue</PrimaryButton>
            </div>
          </>
        ) : (
          <div className="px-6 pt-5 pb-6 sm:px-8 sm:pb-7">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep("name")}
                aria-label="Back"
                className="-ml-2 grid size-9 place-items-center rounded-full text-dim transition hover:bg-hover hover:text-fg"
              >
                <ArrowLeft size={18} />
              </button>
              <h2 className="text-[20px] font-bold tracking-tight">Pick your look</h2>
            </div>
            <p className="mt-1 text-[13.5px] text-dim">
              Hi {name.trim() || "guest"}. You can change this any time in Settings.
            </p>
            <div className="mt-5">
              <LookPicker look={look} onChange={setLook} />
            </div>
            <Steps at={1} />
            <PrimaryButton>Enter the office</PrimaryButton>
          </div>
        )}
      </form>
    </div>
  );
}

// two dots under each step, so you know there is one more
function Steps({ at }: { at: number }) {
  return (
    <div className="mt-6 flex justify-center gap-1.5" aria-label={`Step ${at + 1} of 2`}>
      {[0, 1].map((i) => (
        <span key={i} className={clsx("h-1.5 rounded-full transition-all", i === at ? "w-5 bg-fg" : "w-1.5 bg-line")} />
      ))}
    </div>
  );
}

function PrimaryButton({ children }: { children: React.ReactNode }) {
  return (
    <PlushButton type="submit" className="mt-4 h-12 w-full text-[15px] [--plush-button-color:var(--color-accent)] [--plush-button-ink:white]">
      {children}
      <ArrowRight size={17} strokeWidth={2.4} />
    </PlushButton>
  );
}

// Signed in: who you are, and sign out. Signed out: sign in with GitHub to
// keep your name, look and desk on every device, or carry on as a guest. When
// the office has no GitHub app set up, the button shows but says so.
function AccountRow({ enabled }: { enabled: boolean }) {
  const acct = useOffice((s) => s.auth.account);
  if (acct)
    return (
      <div className="mt-5 flex items-center gap-2.5 rounded-2xl bg-raised px-3.5 py-2.5">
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
  const button = "mt-5 flex h-12 items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition";
  return (
    <>
      {enabled ? (
        <a href={signInURL()} className={clsx(button, "border border-line bg-raised text-fg hover:bg-hover")}>
          <GithubMark />
          Sign in with GitHub
        </a>
      ) : (
        <button type="button" disabled aria-describedby="signin-off" className={clsx(button, "w-full cursor-not-allowed border border-line bg-raised text-faint")}>
          <GithubMark />
          Sign in with GitHub
        </button>
      )}
      <p id="signin-off" className="mt-1.5 text-center text-[12px] text-faint">
        {enabled ? "Keeps your name, look and desk on every device." : "GitHub sign-in isn't set up on this office yet. An admin can turn it on."}
      </p>
      <div className="mt-4 flex items-center gap-3 text-[12px] font-semibold text-faint">
        <span className="h-px flex-1 bg-line" />
        or continue as a guest
        <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}
