"use client";

import clsx from "clsx";
import { memo, useMemo, useState, useSyncExternalStore } from "react";

const noop = () => () => {};
import { Check, Copy, DoorOpen, Hand, Lock, MapPin, MessageCircle, MicOff, MoreHorizontal, Search, ShieldCheck } from "lucide-react";
import { knockOn, openDM, STATUS, toast, useOffice } from "@/lib/store";
import type { Person } from "@/lib/types";
import { Avatar, AvatarStack, Button, IconButton, SectionTitle, StatusDot, type StackPerson } from "./ui";
import { StatusMenu } from "./StatusMenu";
import { Felt, feltOf, TabChip, usePalette, type Palette } from "./Crayon";
import { PersonMenu } from "./PersonMenu";

export function PeoplePane() {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"people" | "rooms">("people");
  const palette = usePalette("people");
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

  const tabs = [
    { id: "people" as const, label: "People", n: everyone.length },
    { id: "rooms" as const, label: "Rooms", n: rooms.length },
  ];

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" aria-label="People and rooms" className="flex gap-1.5 px-4 pt-3">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="group shrink-0 rounded-xl text-[13px] font-bold transition">
            <TabChip on={tab === t.id} palette={palette} seed={t.id}>
              {t.label}
              <span className="text-[11.5px] font-semibold tabular-nums opacity-70">{t.n}</span>
            </TabChip>
          </button>
        ))}
      </div>

      {tab === "people" ? (
        <>
          <div className="px-4 pt-3">
            <label className="flex h-9 items-center gap-2 rounded-xl border border-line bg-base px-3 text-dim focus-within:border-accent/60">
              <Search size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find people" className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-faint" />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
            <SectionTitle right={<span className="text-[11px] text-faint tabular-nums">{everyone.length}</span>}>In the office</SectionTitle>
            <ul className="flex flex-col gap-0.5">
              {shown.map((p) => (
                <PersonRow key={p.id} p={p} roomLabel={p.room ? roomName(p.room) : undefined} />
              ))}
              {shown.length === 0 && <li className="px-2 py-6 text-center text-[13px] text-faint">{q ? "No one by that name" : "No one here yet"}</li>}
            </ul>
            <Invite />
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-4">
          <div className="grid grid-cols-2 gap-3">
            {rooms.map((r) => {
              const inside = everyone.filter((p) => p.room === r.id);
              const here = me?.room === r.id;
              const shut = !here && !!locks[r.id] && !locks[r.id].includes(me?.id ?? "");
              return (
                <RoomCard
                  key={r.id}
                  name={r.name}
                  locked={!!locks[r.id]}
                  here={here}
                  shut={shut}
                  disabled={!me || here}
                  palette={palette}
                  people={inside.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, status: p.status, talking: !!speaking[p.self ? "me" : p.id] }))}
                  onGo={() => {
                    if (shut) knockOn(r.id);
                    game?.walkToRoom(r.id); // a locked room: walks to its door, and in once let in
                  }}
                />
              );
            })}
          </div>
          {rooms.length === 0 && <p className="py-10 text-center text-[13px] text-faint">This office has no rooms yet.</p>}
        </div>
      )}
    </div>
  );
}

// A room you can walk to: crayon-filled when the art is on, a plain card otherwise
function RoomCard({
  name,
  locked,
  here,
  shut,
  disabled,
  palette,
  people,
  onGo,
}: {
  name: string;
  locked: boolean;
  here: boolean;
  shut: boolean;
  disabled: boolean;
  palette: Palette | null;
  people: StackPerson[];
  onGo: () => void;
}) {
  const body = (ring: string, faint: string) => (
    <>
      <div className="flex items-center gap-1.5 text-[13.5px] font-bold">
        {locked ? <Lock size={14} className="shrink-0 text-[#c98a12]" aria-label="Locked" /> : <DoorOpen size={14} className="shrink-0 opacity-70" />}
        <span className="truncate">{name}</span>
      </div>
      <div className="flex h-6 items-center justify-between gap-1">
        {people.length ? <AvatarStack people={people} size={24} max={4} variant="stack" ring={ring} /> : <span className={clsx("text-[12px]", faint)}>Empty</span>}
        <span className={clsx("text-[11px] font-bold", here ? "" : "opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100")}>{here ? "You're here" : shut ? "Knock" : "Go →"}</span>
      </div>
    </>
  );
  return (
    <button disabled={disabled} onClick={onGo} className={clsx("group text-left transition", disabled && !here && "cursor-not-allowed opacity-60")}>
      {palette ? (
        <Felt
          colour={here ? feltOf(palette) : palette.light[0]}
          ink={here ? "#fff" : palette.ink}
          fur={0.8}
          puff={0.6}
          stitch={false}
          brush
          className="flex flex-col gap-2 rounded-2xl p-3 transition-[scale] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-enabled:group-hover:scale-[1.02] group-enabled:group-active:scale-[0.98]"
        >
          {body("ring-black/15", "opacity-70")}
        </Felt>
      ) : (
        <div className={clsx("flex flex-col gap-2 rounded-xl border p-2.5", here ? "border-accent/50 bg-accent/10" : "border-line bg-raised/60 group-hover:border-white/15 group-hover:bg-raised")}>
          {body(here ? "ring-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-panel))]" : "ring-[color-mix(in_srgb,var(--color-raised)_60%,var(--color-panel))]", "text-faint")}
        </div>
      )}
    </button>
  );
}

// memo: unchanged people stay the same objects, so one person's status redraws one row
const PersonRow = memo(function PersonRow({ p, roomLabel }: { p: Person & { self?: boolean }; roomLabel?: string }) {
  const palette = usePalette("people");
  const tint = palette ? feltOf(palette) : undefined;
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
          <Button variant="soft" tint={tint} className="h-8 px-3 text-[12px]" onClick={() => setMenu((m) => !m)}>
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
});

function Invite() {
  const palette = usePalette("people");
  const tint = palette ? feltOf(palette) : undefined;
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
      <div className="mt-2 flex items-center gap-2">
        <code className="flex h-9 min-w-0 flex-1 items-center truncate rounded-xl bg-base px-3 text-[12px] text-dim">
          <span className="truncate">{url}</span>
        </code>
        <Button
          variant="soft"
          tint={tint}
          className="h-9 px-3.5"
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
