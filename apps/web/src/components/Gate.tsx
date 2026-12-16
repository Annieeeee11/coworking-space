"use client";

import { Lock } from "lucide-react";
import { signInURL, signOut, useOffice } from "@/lib/store";
import { Button, GithubMark } from "./ui";

// A members-only office that hasn't let this browser in: how to get in.
export function Gate({ signIn, badInvite }: { signIn: boolean; badInvite: boolean }) {
  const account = useOffice((s) => s.auth.account);
  return (
    <div className="grid h-dvh place-items-center bg-base p-6 text-center">
      <div className="w-full max-w-[400px]">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-accent/12 text-accent">
          <Lock size={26} />
        </div>
        <h1 className="mt-4 text-[22px] font-bold tracking-tight">This office is for members</h1>
        {badInvite && <p className="mt-2 rounded-xl bg-danger/10 px-3 py-2 text-[13px] text-danger">That invite link is old or wrong. Ask an admin for a new one.</p>}
        {account ? (
          <p className="mt-2 text-[14px] text-dim">
            You&apos;re signed in as <b className="text-fg">@{account.login}</b>, but you&apos;re not on the member list. Ask an admin to add you, or open an invite link they send you.
          </p>
        ) : (
          <p className="mt-2 text-[14px] text-dim">{signIn ? "Sign in with GitHub if you're a member, or open the invite link an admin sent you." : "Open the invite link an admin sent you to come in."}</p>
        )}
        <div className="mt-6 flex flex-col items-center gap-2">
          {signIn && !account && (
            <a href={signInURL()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#24292f] px-5 text-[14px] font-semibold text-white hover:bg-[#32383f]">
              <GithubMark size={17} /> Sign in with GitHub
            </a>
          )}
          <Button variant="ghost" className="h-10 px-5 text-[13.5px]" onClick={() => location.reload()}>Try again</Button>
          {account && (
            <button onClick={() => signOut()} className="text-[12.5px] text-faint underline-offset-2 hover:underline">
              Sign out
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
