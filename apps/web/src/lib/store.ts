"use client";

import { create } from "zustand";
import type { Access, Agent, ChatMessage, Game, Look, Me, Owner, Person, Locks, Reactions, Room, Status, Visitor, Voice } from "./types";
import { mentions } from "./chat";
import { desktopNotify, notifyOn } from "./notify";

export type Pane = "people" | "chat" | "agents" | "activity";
export type Theme = "light" | "dark";
/** What the person picked: a theme, or whatever the computer is set to. */
export type ThemePref = Theme | "system";
/** The crayon art on the side panes: each pane its own colour, one colour for all, or none. */
export type PaneArt = "colourful" | "violet" | "ocean" | "sunset" | "meadow" | "plain";
const PANE_ARTS: PaneArt[] = ["colourful", "violet", "ocean", "sunset", "meadow", "plain"];

export interface Activity {
  id: number;
  title: string;
  body?: string;
  avatar?: string;
  ts: number;
}

export interface ChatTab {
  key: string; // "office" | "room" | "dm:<personId>"
  label: string;
  log: ChatMessage[];
  unread: number;
  peer?: string; // dm partner id
}

export interface Toast {
  id: number;
  title: string;
  body?: string;
  avatar?: string;
  /** the icon when there's no avatar: done (green tick), info (default) or a problem (red cross) */
  kind?: "success" | "info" | "error";
  action?: { label: string; run: () => void };
}

export const STATUS: Record<Status, { label: string; color: string; hint: string }> = {
  active: { label: "Available", color: "#3fdc6a", hint: "Open to chat" },
  busy: { label: "Busy", color: "#ff5c5c", hint: "Heads down, ping if urgent" },
  focus: { label: "Focus", color: "#a78bfa", hint: "Blocks nearby calls, mutes pop-ups" },
  away: { label: "Away", color: "#f2b544", hint: "Stepped out" },
};

const OFFICE_MAX = 200;

interface State {
  game: Game | null;
  connected: boolean;
  mode: string;
  policy: string;
  rooms: Room[];
  muted: boolean;
  me: Me | null;
  people: Person[];
  agents: Agent[];
  visitors: Visitor[];
  owners: Owner[];
  myOwner: { id: string; name: string } | null;
  selectedId: string | null;
  looks: Look[];

  sideOpen: boolean;
  pane: Pane;
  tabs: ChatTab[];
  activeTab: string;
  toasts: Toast[];
  joinOpen: boolean;
  helpOpen: boolean;
  agentsIntro: boolean; // the "Bring your AI agents" pop-up after entering
  welcomeBack: boolean; // the hello when you walk straight back in
  flashId: string | null;
  prompt: { text: string; err: boolean } | null;
  composerFocus: number; // bump to focus the chat composer
  cardFocus: number; // bump to focus the agent card's message box

  // map + media
  zoom: number;
  place: string;
  nearby: string[];
  minimap: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  /** the page Settings opens on; read once when it opens */
  settingsPage: string;
  theme: Theme;
  themePref: ThemePref;
  paneArt: PaneArt;
  mic: boolean;
  cam: boolean;
  mediaError: string | null;
  local: MediaStream | null;
  streams: Record<string, MediaStream>;
  screen: boolean; // you are sharing your screen
  localScreen: MediaStream | null;
  screens: Record<string, MediaStream>; // each call's screen-share stream (live only while they share)
  stuck: Record<string, boolean>; // calls that couldn't connect (their networks need a TURN relay)
  meeting: boolean; // the big meeting view is open
  pinned: string | null; // tile key shown large in the meeting view
  speaking: Record<string, boolean>;
  activity: Activity[];
  activityUnread: number;
  left: boolean;
  voice: Voice;
  notify: boolean; // desktop notifications
  auth: { loaded: boolean; enabled: boolean; account: Account | null };
  locks: Locks;
  following: { id: string; name: string } | null;
  admin: boolean; // I'm an admin of this office
  mine: { hand: number; muted: boolean; spot: boolean }; // what the server says about me
  gated: { signIn: boolean; badInvite: boolean } | null; // members only, and we're not let in
  access: Access | null; // admins: who may come in
  membersOnly: boolean; // only members may come in
  timer: { end: number; by: string; byId?: string } | null; // my room's countdown
  announcement: { name: string; text: string; id: number } | null;
  kicked: { by: string; minutes: number } | null;
  blocked: Blocked[];
  editor: { open: boolean; kind: string | null; selected: MapSelection | null; count: number };
  tileEmotes: Record<string, { e: string; id: number }>; // reactions floating over video tiles
}

