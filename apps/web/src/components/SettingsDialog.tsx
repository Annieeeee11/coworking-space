"use client";

import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { Ban, Bell, Check, Copy, DoorOpen, Mic, Megaphone, Monitor, Moon, PencilRuler, RefreshCw, Settings2, ShieldCheck, Sun, Unlock, X } from "lucide-react";
import { openEditor, setTheme, signInURL, signOut, unblockPerson, useOffice, type ThemePref } from "@/lib/store";
import { devices, listDevices, pickDevice } from "@/lib/rtc";
import { notifySupported, setNotify } from "@/lib/notify";
import { Avatar, GithubMark } from "./ui";
import { Select } from "./Select";
import { PlushSwitch } from "./PlushSwitch";

type Page = "general" | "media" | "notifications" | "blocked" | "admin" | "access";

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

// Preferences: pages down the left, the chosen page on the right. Each page
// is groups of rows in rounded cards, a control at the end of every row.
function Settings() {
  const admin = useOffice((s) => s.admin);
  const access = useOffice((s) => s.access);
  const [page, setPage] = useState<Page>("general");
  const close = () => useOffice.setState({ settingsOpen: false });

  const pages: { id: Page; label: string; icon: ReactNode }[] = [
    { id: "general", label: "General", icon: <Settings2 size={17} /> },
    { id: "media", label: "Audio and video", icon: <Mic size={17} /> },
    { id: "notifications", label: "Notifications", icon: <Bell size={17} /> },
    { id: "blocked", label: "Blocked people", icon: <Ban size={17} /> },
    ...(admin ? [{ id: "admin" as const, label: "Admin", icon: <ShieldCheck size={17} /> }] : []),
    ...(admin && access ? [{ id: "access" as const, label: "Who can come in", icon: <DoorOpen size={17} /> }] : []),
  ];
  const shown = pages.some((p) => p.id === page) ? page : "general";
  const title = pages.find((p) => p.id === shown)!.label;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3 backdrop-blur-sm sm:p-6" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-[min(680px,92dvh)] w-full max-w-[880px] animate-pop flex-col overflow-hidden rounded-[22px] border border-line bg-panel shadow-float sm:flex-row"
      >
        <nav aria-label="Settings pages" className="shrink-0 border-line max-sm:border-b sm:flex sm:w-[220px] sm:flex-col sm:border-r sm:bg-raised/40 sm:p-4">
          <div className="hidden px-2.5 pb-2 text-[12.5px] font-medium text-faint sm:block">Preferences</div>
          <div className="flex gap-1 overflow-x-auto p-2 max-sm:mr-11 sm:flex-col sm:overflow-visible sm:p-0">
            {pages.map((p) => (
              <button
                key={p.id}
                onClick={() => setPage(p.id)}
                aria-current={shown === p.id ? "page" : undefined}
                className={clsx(
                  "flex h-9 shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] font-medium whitespace-nowrap transition",
                  shown === p.id ? "bg-hover text-fg" : "text-dim hover:bg-hover/60 hover:text-fg",
                )}
              >
                <span className={shown === p.id ? "text-fg" : "text-faint"}>{p.icon}</span>
                {p.label}
              </button>
            ))}
          </div>
        </nav>

        <button onClick={close} aria-label="Close" className="absolute top-2 right-2 z-10 grid size-9 place-items-center rounded-full text-dim transition hover:bg-hover hover:text-fg sm:top-4 sm:right-4">
          <X size={18} />
        </button>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-8 sm:px-10 sm:pt-12">
          <h2 className="text-[22px] font-bold tracking-tight max-sm:hidden">{title}</h2>
          {shown === "general" && <GeneralPage close={close} />}
          {shown === "media" && <MediaPage />}
          {shown === "notifications" && <NotificationsPage />}
          {shown === "blocked" && <BlockedPage />}
          {shown === "admin" && <AdminPage close={close} />}
          {shown === "access" && <AccessPage />}
        </div>
      </div>
    </div>
  );
}

