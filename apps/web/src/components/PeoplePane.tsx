"use client";

import clsx from "clsx";
import { useMemo, useState, useSyncExternalStore } from "react";

const noop = () => () => {};
import { Check, Copy, DoorOpen, Hand, Lock, MapPin, MessageCircle, MicOff, MoreHorizontal, Search, ShieldCheck } from "lucide-react";
import { knockOn, openDM, STATUS, toast, useOffice } from "@/lib/store";
import type { Person } from "@/lib/types";
import { Avatar, AvatarStack, Button, IconButton, SectionTitle, StatusDot } from "./ui";
import { StatusMenu } from "./StatusMenu";
import { PersonMenu } from "./PersonMenu";

export function PeoplePane() {
  const [q, setQ] = useState("");
  const me = useOffice((s) => s.me);
  const people = useOffice((s) => s.people);
  const locks = useOffice((s) => s.locks);
  const rooms = useOffice((s) => s.rooms);
  const game = useOffice((s) => s.game);
  const speaking = useOffice((s) => s.speaking);

  const mine = useOffice((s) => s.mine);
  const admin = useOffice((s) => s.admin);
  const everyone = useMemo(() => {
    const list: (Person & { self?: boolean })[] = [...people];
    if (me) list.unshift({ id: me.id ?? "me", name: me.name, avatar: me.avatar, status: me.status, room: me.room, self: true, hand: mine.hand, muted: mine.muted, admin });
    return list;
  }, [people, me, mine, admin]);
  const shown = everyone.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name;

  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-3">
        <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-base px-3 text-dim focus-within:border-accent/60">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find people" className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint" />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <SectionTitle>Rooms</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          {rooms.map((r) => {
            const inside = everyone.filter((p) => p.room === r.id);
            const here = me?.room === r.id;
            const shut = !here && !!locks[r.id] && !locks[r.id].includes(me?.id ?? "");
            return (
              <button
                key={r.id}
                disabled={!me || here}
                onClick={() => {
                  if (shut) knockOn(r.id);
                  game?.walkToRoom(r.id); // a locked room: walks to its door, and in once let in
                }}
                className={clsx(
                  "group flex flex-col gap-2 rounded-xl border p-2.5 text-left transition",
                  here ? "border-accent/50 bg-accent/10" : "border-line bg-raised/60 hover:border-white/15 hover:bg-raised",
                  !me && "cursor-not-allowed opacity-60",
                )}
              >
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  {locks[r.id] ? <Lock size={13} className="text-[#f2b544]" aria-label="Locked" /> : <DoorOpen size={14} className={here ? "text-accent" : "text-faint"} />}
                  <span className="truncate">{r.name}</span>
                </div>
                <div className="flex h-6 items-center justify-between">
                  {inside.length ? (
                    <AvatarStack
                      people={inside.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, status: p.status, talking: !!speaking[p.self ? "me" : p.id] }))}
                      size={24}
                      max={4}
                      variant="stack"
                      ring={here ? "ring-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-panel))]" : "ring-[color-mix(in_srgb,var(--color-raised)_60%,var(--color-panel))]"}
                    />
                  ) : (
                    <span className="text-[11.5px] text-faint">Empty</span>
                  )}
                  <span className={clsx("text-[11px] font-semibold", here ? "text-accent" : "text-dim opacity-0 group-hover:opacity-100")}>
                    {here ? "You're here" : shut ? "Knock" : "Go →"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <SectionTitle right={<span className="text-[11px] text-faint tabular-nums">{everyone.length}</span>}>In the office</SectionTitle>
        <ul className="flex flex-col gap-0.5">
          {shown.map((p) => (
            <PersonRow key={p.id} p={p} roomLabel={p.room ? roomName(p.room) : undefined} />
          ))}
          {shown.length === 0 && <li className="px-2 py-6 text-center text-[13px] text-faint">{q ? "No one by that name" : "No one here yet"}</li>}
        </ul>

        <Invite />
      </div>
    </div>
  );
}