/** Someone I blocked: matched by GitHub login when they have one, else by name. */
export interface Blocked {
  name: string;
  login?: string;
}
export interface MapSelection {
  id: string;
  kind: string;
  label: string;
  text: string;
}

/** A signed-in GitHub account and the profile saved with it. */
export interface Account {
  id: string;
  login: string;
  avatar: string;
  name: string;
  look: string;
}

export const useOffice = create<State>(() => ({
  game: null,
  connected: false,
  mode: "",
  policy: "owner",
  rooms: [],
  muted: false,
  me: null,
  people: [],
  agents: [],
  visitors: [],
  owners: [],
  myOwner: null,
  selectedId: null,
  looks: [],
  sideOpen: true,
  pane: "people",
  tabs: [{ key: "office", label: "Office", log: [], unread: 0 }],
  activeTab: "office",
  toasts: [],
  joinOpen: false,
  helpOpen: false,
  agentsIntro: false,
  welcomeBack: false,
  flashId: null,
  prompt: null,
  composerFocus: 0,
  cardFocus: 0,
  zoom: 2,
  place: "",
  nearby: [],
  minimap: true,
  paletteOpen: false,
  settingsOpen: false,
  settingsPage: "general",
  theme: "light",
  themePref: "light",
  paneArt: "colourful",
  mic: false,
  cam: false,
  mediaError: null,
  local: null,
  streams: {},
  screen: false,
  localScreen: null,
  screens: {},
  stuck: {},
  meeting: false,
  pinned: null,
  speaking: {},
  activity: [],
  activityUnread: 0,
  left: false,
  voice: { onStage: false, spotlight: [], blocked: [], audience: [] },
  notify: false,
  auth: { loaded: false, enabled: false, account: null },
  locks: {},
  following: null,
  admin: false,
  mine: { hand: 0, muted: false, spot: false },
  gated: null,
  access: null,
  membersOnly: false,
  timer: null,
  announcement: null,
  kicked: null,
  blocked: [],
  editor: { open: false, kind: null, selected: null, count: 0 },
  tileEmotes: {},
}));

/** Opens Settings on one page, such as "look". */
export function openSettings(page = "general") {
  set({ settingsOpen: true, settingsPage: page });
}

export function setPaneArt(art: PaneArt) {
  set({ paneArt: art });
  localStorage.setItem("cw.paneArt", art);
}
/** The saved pane art, read once at start. */
export function loadPaneArt() {
  const saved = localStorage.getItem("cw.paneArt") as PaneArt | null;
  if (saved && PANE_ARTS.includes(saved)) set({ paneArt: saved });
}

let darkQuery: MediaQueryList | null = null;

/** Light, dark, or "system" to follow the computer (and keep following it). */
export function setTheme(pref: ThemePref) {
  darkQuery ??= window.matchMedia("(prefers-color-scheme: dark)");
  const theme: Theme = pref === "system" ? (darkQuery.matches ? "dark" : "light") : pref;
  set({ theme, themePref: pref });
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("cw.theme", pref);
  darkQuery.onchange = pref === "system" ? () => setTheme("system") : null;
}

const set = useOffice.setState;
// for poking at the UI in the console, like the game's window.__cw (set localStorage cw.debug)
if (typeof window !== "undefined" && localStorage.getItem("cw.debug")) Object.assign(window, { __office: useOffice, __toast: (...a: Parameters<typeof toast>) => toast(...a) });
const get = useOffice.getState;

// ---------- panel ----------
export function isNarrow() {
  return typeof window !== "undefined" && window.innerWidth < 900;
}
export function showPane(pane: Pane) {
  set({ sideOpen: true, pane });
  if (pane === "chat") markRead(get().activeTab);
  if (pane === "activity") set({ activityUnread: 0 });
}
export function togglePane(pane: Pane) {
  const s = get();
  if (s.sideOpen && s.pane === pane) set({ sideOpen: false });
  else showPane(pane);
}
export function closeSide() {
  set({ sideOpen: false });
}
/** Show the side panel again on the pane it last had, or hide it. */
export function toggleSide() {
  const s = get();
  if (s.sideOpen) closeSide();
  else showPane(s.pane);
}
export function openChat(tab?: string) {
  if (tab) switchTab(tab);
  showPane("chat");
  set((s) => ({ composerFocus: s.composerFocus + 1 }));
}

