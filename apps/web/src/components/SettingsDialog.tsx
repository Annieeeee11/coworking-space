"use client";

import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import { Ban, Bell, Check, Copy, DoorOpen, Mic, Megaphone, Monitor, Moon, PencilLine, PencilRuler, RefreshCw, Settings2, Shirt, ShieldCheck, Sun, Unlock, X } from "lucide-react";
import { openEditor, setPaneArt, setTheme, signInURL, signOut, unblockPerson, useOffice, type PaneArt, type ThemePref } from "@/lib/store";
import { devices, listDevices, pickDevice } from "@/lib/rtc";
import { notifySupported, setNotify } from "@/lib/notify";
import { Avatar, GithubMark } from "./ui";
import { Select } from "./Select";
import { PlushSwitch } from "./plush/plush-switch";
import { PlushButton } from "./plush/plush-button";
import { PlushSegmented, PlushSegmentedItem } from "./plush/plush-segmented";
import { PALETTES, type Palette } from "./Crayon";
import { LookPicker } from "./LookPicker";

type Page = "general" | "look" | "media" | "notifications" | "blocked" | "admin" | "access";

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
  const [page, setPage] = useState<Page>(() => useOffice.getState().settingsPage as Page);
  const close = () => useOffice.setState({ settingsOpen: false });

  const pages: { id: Page; label: string; icon: ReactNode }[] = [
    { id: "general", label: "General", icon: <Settings2 size={17} /> },
    { id: "look", label: "Your look", icon: <Shirt size={17} /> },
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

        <SoftButton onClick={close} aria-label="Close" title="Close (Esc)" className="!absolute top-2 right-2 z-10 size-9 px-0 sm:top-4 sm:right-4">
          <X size={18} />
        </SoftButton>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-8 sm:px-10 sm:pt-12">
          <h2 className="text-[22px] font-bold tracking-tight max-sm:hidden">{title}</h2>
          {shown === "general" && <GeneralPage openLook={() => setPage("look")} />}
          {shown === "look" && <LookPage />}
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
      <div className="min-w-0 flex-1">
        <label htmlFor={htmlFor} className="block text-[14px] font-medium">
          {label}
        </label>
        {sub && <div className="mt-0.5 text-[12.5px] leading-snug text-dim">{sub}</div>}
      </div>
      {children && <div className="flex max-w-[62%] min-w-0 items-center justify-end gap-2">{children}</div>}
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

// buttons are the library's plush button: oat fur for everyday actions, violet for the main one
function SoftButton({ className, ...rest }: React.ComponentProps<typeof PlushButton>) {
  return <PlushButton size="sm" shape="rounded" className={clsx("h-9 gap-1.5 px-4 text-[13px] [&_svg]:size-3.5", className)} {...rest} />;
}
const MAIN = "[--plush-button-color:var(--color-accent)] [--plush-button-ink:white]";

const Note = ({ children, className }: { children: ReactNode; className?: string }) => <p className={clsx("mt-2.5 px-1 text-[12.5px] leading-relaxed text-faint", className)}>{children}</p>;

// ---------- pages ----------

const THEMES: { value: ThemePref; label: string; short: string; icon: ReactNode }[] = [
  { value: "system", label: "Follow system", short: "System", icon: <Monitor size={14} /> },
  { value: "light", label: "Light", short: "Light", icon: <Sun size={14} /> },
  { value: "dark", label: "Dark", short: "Dark", icon: <Moon size={14} /> },
];
// the segmented control's felt in this app's colours: oat track, dark pad, like the buttons
const SEGMENTED = "[--plush-segmented-track:oklch(0.89_0.05_75)] [--plush-segmented-pad:oklch(0.3_0.02_60)] [--plush-segmented-ink:oklch(0.42_0.03_60)] [--plush-segmented-ink-active:white]";

// a little crayon swatch for each pane art choice
const swatch = (background: string) => <span className="block size-3.5 rounded-full" style={{ background }} />;
const tone = (p: Palette) => `linear-gradient(135deg, ${p.strokes[2]}, ${p.strokes[6]})`;
const all = [PALETTES.violet, PALETTES.meadow, PALETTES.ocean, PALETTES.sunset];
const PANE_ARTS: { value: PaneArt; label: string; icon: ReactNode }[] = [
  { value: "colourful", label: "Colourful", icon: swatch(`conic-gradient(${all.map((p, i) => `${p.strokes[4]} ${i * 25}% ${(i + 1) * 25}%`).join(", ")})`) },
  { value: "violet", label: "Violet", icon: swatch(tone(PALETTES.violet)) },
  { value: "ocean", label: "Ocean", icon: swatch(tone(PALETTES.ocean)) },
  { value: "sunset", label: "Sunset", icon: swatch(tone(PALETTES.sunset)) },
  { value: "meadow", label: "Meadow", icon: swatch(tone(PALETTES.meadow)) },
  { value: "plain", label: "Plain", icon: <span className="block size-3.5 rounded-full border border-line bg-raised" /> },
];

function GeneralPage({ openLook }: { openLook: () => void }) {
  const themePref = useOffice((s) => s.themePref);
  const paneArt = useOffice((s) => s.paneArt);
  const muted = useOffice((s) => s.muted);
  const minimap = useOffice((s) => s.minimap);
  const game = useOffice((s) => s.game);
  return (
    <>
      <Group title="Account">
        <AccountCard openLook={openLook} />
      </Group>
      <Group title="Appearance">
        <Card>
          <Row label="Theme">
            <PlushSegmented aria-label="Theme" size="sm" value={themePref} onValueChange={(v) => setTheme(v as ThemePref)} className={SEGMENTED}>
              {THEMES.map((t) => (
                <PlushSegmentedItem key={t.value} value={t.value} aria-label={t.label} title={t.label}>
                  {t.icon}
                  <span className="max-sm:hidden">{t.short}</span>
                </PlushSegmentedItem>
              ))}
            </PlushSegmented>
          </Row>
          <Row label="Pane art" sub="Crayon headers on the side panes. Colourful gives each pane its own.">
            <Select plush label="Pane art" value={paneArt} options={PANE_ARTS} onChange={setPaneArt} />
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
function AccountCard({ openLook }: { openLook: () => void }) {
  const me = useOffice((s) => s.me);
  const auth = useOffice((s) => s.auth);
  const acct = auth.account;
  return (
    <Card className="!px-0">
      <div className="flex flex-wrap items-center gap-3.5 px-4 py-3.5">
        <Avatar src={me?.avatar || acct?.avatar} size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{me?.name || acct?.name || "Guest"}</div>
          <div className="truncate text-[13px] text-dim">{acct ? `@${acct.login} · saved on every device` : "Guest · saved in this browser only"}</div>
        </div>
        <div className="flex gap-2">
          <SoftButton onClick={openLook}>Edit</SoftButton>
          {acct ? (
            <SoftButton onClick={signOut}>Sign out</SoftButton>
          ) : (
            auth.enabled && (
              <SoftButton asChild className={MAIN}>
                <a href={signInURL()}>
                  <GithubMark size={15} /> Sign in
                </a>
              </SoftButton>
            )
          )}
        </div>
      </div>
    </Card>
  );
}

// your name and look: edit them here; everyone sees the change when you save
function LookPage() {
  const game = useOffice((s) => s.game);
  const me = useOffice((s) => s.me);
  const acct = useOffice((s) => s.auth.account);
  const saved = { name: me?.name ?? acct?.name ?? "", look: me?.lookName ?? acct?.look ?? "hoodie" };
  const [name, setName] = useState(saved.name);
  const [look, setLook] = useState(saved.look);
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState(false);
  const changed = name.trim() !== saved.name || look !== saved.look;
  const save = () => {
    const n = name.trim().slice(0, 20) || "guest";
    game?.join(n, look);
    // the server saves it to the account; keep our copy in step
    useOffice.setState((s) => ({ auth: s.auth.account ? { ...s.auth, account: { ...s.auth.account, name: n, look } } : s.auth }));
    setName(n);
    setEditing(false);
    setDone(true);
    setTimeout(() => setDone(false), 1600);
  };
  return (
    <>
      <Group title="Name">
        <Card>
          {editing ? (
            <form
              className="flex items-center gap-2 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                setEditing(false);
              }}
            >
              <input
                autoFocus
                aria-label="Name"
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
                placeholder="What should people call you?"
                className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 text-[14px] outline-none placeholder:text-faint focus:border-accent/60"
              />
              <SoftButton type="submit">Done</SoftButton>
            </form>
          ) : (
            <Row label={<span className="block truncate">{name.trim() || "guest"}</span>} sub="What people see over your head and in chat.">
              <SoftButton onClick={() => setEditing(true)}>
                <PencilLine size={14} /> Edit
              </SoftButton>
            </Row>
          )}
        </Card>
      </Group>
      <Group title="Look">
        <LookPicker look={look} onChange={setLook} />
      </Group>
      <div className="mt-6 flex items-center justify-end gap-2">
        {changed && (
          <button
            type="button"
            className="h-9 rounded-xl px-3 text-[13px] font-semibold text-dim transition hover:text-fg"
            onClick={() => {
              setName(saved.name);
              setLook(saved.look);
              setEditing(false);
            }}
          >
            Undo
          </button>
        )}
        <SoftButton onClick={save} disabled={!changed || !me} className={clsx(MAIN, "px-6")}>
          {done ? <Check size={15} /> : null}
          {done ? "Saved" : "Save"}
        </SoftButton>
      </div>
    </>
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
        plush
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
            <SoftButton type="submit" disabled={!text.trim()} className={MAIN}>
              <Megaphone size={15} /> Announce
            </SoftButton>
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
          Whoever opens it gets in. Signed in with GitHub, they become a member for good.
        </Note>
        <SoftButton onClick={() => game?.access("newInvite")} className="mt-3 ml-1" title="Make a new invite link. The old one stops working.">
          <RefreshCw size={14} /> New link
        </SoftButton>
        <Note className="mt-1.5">A new link stops the old one working.</Note>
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
              <SoftButton type="submit" disabled={!login.trim()} className={MAIN}>
                Add
              </SoftButton>
            </form>
            <Card>
              {access.members.length === 0 ? (
                <Row label="No members yet" sub="People who come in with the invite link while signed in are added here." />
              ) : (
                access.members.map((m) => (
                  <Row key={m} label={`@${m}`}>
                    <SoftButton onClick={() => game?.access("removeMember", { text: m })} className="[--plush-button-ink:var(--color-danger)]">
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
