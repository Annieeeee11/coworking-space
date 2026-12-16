"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { Check, Copy, Megaphone, Moon, PencilRuler, RefreshCw, Sun, Unlock, X } from "lucide-react";
import { openEditor, setTheme, unblockPerson, useOffice, type Theme } from "@/lib/store";
import { devices, listDevices, pickDevice } from "@/lib/rtc";
import { notifySupported, setNotify } from "@/lib/notify";

export function SettingsDialog() {
  const open = useOffice((s) => s.settingsOpen);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && useOffice.setState({ settingsOpen: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  return <Settings />;
}

function Settings() {
  const theme = useOffice((s) => s.theme);
  const muted = useOffice((s) => s.muted);
  const minimap = useOffice((s) => s.minimap);
  const game = useOffice((s) => s.game);
  const notify = useOffice((s) => s.notify);
  const [notifyErr, setNotifyErr] = useState("");
  const close = () => useOffice.setState({ settingsOpen: false });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4 backdrop-blur-sm" onClick={close}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-[480px] animate-pop overflow-y-auto rounded-3xl border border-line bg-panel p-6 shadow-float">
        <div className="flex items-start justify-between">
          <h2 className="text-[20px] font-bold tracking-tight">Settings</h2>
          <button onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-dim hover:bg-hover hover:text-fg">
            <X size={18} />
          </button>
        </div>

        <Section title="Appearance">
          <div className="grid grid-cols-2 gap-2">
            {(["light", "dark"] as Theme[]).map((t) => (
              <button
                key={t}
                onClick={() => setTheme(t)}
                className={clsx("flex items-center gap-2.5 rounded-xl border p-3 text-left text-[13.5px] font-semibold transition", theme === t ? "border-accent bg-accent/10" : "border-line hover:bg-hover")}
              >
                {t === "light" ? <Sun size={17} /> : <Moon size={17} />}
                {t === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Audio and video">
          <DevicePicker kind="audioinput" label="Microphone" />
          <DevicePicker kind="videoinput" label="Camera" />
          <p className="text-[12px] text-faint">Voice and video go straight between browsers. The office server only passes along the handshake.</p>
        </Section>

        <Section title="Office">
          <Toggle label="Sound effects" on={!muted} onChange={(v) => game?.setMuted(!v)} />
          <Toggle label="Show the minimap" on={minimap} onChange={(v) => useOffice.setState({ minimap: v })} />
        </Section>

        <Section title="Notifications">
          <Toggle
            label="Desktop notifications"
            on={notify}
            onChange={async (v) => {
              const now = await setNotify(v);
              useOffice.setState({ notify: now });
              setNotifyErr(v && !now ? (notifySupported() ? "Your browser blocked notifications. Allow them in the address bar, then try again." : "This browser can't show notifications.") : "");
            }}
          />
          {notifyErr && <p className="text-[12px] text-danger">{notifyErr}</p>}
          <p className="text-[12px] text-faint">For direct messages, @mentions and waves while the office is in another tab. Focus pauses them.</p>
        </Section>

        <BlockedSection />
        <AdminSection close={close} />
        <AccessSection />
      </div>
    </div>
  );
}

// only admins see this: open office or members only, the invite link, members
function AccessSection() {
  const admin = useOffice((s) => s.admin);
  const access = useOffice((s) => s.access);
  const game = useOffice((s) => s.game);
  const [login, setLogin] = useState("");
  const [copied, setCopied] = useState(false);
  if (!admin || !access) return null;
  const link = `${window.location.origin}/?invite=${access.invite}`;
  return (
    <Section title="Who can come in">
      <Toggle label="Members only" on={access.membersOnly} onChange={(v) => game?.access("membersOnly", { on: v })} />
      <p className="text-[12px] text-faint">
        {access.membersOnly
          ? "Only admins, members and people with the invite link get in. Teammates whose agents are connected get in with their personal link."
          : "Anyone with the office link can walk in. Turn this on to keep the office to your team."}
      </p>
      <div className="rounded-xl bg-raised p-3">
        <div className="text-[13px] font-semibold">Invite link</div>
        <p className="mt-0.5 text-[12px] text-dim">Whoever opens it gets in. Signed in with GitHub, they become a member for good.</p>
        <div className="mt-2 flex gap-1.5">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-base px-2 py-1.5 text-[12px] text-dim">{link}</code>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="flex h-8 items-center gap-1 rounded-lg bg-hover px-2.5 text-[12px] font-semibold hover:bg-line"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <button onClick={() => game?.access("newInvite")} className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-dim hover:text-fg">
          <RefreshCw size={12} /> New link (the old one stops working)
        </button>
      </div>
      <div className="rounded-xl bg-raised p-3">
        <div className="text-[13px] font-semibold">Members</div>
        {access.signIn ? (
          <>
            <form
              className="mt-2 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (login.trim() && game?.access("addMember", { text: login.trim() })) setLogin("");
              }}
            >
              <input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="GitHub login"
                maxLength={40}
                className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-base px-2 text-[13px] outline-none placeholder:text-faint focus:border-accent/60"
              />
              <button disabled={!login.trim()} className="h-8 rounded-lg bg-accent px-3 text-[12px] font-semibold text-white hover:bg-accent-strong disabled:opacity-40">Add</button>
            </form>
            {access.members.length === 0 ? (
              <p className="mt-2 text-[12px] text-faint">No members yet. People who come in with the invite link while signed in are added here.</p>
            ) : (
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {access.members.map((m) => (
                  <li key={m} className="flex items-center justify-between rounded-lg px-2 py-1 text-[13px] hover:bg-hover">
                    @{m}
                    <button onClick={() => game?.access("removeMember", { text: m })} className="text-[12px] font-semibold text-dim hover:text-danger">Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="mt-0.5 text-[12px] text-dim">Members are GitHub accounts, so this needs GitHub sign-in set up (see the README). Until then, the invite link is how people get in.</p>
        )}
      </div>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5 space-y-2.5">
      <h3 className="text-[11.5px] font-bold tracking-wide text-faint uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-xl bg-raised px-3 py-2.5 text-[13.5px]">
      {label}
      <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className={clsx("relative h-6 w-10 rounded-full transition", on ? "bg-accent" : "bg-faint/50")}>
        <span className={clsx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function DevicePicker({ kind, label }: { kind: "audioinput" | "videoinput"; label: string }) {
  const key = kind === "audioinput" ? "mic" : "cam";
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const [cur, setCur] = useState(devices[key]);
  useEffect(() => {
    listDevices(kind).then(setList);
  }, [kind]);
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl bg-raised px-3 py-2 text-[13.5px]">
      {label}
      <select
        value={cur}
        onChange={(e) => { setCur(e.target.value); pickDevice(key, e.target.value); }}
        className="max-w-[60%] truncate rounded-lg border border-line bg-panel px-2 py-1.5 text-[13px]"
      >
        <option value="">System default</option>
        {list.filter((d) => d.deviceId).map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>
        ))}
      </select>
    </label>
  );
}

function BlockedSection() {
  const blocked = useOffice((s) => s.blocked);
  return (
    <Section title="Blocked people">
      {blocked.length === 0 ? (
        <p className="text-[12.5px] text-faint">Nobody. Block someone from the ⋯ menu next to their name: you won&apos;t see their messages or hear them. Only this browser knows.</p>
      ) : (
        <ul className="space-y-1.5">
          {blocked.map((b, i) => (
            <li key={b.name + i} className="flex items-center justify-between rounded-xl bg-raised px-3 py-2 text-[13.5px]">
              <span className="truncate">
                {b.name}
                {b.login && <span className="ml-1.5 text-[12px] text-faint">@{b.login}</span>}
              </span>
              <button onClick={() => unblockPerson(i)} className="rounded-lg px-2 py-1 text-[12px] font-semibold text-dim hover:bg-hover hover:text-fg">Unblock</button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// only admins see this: announcements, the map editor, and unlocking rooms
function AdminSection({ close }: { close: () => void }) {
  const admin = useOffice((s) => s.admin);
  const game = useOffice((s) => s.game);
  const locks = useOffice((s) => s.locks);
  const rooms = useOffice((s) => s.rooms);
  const meId = useOffice((s) => s.me?.id);
  const spot = useOffice((s) => s.mine.spot);
  const [text, setText] = useState("");
  if (!admin) return null;
  const locked = rooms.filter((r) => locks[r.id]);
  return (
    <Section title="Admin">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && game?.mod("announce", { text: text.trim() })) setText(""); // the banner shows for you too
        }}
      >
        <textarea
          value={text}
          maxLength={200}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          placeholder="Announce something to everyone in the office…"
          className="w-full resize-none rounded-xl border border-line bg-base px-3 py-2 text-[13.5px] outline-none placeholder:text-faint focus:border-accent/60"
        />
        <button disabled={!text.trim()} className="flex h-9 items-center gap-2 rounded-xl bg-accent px-3.5 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:opacity-40">
          <Megaphone size={15} /> Announce
        </button>
      </form>
      <button onClick={() => { close(); openEditor(true); }} className="flex w-full items-center gap-2.5 rounded-xl bg-raised px-3 py-2.5 text-left text-[13.5px] font-medium hover:bg-hover">
        <PencilRuler size={16} className="text-dim" /> Edit the map
      </button>
      <button
        onClick={() => meId && (spot ? game?.endSpotlight() : game?.mod("spotlight", { to: meId }))}
        className="flex w-full items-center gap-2.5 rounded-xl bg-raised px-3 py-2.5 text-left text-[13.5px] font-medium hover:bg-hover"
      >
        <Megaphone size={16} className="text-dim" /> {spot ? "End my spotlight" : "Spotlight me: the whole office hears me"}
      </button>
      {locked.map((r) => (
        <div key={r.id} className="flex items-center justify-between rounded-xl bg-raised px-3 py-2 text-[13.5px]">
          🔒 {r.name} is locked
          <button onClick={() => game?.mod("unlock", { room: r.id })} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-dim hover:bg-hover hover:text-fg">
            <Unlock size={13} /> Unlock
          </button>
        </div>
      ))}
      <p className="text-[12px] text-faint">
        People&apos;s ⋯ menu has Spotlight, Mute and Remove; hover a chat message to remove it. Admins are the office host and GitHub logins in the ADMINS setting.
      </p>
    </Section>
  );
}