// ---------- chat ----------
const chatVisible = (key: string) => {
  const s = get();
  return s.sideOpen && s.pane === "chat" && s.activeTab === key && (typeof document === "undefined" || !document.hidden);
};

function updateTab(key: string, f: (t: ChatTab) => ChatTab) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.key === key ? f(t) : t)) }));
}

export function markRead(key: string) {
  updateTab(key, (t) => (t.unread ? { ...t, unread: 0 } : t));
}

export function switchTab(key: string) {
  set({ activeTab: key });
  markRead(key);
}

export function totalUnread() {
  return get().tabs.reduce((n, t) => n + t.unread, 0);
}

function roomName(id: string) {
  return get().rooms.find((r) => r.id === id)?.name ?? id;
}

export function ensureDM(peer: string, label: string) {
  const key = "dm:" + peer;
  if (!get().tabs.some((t) => t.key === key)) {
    set((s) => ({ tabs: [...s.tabs, { key, label, log: [], unread: 0, peer }] }));
  }
  return key;
}

export function closeTab(key: string) {
  if (!key.startsWith("dm:")) return;
  set((s) => ({ tabs: s.tabs.filter((t) => t.key !== key), activeTab: s.activeTab === key ? "office" : s.activeTab }));
}

export function openDM(peer: string) {
  const p = get().people.find((x) => x.id === peer);
  openChat(ensureDM(peer, p?.name ?? "guest"));
}

export function sendChat(text: string): string | null {
  const s = get();
  if (!s.me) return "Join the office to chat";
  if (!s.connected) return "Reconnecting… try again in a moment";
  const tab = s.tabs.find((t) => t.key === s.activeTab);
  if (!tab) return "Pick a chat";
  let ok: boolean | undefined;
  if (tab.key === "office") ok = s.game?.sendChat("office", null, text);
  else if (tab.key === "room") ok = s.game?.sendChat("room", null, text); // the server uses the room you stand in
  else ok = s.game?.sendChat("dm", tab.peer ?? null, text);
  return ok ? null : "Not sent";
}

function pushTo(key: string, msg: ChatMessage, max = OFFICE_MAX) {
  const visible = chatVisible(key);
  updateTab(key, (t) => ({
    ...t,
    log: [...t.log, msg].slice(-max),
    unread: visible || msg.from === get().me?.id ? t.unread : t.unread + 1,
  }));
  return visible;
}

/** Office/room chat channel for a tab, or null where reactions aren't kept (DMs). */
export function reactChannel(tabKey: string): string | null {
  return tabKey === "office" ? "office" : tabKey === "room" ? "room" : null;
}

export function react(tabKey: string, id: string, emoji: string) {
  const ch = reactChannel(tabKey);
  if (ch) get().game?.react(ch, id, emoji);
}

export function systemLine(text: string) {
  const key = get().activeTab;
  updateTab(key, (t) => ({
    ...t,
    log: [...t.log, { id: "sys" + Date.now(), channel: "sys", from: "", name: "", text, ts: Date.now() }],
  }));
}

