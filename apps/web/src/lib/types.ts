export type Status = "active" | "busy" | "focus" | "away";

export interface Me {
  id: string | null;
  name: string;
  lookName: string;
  avatar: string;
  status: Status;
  room: string;
}

export interface Person {
  id: string;
  name: string;
  avatar: string;
  status: Status;
  room: string;
  mic?: boolean;
  cam?: boolean;
  screen?: boolean; // sharing their screen
  login?: string; // GitHub login, when signed in
  hand?: number; // when they raised their hand (ms), 0 if down
  muted?: boolean; // by an admin
  admin?: boolean;
  spot?: boolean; // spotlighted: the whole office hears them
  place?: string;
}

export interface Place {
  id: string; // "desk" | "room:<id>" | "area:<id>"
  name: string;
  kind: "desk" | "room" | "area";
}

export interface Agent {
  id: string;
  name: string;
  task: string;
  title: string;
  kind: string;
  harness: string;
  owner: string;
  ownerId: string;
  ownerColor: string;
  mode: string;
  word: string;
  role: string;
  color: string;
  avatar: string;
  pfp: string;
  canMessage: boolean;
}

export interface Visitor {
  id: string;
  login: string;
  avatar?: string;
  action: string;
  at: number;
  title?: string;
  url?: string;
  bot?: boolean;
}

export interface Owner {
  id: string;
  name: string;
  color: string;
}

export interface Room {
  id: string;
  name: string;
  lockable?: boolean; // people inside can lock it
}

/** Locked rooms: room id -> ids of the people allowed in. */
export type Locks = Record<string, string[]>;

export interface ChatMessage {
  id: string;
  channel: string; // "office" | "room:<id>" | "dm"
  from: string;
  to?: string;
  name: string;
  look?: string;
  text: string;
  ts: number;
  reactions?: Reactions | null;
}

// emoji -> names of who reacted, in order
export type Reactions = Record<string, string[]>;

export interface Look {
  key: string;
  label: string;
  preview: string;
}

export interface UI {
  setConnected(ok: boolean): void;
  setMode(mode: string, policy: string): void;
  setRooms(rooms: Room[]): void;
  setMuted(muted: boolean): void;
  setMe(me: Me | null): void;
  setPeople(people: Person[]): void;
  setAgents(agents: Agent[]): void;
  setVisitors(visitors: Visitor[]): void;
  setOwners(owners: Owner[]): void;
  setMyOwner(owner: { id: string; name: string } | null): void;
  setSelected(id: string | null): void;
  needJoin(): void;
  chatHistory(msgs: ChatMessage[]): void;
  chat(msg: ChatMessage): void;
  chatError(err: string): void;
  room(room: string, msgs: ChatMessage[]): void;
  wave(msg: { from: string; name: string }): void;
  flashPerson(id: string): void;
  promptStatus(text: string, err: boolean): void;
  setZoom(z: number): void;
  setPlace(name: string): void;
  setNearby(ids: string[]): void;
  setGains(gains: Record<string, number>): void;
  setVoice(v: Voice): void;
  rtc(from: string, data: unknown): void;
  reaction(channel: string, id: string, reactions: Reactions | null): void;
  setLocks(locks: Locks): void;
  knock(from: string, name: string, room: string): void;
  admitted(room: string, by: string, roomName: string): void;
  lockedBy(name: string, on: boolean): void;
  lockedOut(room: string, roomName: string): void;
  summoned(from: string, name: string): void;
  setFollowing(id: string | null, name: string): void;
  setAdmin(admin: boolean): void;
  setMine(m: { hand: number; muted: boolean; admin: boolean; spot: boolean }): void;
  gated(signIn: boolean, badInvite: boolean): void;
  setAccess(a: Access): void;
  setMembersOnly(on: boolean): void;
  spotlit(on: boolean, by: string): void;
  kicked(by: string, minutes: number): void;
  muted(on: boolean, by: string): void;
  chatDeleted(channel: string, id: string): void;
  announce(name: string, text: string): void;
  modNote(text: string): void;
  setTimer(timer: { end: number; by: string; byId?: string } | null, by: string): void;
  emote(id: string, e: string): void;
  setMapCount(n: number): void;
  editorSelected(o: { id: string; kind: string; label: string; text: string } | null): void;
  editorKind(kind: string | null): void;
  editorExit(): void;
}

/** One kind of thing the map editor can place. */
export interface ObjectKind {
  kind: string;
  label: string;
  preview: string; // data URL
}

// what the engine says about voice right now
export interface Voice {
  onStage: boolean; // you're on a stage: everyone in the room hears you
  spotlight: string[]; // people on the stage of your room
  blocked: string[]; // people close by you can't hear because one of you is in Focus
  audience?: string[]; // you're spotlighted: they hear you, you don't hear them
}

/** Who may come in (admins only see this). */
export interface Access {
  membersOnly: boolean;
  invite: string;
  members: string[]; // GitHub logins
  signIn: boolean; // GitHub sign-in is set up
}

export interface Game {
  join(name: string, look: string): void;
  setStatus(s: Status): void;
  sendChat(channel: string, to: string | null, text: string): boolean;
  wave(id: string): boolean;
  locate(id: string, walk: boolean): void;
  walkToRoom(id: string): void;
  select(id: string | null): void;
  sendPrompt(text: string): boolean;
  emote(name: string): void;
  setMuted(m: boolean): void;
  isMuted(): boolean;
  looks(): Look[];
  previewLook(code: string): string; // data URL of the full character
  savedProfile(): { name: string; look: string };
  destroy(): void;
  zoomIn(): void;
  zoomOut(): void;
  recenter(): void;
  attachMinimap(c: HTMLCanvasElement | null): void;
  places(): Place[];
  goToPlace(id: string): void;
  sendSignal(to: string, data: unknown): void;
  setMedia(mic: boolean, cam: boolean, screen?: boolean): void;
  setLevel(id: string | null, level: number): void;
  iceServers(): RTCIceServer[] | null;
  canHear(id: string): boolean;
  react(channel: string, id: string, emoji: string): boolean;
  summon(id: string): boolean;
  follow(id: string | null): void;
  following(): string | null;
  lockRoom(on: boolean): boolean;
  knock(room: string): boolean;
  admit(id: string): boolean;
  locks(): Locks;
  setStick(x: number, y: number): void; // joystick, each axis -1..1
  mod(action: "kick" | "mute" | "unmute" | "lowerHand" | "delete" | "announce" | "unlock" | "spotlight" | "unspotlight", fields?: Record<string, string>): boolean;
  access(action: "membersOnly" | "newInvite" | "addMember" | "removeMember", fields?: Record<string, string | boolean>): boolean;
  endSpotlight(): boolean;
  isAdmin(): boolean;
  raiseHand(on: boolean): boolean;
  startTimer(seconds: number): boolean; // 0 stops it
  setBlocked(list: { name: string; login?: string }[]): void;
  setEditor(on: boolean): void;
  editorKind(kind: string | null): void;
  editorDelete(): void;
  editorDeselect(): void;
  editorText(text: string): void;
  editorClear(): void;
  objectKinds(): ObjectKind[];
  leave(): void;
}