// ---------- building blocks ----------

function Group({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7 first:mt-5 sm:first:mt-7">
      <div className="mb-2.5 flex min-h-8 items-center justify-between gap-3 px-1">
        <h3 className="text-[13px] font-medium text-faint">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("divide-y divide-line rounded-2xl border border-line bg-raised/40 px-4", className)}>{children}</div>;
}

function Row({ label, sub, children, htmlFor }: { label: ReactNode; sub?: ReactNode; children?: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex min-h-[58px] items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-[14px] font-medium">
          {label}
        </label>
        {sub && <div className="mt-0.5 text-[12.5px] leading-snug text-dim">{sub}</div>}
      </div>
      {children && <div className="flex min-w-0 shrink-0 items-center justify-end gap-2">{children}</div>}
    </div>
  );
}

function SwitchRow({ id, label, sub, on, onChange }: { id: string; label: string; sub?: ReactNode; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={label} sub={sub} htmlFor={id}>
      <PlushSwitch id={id} checked={on} onCheckedChange={onChange} />
    </Row>
  );
}

function SoftButton({ className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={clsx("flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-hover px-3.5 text-[13px] font-semibold transition hover:bg-line disabled:opacity-40", className)}
    />
  );
}

const Note = ({ children, className }: { children: ReactNode; className?: string }) => <p className={clsx("mt-2.5 px-1 text-[12.5px] leading-relaxed text-faint", className)}>{children}</p>;

// ---------- pages ----------

const THEMES: { value: ThemePref; label: string; icon: ReactNode }[] = [
  { value: "system", label: "Follow system", icon: <Monitor size={15} /> },
  { value: "light", label: "Light", icon: <Sun size={15} /> },
  { value: "dark", label: "Dark", icon: <Moon size={15} /> },
];

function GeneralPage({ close }: { close: () => void }) {
  const themePref = useOffice((s) => s.themePref);
  const muted = useOffice((s) => s.muted);
  const minimap = useOffice((s) => s.minimap);
  const game = useOffice((s) => s.game);
  return (
    <>
      <Group title="Account">
        <AccountCard close={close} />
      </Group>
      <Group title="Appearance">
        <Card>
          <Row label="Theme">
            <Select label="Theme" value={themePref} options={THEMES} onChange={setTheme} />
          </Row>
        </Card>
      </Group>
      <Group title="Office">
        <Card>
          <SwitchRow id="set-sound" label="Sound effects" on={!muted} onChange={(v) => game?.setMuted(!v)} />
          <SwitchRow id="set-minimap" label="Show the minimap" sub="The small map in the corner." on={minimap} onChange={(v) => useOffice.setState({ minimap: v })} />
        </Card>
      </Group>
    </>
  );
}

// who you are in the office, and the way to change it
function AccountCard({ close }: { close: () => void }) {
  const me = useOffice((s) => s.me);
  const auth = useOffice((s) => s.auth);
  const acct = auth.account;
  const edit = () => {
    close();
    useOffice.setState({ joinOpen: true });
  };
  return (
    <Card className="!px-0">
      <div className="flex flex-wrap items-center gap-3.5 px-4 py-3.5">
        <Avatar src={me?.avatar || acct?.avatar} size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{me?.name || acct?.name || "Guest"}</div>
          <div className="truncate text-[13px] text-dim">{acct ? `@${acct.login} · saved on every device` : "Guest · saved in this browser only"}</div>
        </div>
        <div className="flex gap-2">
          <SoftButton onClick={edit}>Name and look</SoftButton>
          {acct ? (
            <SoftButton onClick={signOut}>Sign out</SoftButton>
          ) : (
            auth.enabled && (
              <a href={signInURL()} className="flex h-9 shrink-0 items-center gap-2 rounded-xl bg-fg px-3.5 text-[13px] font-semibold text-panel transition hover:opacity-90">
                <GithubMark size={15} /> Sign in
              </a>
            )
          )}
        </div>
      </div>
    </Card>
  );
}

