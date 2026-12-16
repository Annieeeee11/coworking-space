"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { afterFirstEnter, signInURL, signOut, useOffice } from "@/lib/store";
import { GithubMark } from "./ui";
import { NightArt } from "./Welcome";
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
  const theme = useOffice((s) => s.theme);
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
    if (firstTime) afterFirstEnter(true);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => !firstTime && useOffice.setState({ joinOpen: false })}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        aria-label={firstTime ? "Welcome to the office" : "Your name and look"}
        className="max-h-[92dvh] w-full max-w-[480px] animate-pop overflow-y-auto rounded-[28px] bg-panel shadow-2xl ring-1 ring-line"
      >
        {/* the art fades into the card, so repaint it when the theme changes */}
        <NightArt key={theme} word={firstTime ? "Hello" : "New look?"} edge="--color-panel" className="aspect-[2.5/1]" />
        <div className="px-6 pb-6 sm:px-8 sm:pb-8">
        <div className="text-center">
          <h2 className="text-[22px] font-bold tracking-tight">{firstTime ? "Welcome to the office" : "Your name and look"}</h2>
          <p className="mx-auto mt-1.5 max-w-[360px] text-[14px] leading-relaxed text-balance text-dim">
            {firstTime ? "Pick a name and a look, then walk around, chat, and check on the agents at work." : "Everyone in the office sees the change right away."}
          </p>
        </div>

        <AccountRow enabled={auth.enabled} />

        <label className="mt-5 block text-[12px] font-semibold text-dim">Name</label>
        <input
          ref={input}
          value={name}
          maxLength={20}
          onChange={(e) => setName(e.target.value)}
          placeholder="What should people call you?"
          className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-raised px-4 text-[14px] outline-none placeholder:text-faint focus:border-accent/60"
        />

        <div className="mt-5 flex items-center justify-between">
          <span className="text-[12px] font-semibold text-dim">Look</span>
          <div className="flex rounded-full bg-raised p-1 text-[12px] font-semibold">
            {(["Presets", "Make your own"] as const).map((t, i) => (
              <button
                key={t}
                type="button"
                aria-pressed={custom === (i === 1)}
                onClick={() => {
                  setCustom(i === 1);
                  if (i === 1) setLook(startCode(look));
                }}
                className={clsx("rounded-full px-3 py-1 transition", custom === (i === 1) ? "bg-panel text-fg shadow-sm" : "text-dim hover:text-fg")}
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

        <div className="mt-7 flex gap-2">
          {!firstTime && (
            <button type="button" className="h-12 flex-1 rounded-full text-[14px] font-semibold text-dim transition hover:bg-hover hover:text-fg" onClick={() => useOffice.setState({ joinOpen: false })}>
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="flex h-12 flex-[2] items-center justify-center gap-2.5 rounded-full bg-fg text-[15px] font-semibold text-panel transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {firstTime ? "Enter the office" : "Save"}
            <ArrowRight size={17} strokeWidth={2.4} />
          </button>
        </div>
        </div>
      </form>
    </div>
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