// ---------- toasts ----------
let toastId = 0;
export function toast(t: Omit<Toast, "id">, ms = 5000, log = true) {
  const id = ++toastId;
  if (log) {
    const seen = get().sideOpen && get().pane === "activity";
    set((s) => ({ activity: [{ id, title: t.title, body: t.body, avatar: t.avatar, ts: Date.now() }, ...s.activity].slice(0, 50), activityUnread: seen ? 0 : s.activityUnread + 1 }));
  }
  if (get().me?.status === "focus") return;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
  toastTimers.set(id, { left: ms, at: Date.now(), handle: toastsPaused ? undefined : setTimeout(() => dismissToast(id), ms) });
}
export function dismissToast(id: number) {
  const timer = toastTimers.get(id);
  if (timer) clearTimeout(timer.handle);
  toastTimers.delete(id);
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

// Toasts wait while you're reading them (pointer over them, or focus in them)
// and pick up their time again when you leave.
const toastTimers = new Map<number, { left: number; at: number; handle?: ReturnType<typeof setTimeout> }>();
let toastsPaused = false;
export function pauseToasts(paused: boolean) {
  if (paused === toastsPaused) return;
  toastsPaused = paused;
  const now = Date.now();
  for (const [id, t] of toastTimers) {
    if (paused) {
      clearTimeout(t.handle);
      t.left = Math.max(1000, t.left - (now - t.at));
      t.handle = undefined;
    } else {
      t.at = now;
      t.handle = setTimeout(() => dismissToast(id), t.left);
    }
  }
}

let lastLockedOut = { room: "", t: 0 };

// ---------- blocking ----------
const lc = (s?: string) => (s ?? "").toLowerCase();
function blockedPerson(p: { name: string; login?: string }, list = get().blocked) {
  return list.some((b) => (b.login && p.login ? lc(b.login) === lc(p.login) : lc(b.name) === lc(p.name)));
}
/** Drops messages from people I blocked (saved history has names, not logins). */
function unblocked(msgs: ChatMessage[]) {
  const s = get();
  if (!s.blocked.length) return msgs;
  return msgs.filter((m) => {
    const p = s.people.find((x) => x.id === m.from);
    return !blockedPerson(p ?? { name: m.name });
  });
}
export function isBlocked(p: { name: string; login?: string }) {
  return blockedPerson(p);
}
function saveBlocked(blocked: Blocked[]) {
  localStorage.setItem("cw.blocked", JSON.stringify(blocked));
  set((s) => ({ blocked, tabs: s.tabs.map((t) => ({ ...t, log: t.log.filter((m) => { const p = s.people.find((x) => x.id === m.from); return !blockedPerson(p ?? { name: m.name }, blocked); }) })) }));
  get().game?.setBlocked(blocked);
}
export function blockPerson(p: { name: string; login?: string }) {
  if (blockedPerson(p)) return;
  saveBlocked([...get().blocked, { name: p.name, login: p.login || undefined }]);
  toast({ kind: "success", title: `You blocked ${p.name}`, body: "You won't see their messages or hear them. Undo in Settings." }, 5000, false);
}
export function unblockPerson(i: number) {
  saveBlocked(get().blocked.filter((_, j) => j !== i));
}
/** Reads the saved block list and hands it to the engine. */
export function loadBlocked() {
  let list: Blocked[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem("cw.blocked") || "[]");
    if (Array.isArray(raw)) list = raw.filter((b) => b && typeof b.name === "string").map((b) => ({ name: String(b.name), login: typeof b.login === "string" ? b.login : undefined }));
  } catch {
    // a broken value: start with nobody blocked
  }
  set({ blocked: list });
  get().game?.setBlocked(list);
}

// ---------- map editor ----------
export function openEditor(open: boolean) {
  const s = get();
  if (open && !s.admin) return;
  s.game?.setEditor(open);
  set({ editor: { ...s.editor, open, kind: null, selected: null } });
}
export function pickKind(kind: string | null) {
  get().game?.editorKind(kind);
  set((s) => ({ editor: { ...s.editor, kind, selected: kind ? null : s.editor.selected } }));
}

/** Knock on a locked room; the people inside get a "Let in" button. */
export function knockOn(room: string) {
  lastLockedOut = { room, t: Date.now() }; // you know it's locked: no "is locked" pop-up too
  if (get().game?.knock(room)) toast({ title: "You knocked 🚪", body: "Waiting for someone inside to let you in." }, 3500, false);
}

// ---------- engine callbacks ----------

/** Whether two plain values hold the same data: the engine builds new objects on every update. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * `next`, reusing `prev` and its items wherever they hold the same data, so
 * an update that changed nothing (or one agent of twenty) re-renders nothing
 * (or that one agent) instead of everything that shows the list.
 */
function keep<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const old = new Map(prev.map((x) => [x.id, x]));
  let changed = prev.length !== next.length;
  const out = next.map((x, i) => {
    const was = old.get(x.id);
    const kept = was && sameValue(was, x) ? was : x;
    if (kept !== prev[i]) changed = true;
    return kept;
  });
  return changed ? out : prev;
}

