"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp, Hand, LogOut, Mic, MicOff, MonitorUp, Smile, Video, VideoOff, Volume2, VolumeX } from "lucide-react";
import { STATUS, useOffice } from "@/lib/store";
import { devices, listDevices, pickDevice, setCam, setMic, setScreen } from "@/lib/rtc";
import { Avatar } from "./ui";
import { StatusMenu } from "./StatusMenu";

const EMOTES = [
  { id: "wave", e: "👋", key: "1" },
  { id: "heart", e: "❤️", key: "2" },
  { id: "coffee", e: "☕", key: "3" },
  { id: "party", e: "🎉", key: "4" },
  { id: "clap", e: "👏", key: "5" },
  { id: "thumbs", e: "👍", key: "6" },
  { id: "laugh", e: "😂", key: "7" },
  { id: "wow", e: "😮", key: "8" },
];

// The floating bar at the bottom: you, mic, camera, reactions, sound, leave.
export function MediaDock() {
  const me = useOffice((s) => s.me);
  const game = useOffice((s) => s.game);
  const mic = useOffice((s) => s.mic);
  const cam = useOffice((s) => s.cam);
  const muted = useOffice((s) => s.muted);
  const screen = useOffice((s) => s.screen);
  const [menu, setMenu] = useState<null | "status" | "mic" | "cam" | "emoji">(null);
  const toggle = (m: typeof menu) => setMenu((x) => (x === m ? null : m));
  const hand = useOffice((s) => !!s.mine.hand);
  const silenced = useOffice((s) => s.mine.muted); // by an admin

  return (
    <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      <div className="relative flex items-center gap-1 rounded-2xl border border-line bg-panel/95 p-1.5 shadow-float backdrop-blur">
        {me ? (
          <button onClick={() => toggle("status")} className="flex items-center gap-2.5 rounded-xl py-1 pr-3 pl-1 transition hover:bg-hover" title="Your status, name and look">
            <Avatar src={me.avatar} size={32} status={me.status} />
            <span className="hidden text-left min-[720px]:block">
              <span className="block max-w-[110px] truncate text-[13px] leading-4 font-semibold">{me.name}</span>
              <span className="block text-[11px] leading-4 text-dim">{STATUS[me.status].label}</span>
            </span>
          </button>
        ) : (
          <button onClick={() => useOffice.setState({ joinOpen: true })} className="h-10 rounded-xl bg-accent px-4 text-[13px] font-semibold text-white hover:bg-accent-strong">
            Join the office
          </button>
        )}
        {menu === "status" && <StatusMenu onClose={() => setMenu(null)} className="bottom-16 left-0" />}

        <div className="mx-1 h-7 w-px bg-line" />
        <Split
          on={mic}
          disabled={!me || silenced}
          label={silenced ? "An admin muted you" : mic ? "Mute mic" : "Turn on mic"}
          onToggle={() => setMic(!mic)}
          onMenu={() => toggle("mic")}
          icon={mic ? <Mic size={19} /> : <MicOff size={19} />}
        />
        {menu === "mic" && <DeviceMenu kind="audioinput" onClose={() => setMenu(null)} />}
        <Split
          on={cam}
          disabled={!me}
          label={cam ? "Turn off camera" : "Turn on camera"}
          onToggle={() => setCam(!cam)}
          onMenu={() => toggle("cam")}
          icon={cam ? <Video size={19} /> : <VideoOff size={19} />}
        />
        {menu === "cam" && <DeviceMenu kind="videoinput" onClose={() => setMenu(null)} />}
        <button
          disabled={!me}
          onClick={() => setScreen(!screen)}
          title={screen ? "Stop sharing your screen" : "Share your screen with people nearby"}
          aria-label={screen ? "Stop sharing your screen" : "Share your screen"}
          aria-pressed={screen}
          className={clsx(
            "grid size-10 place-items-center rounded-xl transition disabled:opacity-40 max-[520px]:hidden",
            screen ? "bg-accent text-white hover:bg-accent-strong" : "text-dim hover:bg-hover hover:text-fg",
          )}
        >
          <MonitorUp size={19} />
        </button>

        <button
          disabled={!me}
          onClick={() => game?.raiseHand(!hand)}
          title={hand ? "Lower your hand (H)" : "Raise your hand (H)"}
          aria-label={hand ? "Lower your hand" : "Raise your hand"}
          aria-pressed={hand}
          className={clsx("grid size-10 place-items-center rounded-xl transition disabled:opacity-40", hand ? "bg-amber text-[#2a2233] hover:brightness-105" : "text-dim hover:bg-hover hover:text-fg")}
        >
          <Hand size={19} />
        </button>
        <button
          disabled={!me}
          onClick={() => toggle("emoji")}
          title="React (1–8)"
          className={clsx("grid size-10 place-items-center rounded-xl text-dim transition hover:bg-hover hover:text-fg disabled:opacity-40", menu === "emoji" && "bg-hover text-fg")}
        >
          <Smile size={19} />
        </button>
        {menu === "emoji" && (
          <Popover onClose={() => setMenu(null)} className="grid grid-cols-4 gap-1 p-1.5">
            {EMOTES.map((x) => (
              <button key={x.id} onClick={() => { game?.emote(x.id); setMenu(null); }} title={`${x.id} (${x.key})`} className="grid size-10 place-items-center rounded-xl text-[20px] transition hover:-translate-y-0.5 hover:bg-hover">
                {x.e}
              </button>
            ))}
          </Popover>
        )}
        <button onClick={() => game?.setMuted(!muted)} title={muted ? "Sound effects off (M)" : "Sound effects on (M)"} className="grid size-10 place-items-center rounded-xl text-dim transition hover:bg-hover hover:text-fg max-[459px]:hidden">
          {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
        </button>
        <div className="mx-1 h-7 w-px bg-line" />
        <button
          disabled={!me}
          onClick={() => useOffice.setState({ left: true })}
          title="Leave the office"
          className="grid h-10 place-items-center rounded-xl bg-danger px-3 text-white transition hover:brightness-110 disabled:opacity-40"
        >
          <LogOut size={18} />
        </button>
      </div>
    </div>
  );
}

function Split({ on, disabled, label, onToggle, onMenu, icon }: { on: boolean; disabled: boolean; label: string; onToggle: () => void; onMenu: () => void; icon: React.ReactNode }) {
  return (
    <div className={clsx("flex h-10 items-stretch overflow-hidden rounded-xl transition", on ? "bg-ok/15 text-[#1c8f43] dark:text-ok" : "bg-danger/12 text-danger", disabled && "opacity-40")}>
      <button disabled={disabled} onClick={onToggle} title={label} aria-label={label} aria-pressed={on} className="grid w-10 place-items-center hover:bg-black/5 dark:hover:bg-white/5">
        {icon}
      </button>
      <button disabled={disabled} onClick={onMenu} title="Choose device" aria-label="Choose device" className="grid w-5 place-items-center border-l border-current/15 hover:bg-black/5 dark:hover:bg-white/5">
        <ChevronUp size={13} />
      </button>
    </div>
  );
}

function DeviceMenu({ kind, onClose }: { kind: "audioinput" | "videoinput"; onClose: () => void }) {
  const [list, setList] = useState<MediaDeviceInfo[] | null>(null);
  const key = kind === "audioinput" ? "mic" : "cam";
  const [cur, setCur] = useState(devices[key]);
  useEffect(() => {
    listDevices(kind).then(setList);
  }, [kind]);
  return (
    <Popover onClose={onClose} className="w-72 p-1.5">
      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-bold tracking-wide text-faint uppercase">{kind === "audioinput" ? "Microphone" : "Camera"}</div>
      {list === null ? (
        <div className="px-2.5 py-2 text-[13px] text-dim">Looking…</div>
      ) : !list.length ? (
        <div className="px-2.5 py-2 text-[13px] text-dim">None found</div>
      ) : (
        list.map((d, i) => {
          const sel = cur ? cur === d.deviceId : i === 0;
          return (
            <button
              key={d.deviceId || i}
              onClick={() => { setCur(d.deviceId); pickDevice(key, d.deviceId); onClose(); }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-hover"
            >
              <span className="min-w-0 flex-1 truncate">{d.label || `${kind === "audioinput" ? "Microphone" : "Camera"} ${i + 1}`}</span>
              {sel && <Check size={15} className="text-accent" />}
            </button>
          );
        })
      )}
      {list && list.length > 0 && !list[0].label && <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] text-faint">Turn it on once to see device names.</p>}
    </Popover>
  );
}

function Popover({ onClose, className, children }: { onClose: () => void; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    setTimeout(() => window.addEventListener("mousedown", down));
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div ref={ref} className={clsx("absolute bottom-16 left-1/2 z-30 -translate-x-1/2 animate-pop rounded-2xl border border-line bg-panel shadow-float", className)}>
      {children}
    </div>
  );
}