function MediaPage() {
  return (
    <>
      <Group title="Devices">
        <Card>
          <DeviceRow kind="audioinput" label="Microphone" />
          <DeviceRow kind="videoinput" label="Camera" />
        </Card>
        <Note>Voice and video go straight between browsers. The office server only passes along the handshake.</Note>
      </Group>
    </>
  );
}

function DeviceRow({ kind, label }: { kind: "audioinput" | "videoinput"; label: string }) {
  const key = kind === "audioinput" ? "mic" : "cam";
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const [cur, setCur] = useState(devices[key]);
  useEffect(() => {
    listDevices(kind).then(setList);
  }, [kind]);
  // browsers also list a "default" entry that repeats a real device; the first row already covers it
  const real = list.filter((d) => d.deviceId && d.deviceId !== "default");
  const options = [{ value: "", label: "System default" }, ...real.map((d, i) => ({ value: d.deviceId, label: d.label || `${label} ${i + 1}` }))];
  return (
    <Row label={label}>
      <Select
        label={label}
        value={options.some((o) => o.value === cur) ? cur : ""}
        options={options}
        onChange={(v) => {
          setCur(v);
          pickDevice(key, v);
        }}
        className="max-w-[min(300px,52vw)]"
      />
    </Row>
  );
}

function NotificationsPage() {
  const notify = useOffice((s) => s.notify);
  const [err, setErr] = useState("");
  return (
    <Group title="Desktop">
      <Card>
        <SwitchRow
          id="set-notify"
          label="Desktop notifications"
          sub="Direct messages, @mentions and waves while the office is in another tab."
          on={notify}
          onChange={async (v) => {
            const now = await setNotify(v);
            useOffice.setState({ notify: now });
            setErr(v && !now ? (notifySupported() ? "Your browser blocked notifications. Allow them in the address bar, then try again." : "This browser can't show notifications.") : "");
          }}
        />
      </Card>
      {err && <Note className="!text-danger">{err}</Note>}
      <Note>Focus mode pauses them.</Note>
    </Group>
  );
}

function BlockedPage() {
  const blocked = useOffice((s) => s.blocked);
  return (
    <Group title="People you've blocked">
      {blocked.length === 0 ? (
        <Card>
          <Row label="Nobody" sub="Block someone from the ⋯ menu next to their name: you won't see their messages or hear them." />
        </Card>
      ) : (
        <Card>
          {blocked.map((b, i) => (
            <Row key={b.name + i} label={b.name} sub={b.login && `@${b.login}`}>
              <SoftButton onClick={() => unblockPerson(i)}>Unblock</SoftButton>
            </Row>
          ))}
        </Card>
      )}
      <Note>Only this browser knows who you&apos;ve blocked.</Note>
    </Group>
  );
}