export const uiBridge = {
  setConnected: (connected: boolean) => set({ connected }),
  setMode: (mode: string, policy: string) => set({ mode, policy }),
  setRooms: (rooms: Room[]) => set({ rooms: keep(get().rooms, rooms) }),
  setMuted: (muted: boolean) => set({ muted }),
  setMe: (me: Me | null) => {
    const prev = get().me;
    if (sameValue(prev, me)) return;
    set({ me });
    // keep the room tab label current
    if (me?.room && me.room !== prev?.room) updateTab("room", (t) => ({ ...t, label: roomName(me.room) }));
  },
  setPeople: (people: Person[]) => {
    const before = get().people;
    people = keep(before, people);
    if (people === before) return;
    set({ people });
    // someone you can hear started sharing their screen
    for (const p of people) {
      if (p.screen && !before.find((b) => b.id === p.id)?.screen && get().nearby.includes(p.id) && !get().meeting) {
        toast({ title: `${p.name} is sharing their screen`, avatar: p.avatar, action: { label: "View", run: () => openMeeting(screenKey(p.id)) } }, 6000);
      }
    }
    // keep DM tab labels in sync with renames
    for (const p of people) updateTab("dm:" + p.id, (t) => (t.label === p.name ? t : { ...t, label: p.name }));
  },
  setAgents: (agents: Agent[]) => {
    const next = keep(get().agents, agents);
    if (next !== get().agents) set({ agents: next });
  },
  setVisitors: (visitors: Visitor[]) => {
    const next = keep(get().visitors, visitors);
    if (next !== get().visitors) set({ visitors: next });
  },
  setOwners: (owners: Owner[]) => {
    const next = keep(get().owners, owners);
    if (next !== get().owners) set({ owners: next });
  },
  setMyOwner: (myOwner: { id: string; name: string } | null) => {
    if (!sameValue(get().myOwner, myOwner)) set({ myOwner });
  },
  setSelected: (selectedId: string | null) => set({ selectedId, prompt: null }),
  needJoin: () => {
    joinWanted = true;
    decideJoin();
  },
  chatHistory: (msgs: ChatMessage[]) => updateTab("office", (t) => ({ ...t, log: unblocked(msgs).slice(-OFFICE_MAX), unread: 0 })),
  chat: (m: ChatMessage) => {
    const s = get();
    const mine = m.from === s.me?.id;
    const forMe = !mine && !!s.me && mentions(m.text, s.me.name);
    let key = "office";
    let where = "Office";
    if (m.channel.startsWith("room:")) {
      key = "room";
      where = roomName(m.channel.slice(5));
    } else if (m.channel === "dm") {
      const peer = mine ? m.to ?? "" : m.from;
      const name = mine ? s.people.find((p) => p.id === peer)?.name ?? "guest" : m.name;
      key = ensureDM(peer, name);
      where = "Direct message";
    }
    const visible = pushTo(key, m);
    // an @mention always gets a pop-up, even with the office chat open on another tab
    if (!mine && !visible && (forMe || key !== "office" || !s.sideOpen || s.pane !== "chat")) {
      toast({
        title: forMe ? `${m.name} mentioned you` : m.name,
        body: m.text,
        avatar: s.people.find((p) => p.id === m.from)?.avatar,
        action: { label: key.startsWith("dm:") ? "Reply" : "Open " + where, run: () => openChat(key) },
      });
    }
    if (!mine && s.me?.status !== "focus" && (forMe || key.startsWith("dm:"))) {
      desktopNotify(forMe ? `${m.name} mentioned you in ${where}` : `${m.name} (direct message)`, m.text, () => openChat(key));
    }
  },
  reaction: (channel: string, id: string, reactions: Reactions | null) => {
    const key = channel === "office" ? "office" : channel === "room:" + get().me?.room ? "room" : null;
    if (key) updateTab(key, (t) => ({ ...t, log: t.log.map((m) => (m.id === id ? { ...m, reactions } : m)) }));
  },
  chatError: (err: string) => systemLine("⚠ " + err),
  room: (room: string, msgs: ChatMessage[]) => {
    const s = get();
    if (!room) {
      set((st) => ({ tabs: st.tabs.filter((t) => t.key !== "room"), activeTab: st.activeTab === "room" ? "office" : st.activeTab }));
      return;
    }
    const tab: ChatTab = { key: "room", label: roomName(room), log: unblocked(msgs), unread: 0 };
    const has = s.tabs.some((t) => t.key === "room");
    set((st) => ({
      tabs: has ? st.tabs.map((t) => (t.key === "room" ? tab : t)) : [st.tabs[0], tab, ...st.tabs.slice(1)],
      activeTab: st.activeTab === "office" || st.activeTab === "room" ? "room" : st.activeTab,
    }));
    toast({ title: "You entered " + roomName(room), body: "Only people in this room see its chat and hear you.", action: { label: "Open room chat", run: () => openChat("room") } }, 3500, false);
  },
  wave: (msg: { from: string; name: string }) => {
    const p = get().people.find((x) => x.id === msg.from);
    toast({ title: `${msg.name} waved at you 👋`, avatar: p?.avatar, action: { label: "Wave back", run: () => get().game?.wave(msg.from) } });
    if (get().me?.status !== "focus") desktopNotify(`${msg.name} waved at you 👋`, "Open the office to wave back.");
  },
  setLocks: (locks: Locks) => set({ locks }),
  // ---- admins and moderation
  setAdmin: (admin: boolean) => set((s) => ({ admin, editor: admin ? s.editor : { ...s.editor, open: false } })),
  setMine: (m: { hand: number; muted: boolean; spot: boolean }) => set({ mine: { hand: m.hand, muted: m.muted, spot: m.spot } }),
  gated: (signIn: boolean, badInvite: boolean) => {
    rtcHooks.micOff?.();
    set({ gated: { signIn, badInvite } });
  },
  setAccess: (access: Access) => set({ access, membersOnly: access.membersOnly }),
  setMembersOnly: (membersOnly: boolean) => set({ membersOnly }),
  spotlit: (on: boolean, by: string) =>
    toast({ title: on ? `${by || "An admin"} spotlighted you` : `${by || "An admin"} ended your spotlight`, body: on ? "Everyone in the office hears you now. Turn your mic on to speak." : undefined }, 7000),
  kicked: (by: string, minutes: number) => {
    rtcHooks.micOff?.();
    set({ kicked: { by, minutes } });
  },
  muted: (on: boolean, by: string) => {
    if (on) rtcHooks.micOff?.();
    toast({ kind: on ? "error" : "success", title: on ? `${by || "An admin"} muted you` : `${by || "An admin"} unmuted you`, body: on ? "You can listen, but not talk or chat for now." : undefined }, 6000);
  },
  chatDeleted: (channel: string, id: string) => {
    const key = channel === "office" ? "office" : "room";
    updateTab(key, (t) => ({ ...t, log: t.log.filter((m) => m.id !== id) }));
  },
  announce: (name: string, text: string) => {
    const id = Date.now();
    set({ announcement: { name, text, id } });
    setTimeout(() => get().announcement?.id === id && set({ announcement: null }), 20000);
    if (get().me?.status !== "focus") desktopNotify(`📣 ${name}`, text);
  },
  modNote: (text: string) => toast({ title: text }, 4000),
  // ---- meetings
  setTimer: (timer: { end: number; by: string; byId?: string } | null) => set({ timer }),
  emote: (id: string, e: string) => {
    const tag = Date.now() + Math.random();
    set((s) => ({ tileEmotes: { ...s.tileEmotes, [id]: { e, id: tag } } }));
    setTimeout(() => set((s) => (s.tileEmotes[id]?.id === tag ? { tileEmotes: Object.fromEntries(Object.entries(s.tileEmotes).filter(([k]) => k !== id)) } : s)), 2600);
  },
  // ---- map editor
  setMapCount: (count: number) => set((s) => ({ editor: { ...s.editor, count } })),
  editorSelected: (selected: MapSelection | null) => set((s) => ({ editor: { ...s.editor, selected } })),
  editorKind: (kind: string | null) => set((s) => ({ editor: { ...s.editor, kind } })),
  editorExit: () => openEditor(false),
  knock: (from: string, name: string) => {
    const p = get().people.find((x) => x.id === from);
    toast({ title: `${name} is knocking 🚪`, body: "They'd like to join this room.", avatar: p?.avatar, action: { label: "Let in", run: () => get().game?.admit(from) } }, 10000);
    if (get().me?.status !== "focus") desktopNotify(`${name} is knocking`, "Open the office to let them in.");
  },
  admitted: (_room: string, by: string, roomName: string) => {
    toast({ kind: "success", title: `${by} let you into ${roomName}`, body: "Walk in when you're ready." }, 5000);
  },
  lockedBy: (name: string, on: boolean) => {
    toast({ title: on ? `${name} locked this room 🔒` : `${name} unlocked this room`, body: on ? "Others have to knock to come in." : undefined }, 3500, false);
  },
  lockedOut: (room: string, roomName: string) => {
    const now = Date.now();
    if (lastLockedOut.room === room && now - lastLockedOut.t < 5000) return;
    lastLockedOut = { room, t: now };
    toast({ title: `${roomName} is locked 🔒`, body: "Knock and someone inside can let you in.", action: { label: "Knock", run: () => knockOn(room) } }, 6000, false);
  },
  summoned: (from: string, name: string) => {
    const p = get().people.find((x) => x.id === from);
    toast({ title: `${name} is asking you to come over`, avatar: p?.avatar, action: { label: "Walk over", run: () => get().game?.locate(from, true) } }, 10000);
    if (get().me?.status !== "focus") desktopNotify(`${name} is asking you to come over`, "Open the office to walk over.");
  },
  setFollowing: (id: string | null, name: string) => set({ following: id ? { id, name } : null }),
  flashPerson: (id: string) => {
    showPane("people");
    set({ flashId: id });
    setTimeout(() => get().flashId === id && set({ flashId: null }), 1600);
  },
  promptStatus: (text: string, err: boolean) => set({ prompt: { text, err } }),
  setZoom: (zoom: number) => set({ zoom }),
  setPlace: (place: string) => set({ place }),
  setNearby: (nearby: string[]) => {
    set({ nearby });
    rtcHooks.nearby?.(nearby);
  },
  setGains: (gains: Record<string, number>) => rtcHooks.gains?.(gains), // per-call volume: not UI state
  setVoice: (voice: Voice) => set({ voice }),
  rtc: (from: string, data: unknown) => rtcHooks.signal?.(from, data),
};

