"use client";

import { useEffect } from "react";
import clsx from "clsx";
import { closeMeeting, loadNotify, loadPaneArt, openChat, openMeeting, setTheme, togglePane, useOffice } from "@/lib/store";
import { startRTC, stopRTC } from "@/lib/rtc";
import { Stage } from "./Stage";
import { Rail } from "./Rail";
import { Sidebar } from "./Sidebar";
import { MapHud } from "./MapHud";
import { VideoTiles } from "./VideoTiles";
import { MeetingView } from "./MeetingView";
import { MediaDock } from "./MediaDock";
import { VoiceHint } from "./VoiceHint";
import { Joystick } from "./Joystick";
import { Announcement } from "./Announcement";
import { MapEditor } from "./MapEditor";
import { AgentCard } from "./AgentCard";
import { Toasts } from "./Toasts";
import { JoinDialog } from "./JoinDialog";
import { HelpDialog } from "./HelpDialog";
import { AgentsIntro } from "./AgentsIntro";
import { WelcomeBack, WelcomeCard } from "./Welcome";
import { SettingsDialog } from "./SettingsDialog";
import { CommandPalette } from "./CommandPalette";
import { Button } from "./ui";
import { Gate } from "./Gate";

const typing = () => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
};

export function Office() {
  const sideOpen = useOffice((s) => s.sideOpen);
  const meeting = useOffice((s) => s.meeting); // the meeting view has the dock inside it
  const left = useOffice((s) => s.left);

  useEffect(() => {
    const saved = localStorage.getItem("cw.theme");
    setTheme(saved === "dark" || saved === "system" ? saved : "light");
    loadNotify();
    loadPaneArt();
    // the panel starts closed on phones so the map is visible
    if (window.innerWidth < 900) useOffice.setState({ sideOpen: false });
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useOffice.setState((s) => ({ paletteOpen: !s.paletteOpen }));
        return;
      }
      if (typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useOffice.getState();
      const k = e.key.toLowerCase();
      if (k === "t" && s.me) { e.preventDefault(); openChat(); }
      else if (k === "p") togglePane("people");
      else if (k === "g") togglePane("agents");
      else if (k === "v" && s.me) {
        if (s.meeting) closeMeeting();
        else openMeeting();
      }
      else if (k === "h" && s.me) s.game?.raiseHand(!s.mine.hand)
      else if (k === "?" || (k === "/" && e.shiftKey)) useOffice.setState({ helpOpen: true });
      else if (k === "enter" && s.selectedId && s.me) { e.preventDefault(); useOffice.setState({ cardFocus: s.cardFocus + 1 }); }
    };
    window.addEventListener("keydown", onKey);
    const stop = startRTC();
    return () => { window.removeEventListener("keydown", onKey); stop(); };
  }, []);

  useEffect(() => {
    if (!left) return;
    stopRTC();
    useOffice.getState().game?.leave();
  }, [left]);

  const kicked = useOffice((s) => s.kicked);
  const gated = useOffice((s) => s.gated);
  useEffect(() => {
    if (kicked || gated) stopRTC();
  }, [kicked, gated]);
  if (gated) return <Gate signIn={gated.signIn} badInvite={gated.badInvite} />;
  if (kicked)
    return (
      <div className="grid h-dvh place-items-center bg-base p-6 text-center">
        <div>
          <div className="text-5xl">🚪</div>
          <h1 className="mt-4 text-[22px] font-bold tracking-tight">{kicked.by ? `${kicked.by} removed you from the office` : "You were removed from the office"}</h1>
          <p className="mt-1.5 text-[14px] text-dim">You can come back in about {kicked.minutes} minutes.</p>
          <Button variant="ghost" className="mt-6 h-11 px-6 text-[14px]" onClick={() => location.reload()}>Try again</Button>
        </div>
      </div>
    );

  if (left)
    return (
      <div className="h-dvh overflow-y-auto">
        <WelcomeCard full word="See you soon" title="You left the office" action={{ label: "Come back in", onClick: () => location.reload() }}>
          Your desk stays yours while you&apos;re gone.
        </WelcomeCard>
      </div>
    );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-base">
      <Rail />
      <Sidebar />
      <main className={clsx("@container relative min-w-0 flex-1 overflow-hidden", sideOpen && "max-[899px]:pointer-events-none")}>
        <Stage />
        <MapHud />
        <VideoTiles />
        <MeetingView />
        <AgentCard />
        <Toasts />
        <Announcement />
        <MapEditor />
        <VoiceHint />
        <Joystick />
        {!meeting && <MediaDock />}
      </main>
      <JoinDialog />
      <AgentsIntro />
      <WelcomeBack />
      <HelpDialog />
      <SettingsDialog />
      <CommandPalette />
    </div>
  );
}
