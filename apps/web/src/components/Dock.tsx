"use client";

import { useState } from "react";
import { CircleHelp, MessageSquare, Users, Volume2, VolumeX } from "lucide-react";
import { STATUS, togglePane, totalUnread, useOffice } from "@/lib/store";
import { Avatar, IconButton } from "./ui";
import { StatusMenu } from "./StatusMenu";

const EMOTES = [
  { id: "wave", e: "👋", key: "1" },
  { id: "heart", e: "❤️", key: "2" },
  { id: "coffee", e: "☕", key: "3" },
  { id: "party", e: "🎉", key: "4" },
];

export function Dock() {
  const me = useOffice((s) => s.me);
  const game = useOffice((s) => s.game);
  const muted = useOffice((s) => s.muted);
  const pane = useOffice((s) => (s.sideOpen ? s.pane : null));
  const unread = useOffice(() => totalUnread());
  const [menu, setMenu] = useState(false);

  return (
    <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      <div className="relative flex items-center gap-1 rounded-2xl border border-line bg-panel/95 p-1.5 shadow-2xl backdrop-blur">
        {me ? (
          <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2.5 rounded-xl py-1 pr-3 pl-1 transition hover:bg-hover" title="Your status, name and look">
            <Avatar src={me.avatar} size={30} status={me.status} />
            <span className="hidden text-left min-[640px]:block">
              <span className="block max-w-[110px] truncate text-[13px] leading-4 font-semibold">{me.name}</span>
              <span className="block text-[11px] leading-4 text-dim">{STATUS[me.status].label}</span>
            </span>
          </button>
        ) : (
          <button onClick={() => useOffice.setState({ joinOpen: true })} className="h-9 rounded-xl bg-accent px-4 text-[13px] font-semibold text-white hover:bg-accent-strong">
            Join the office
          </button>
        )}
        {menu && <StatusMenu onClose={() => setMenu(false)} className="bottom-14 left-0" />}

        <div className="mx-1 h-6 w-px bg-line" />
        {EMOTES.map((x, i) => (
          <button
            key={x.id}
            disabled={!me}
            onClick={() => game?.emote(x.id)}
            title={`${x.id} (${x.key})`}
            className={"grid size-9 place-items-center rounded-xl text-[17px] transition hover:-translate-y-0.5 hover:bg-hover disabled:opacity-40 " + (i > 0 ? "max-[519px]:hidden" : "")}
          >
            {x.e}
          </button>
        ))}
        <div className="mx-1 h-6 w-px bg-line" />
        <IconButton label="Chat (T)" active={pane === "chat"} badge={unread} onClick={() => togglePane("chat")}>
          <MessageSquare size={18} />
        </IconButton>
        <IconButton label="People (P)" active={pane === "people"} onClick={() => togglePane("people")}>
          <Users size={18} />
        </IconButton>
        <IconButton label={muted ? "Sound off (M)" : "Sound on (M)"} onClick={() => game?.setMuted(!muted)}>
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </IconButton>
        <IconButton label="Help (?)" className="max-[519px]:hidden" onClick={() => useOffice.setState({ helpOpen: true })}>
          <CircleHelp size={18} />
        </IconButton>
      </div>
    </div>
  );
}