// the media layer (lib/rtc.ts) plugs in here
export const rtcHooks: {
  nearby?: (ids: string[]) => void;
  signal?: (from: string, data: unknown) => void;
  gains?: (gains: Record<string, number>) => void;
  micOff?: () => void;
} = {};

// ---------- meeting view ----------
/** Tile keys: a person's id for their camera, id + ":screen" for their screen share, "me" for you. */
export const screenKey = (id: string) => id + ":screen";

export function openMeeting(pin: string | null = null) {
  set({ meeting: true, pinned: pin });
}
export function closeMeeting() {
  set({ meeting: false, pinned: null });
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
export function togglePin(key: string) {
  set((s) => ({ pinned: s.pinned === key ? null : key }));
}

// ---------- accounts ----------
let joinWanted = false;
let backendBase = "";

// Signed in with a saved look: walk straight in as that character. Otherwise
// show the welcome dialog. Waits for both the office and /api/me.
function decideJoin() {
  const s = get();
  if (!joinWanted || !s.auth.loaded || !s.game) return;
  joinWanted = false;
  const a = s.auth.account;
  // signed in with a saved profile, or a guest who picked a name in this
  // browser before: walk straight in. Only a first visit asks (the welcome pop-up).
  const guest = s.game.savedProfile();
  const known = a && a.name && a.look ? { name: a.name, look: a.look } : !a && localStorage.getItem("cw.name") ? guest : null;
  if (known) {
    s.game.join(known.name, known.look);
    // been here before on this browser: say hello; otherwise the first-visit steps
    if (localStorage.getItem("cw.agentsIntro")) set({ welcomeBack: true });
    else afterFirstEnter(false);
  } else set({ joinOpen: true });
}

/**
 * The first time this browser enters: show how to bring your AI agents in,
 * then (if asked) the help. Each is shown once per browser.
 */
export function afterFirstEnter(help: boolean) {
  if (!localStorage.getItem("cw.agentsIntro")) {
    localStorage.setItem("cw.agentsIntro", "1");
    set({ agentsIntro: true });
  } else if (help) showHelpOnce();
}

/** Opens the help the first time only. */
export function showHelpOnce() {
  if (localStorage.getItem("cw.helped")) return;
  localStorage.setItem("cw.helped", "1");
  set({ helpOpen: true });
}

export async function loadAccount(backend = "") {
  backendBase = backend;
  let auth: State["auth"] = { loaded: true, enabled: false, account: null };
  try {
    const r = await fetch(backend + "/api/me", { credentials: "same-origin" });
    if (r.ok) {
      const j = await r.json();
      auth = { loaded: true, enabled: !!j.enabled, account: j.account ?? null };
    }
  } catch {
    // an older server without accounts: everyone is a guest
  }
  set({ auth });
  decideJoin();
}

/** Where "Sign in with GitHub" goes. */
export const signInURL = () => backendBase + "/auth/github";

export async function signOut() {
  await fetch(backendBase + "/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
  location.reload();
}

/** Reads the saved desktop-notification choice into the store. */
export function loadNotify() {
  set({ notify: notifyOn() });
}