// only admins see this: announcements, the map editor, spotlight and unlocking rooms
function AdminPage({ close }: { close: () => void }) {
  const game = useOffice((s) => s.game);
  const locks = useOffice((s) => s.locks);
  const rooms = useOffice((s) => s.rooms);
  const meId = useOffice((s) => s.me?.id);
  const spot = useOffice((s) => s.mine.spot);
  const [text, setText] = useState("");
  const locked = rooms.filter((r) => locks[r.id]);
  return (
    <>
      <Group title="Announce">
        <form
          className="rounded-2xl border border-line bg-raised/40 p-3"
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
            aria-label="Announcement"
            placeholder="Announce something to everyone in the office…"
            className="w-full resize-none rounded-xl bg-transparent px-1 py-1 text-[14px] outline-none placeholder:text-faint"
          />
          <div className="flex justify-end">
            <button disabled={!text.trim()} className="flex h-9 items-center gap-2 rounded-xl bg-accent px-3.5 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:opacity-40">
              <Megaphone size={15} /> Announce
            </button>
          </div>
        </form>
      </Group>
      <Group title="Office">
        <Card>
          <Row label="Map" sub="Move desks, rooms and decorations.">
            <SoftButton onClick={() => { close(); openEditor(true); }}>
              <PencilRuler size={14} /> Edit the map
            </SoftButton>
          </Row>
          <Row label="Spotlight" sub="The whole office hears you, wherever they are.">
            <SoftButton onClick={() => meId && (spot ? game?.endSpotlight() : game?.mod("spotlight", { to: meId }))}>
              <Megaphone size={14} /> {spot ? "End my spotlight" : "Spotlight me"}
            </SoftButton>
          </Row>
          {locked.map((r) => (
            <Row key={r.id} label={`🔒 ${r.name}`} sub="Locked">
              <SoftButton onClick={() => game?.mod("unlock", { room: r.id })}>
                <Unlock size={14} /> Unlock
              </SoftButton>
            </Row>
          ))}
        </Card>
        <Note>People&apos;s ⋯ menu has Spotlight, Mute and Remove; hover a chat message to remove it. Admins are the office host and GitHub logins in the ADMINS setting.</Note>
      </Group>
    </>
  );
}

// only admins see this: open office or members only, the invite link, members
function AccessPage() {
  const access = useOffice((s) => s.access);
  const game = useOffice((s) => s.game);
  const [login, setLogin] = useState("");
  const [copied, setCopied] = useState(false);
  if (!access) return null;
  const link = `${window.location.origin}/?invite=${access.invite}`;
  return (
    <>
      <Group title="Access">
        <Card>
          <SwitchRow
            id="set-members"
            label="Members only"
            sub={
              access.membersOnly
                ? "Only admins, members and people with the invite link get in. Teammates whose agents are connected get in with their personal link."
                : "Anyone with the office link can walk in. Turn this on to keep the office to your team."
            }
            on={access.membersOnly}
            onChange={(v) => game?.access("membersOnly", { on: v })}
          />
        </Card>
      </Group>
      <Group
        title="Invite link"
        right={
          <SoftButton
            onClick={() => {
              navigator.clipboard?.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
          </SoftButton>
        }
      >
        <Card className="py-3.5">
          <code className="block truncate font-mono text-[13px] text-dim">{link}</code>
        </Card>
        <Note>
          Whoever opens it gets in. Signed in with GitHub, they become a member for good.{" "}
          <button onClick={() => game?.access("newInvite")} className="inline-flex items-center gap-1 font-semibold text-dim hover:text-fg">
            <RefreshCw size={12} /> New link
          </button>{" "}
          (the old one stops working).
        </Note>
      </Group>
      <Group title="Members">
        {access.signIn ? (
          <>
            <form
              className="mb-2.5 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (login.trim() && game?.access("addMember", { text: login.trim() })) setLogin("");
              }}
            >
              <input
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="GitHub login"
                aria-label="GitHub login"
                maxLength={40}
                className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-accent/60"
              />
              <button disabled={!login.trim()} className="h-9 rounded-xl bg-accent px-4 text-[13px] font-semibold text-white hover:bg-accent-strong disabled:opacity-40">
                Add
              </button>
            </form>
            <Card>
              {access.members.length === 0 ? (
                <Row label="No members yet" sub="People who come in with the invite link while signed in are added here." />
              ) : (
                access.members.map((m) => (
                  <Row key={m} label={`@${m}`}>
                    <SoftButton onClick={() => game?.access("removeMember", { text: m })} className="hover:!text-danger">
                      Remove
                    </SoftButton>
                  </Row>
                ))
              )}
            </Card>
          </>
        ) : (
          <Card>
            <Row label="Needs GitHub sign-in" sub="Members are GitHub accounts, so this needs GitHub sign-in set up (see the README). Until then, the invite link is how people get in." />
          </Card>
        )}
      </Group>
    </>
  );
}