function PersonRow({ p, roomLabel }: { p: Person & { self?: boolean }; roomLabel?: string }) {
  const game = useOffice((s) => s.game);
  const flash = useOffice((s) => s.flashId === p.id);
  const [more, setMore] = useState(false);
  // raised hands, in the order they went up, among people in the same room
  const handOrder = useOffice((s) => {
    if (!p.hand) return 0;
    const raised = [...s.people, ...(s.me ? [{ id: s.me.id, room: s.me.room, hand: s.mine.hand }] : [])].filter((x) => x.hand && (x.room ?? "") === (p.room ?? ""));
    return raised.sort((a, b) => (a.hand ?? 0) - (b.hand ?? 0)).findIndex((x) => x.id === p.id) + 1;
  });
  const [menu, setMenu] = useState(false);

  return (
    <li className={clsx("group relative flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-hover", flash && "animate-flash")}>
      <Avatar src={p.avatar} size={34} status={p.status} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-[13.5px] font-semibold">
          {p.name}
          {p.self && <span className="text-[11px] font-medium text-faint">you</span>}
          {p.admin && <ShieldCheck size={13} className="shrink-0 text-accent" aria-label="Admin" />}
          {p.muted && <MicOff size={13} className="shrink-0 text-danger" aria-label="Muted by an admin" />}
          {!!p.hand && (
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-amber/20 px-1.5 text-[11px] font-semibold text-fg" title="Hand raised">
              <Hand size={11} /> {handOrder || ""}
            </span>
          )}
        </div>
        <div className="truncate text-[11.5px] text-dim">
          {STATUS[p.status].label}
          {roomLabel && <> · in {roomLabel}</>}
        </div>
      </div>
      {p.self ? (
        <>
          <Button variant="soft" className="h-7 px-2.5 text-[12px]" onClick={() => setMenu((m) => !m)}>
            <StatusDot status={p.status} /> Status
          </Button>
          {menu && <StatusMenu onClose={() => setMenu(false)} className="top-11 right-1" />}
        </>
      ) : (
        <div className="flex gap-0.5 opacity-100 transition min-[900px]:opacity-0 min-[900px]:group-hover:opacity-100 min-[900px]:group-focus-within:opacity-100">
          <IconButton label={`Wave at ${p.name}`} className="size-8" onClick={() => game?.wave(p.id) && toast({ kind: "success", title: `You waved at ${p.name} 👋` }, 2000)}>
            <Hand size={15} />
          </IconButton>
          <IconButton label={`Message ${p.name}`} className="size-8" onClick={() => openDM(p.id)}>
            <MessageCircle size={15} />
          </IconButton>
          <IconButton label={`Walk to ${p.name}`} className="size-8" onClick={() => game?.locate(p.id, true)}>
            <MapPin size={15} />
          </IconButton>
          <IconButton label={`More for ${p.name}`} className="size-8" onClick={() => setMore((m) => !m)}>
            <MoreHorizontal size={15} />
          </IconButton>
          {more && <PersonMenu p={p} onClose={() => setMore(false)} className="top-11 right-1" />}
        </div>
      )}
    </li>
  );
}

function Invite() {
  const [copied, setCopied] = useState(false);
  // read after hydration: the static HTML has no URL to render
  const base = useSyncExternalStore(noop, () => window.location.origin + window.location.pathname, () => "");
  const membersOnly = useOffice((s) => s.membersOnly);
  const invite = useOffice((s) => s.access?.invite);
  const url = membersOnly && invite ? `${base}?invite=${invite}` : base;
  if (membersOnly && !invite)
    return (
      <div className="mt-4 rounded-xl border border-dashed border-line p-3">
        <div className="text-[13px] font-semibold">Invite people</div>
        <p className="mt-0.5 text-[12px] text-dim">This office is members only. Ask an admin for an invite link.</p>
      </div>
    );
  return (
    <div className="mt-4 rounded-xl border border-dashed border-line p-3">
      <div className="text-[13px] font-semibold">Invite people</div>
      <p className="mt-0.5 text-[12px] text-dim">{membersOnly ? "Members only: this invite link lets people in. Make a new one in Settings to turn it off." : "Anyone with this link can walk in and chat."}</p>
      <div className="mt-2 flex gap-1.5">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-base px-2 py-1.5 text-[12px] text-dim">{url}</code>
        <Button
          variant="soft"
          className="h-8 px-2.5"
          onClick={() => {
            navigator.clipboard?.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
