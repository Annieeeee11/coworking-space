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
}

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
}

// what the engine says about voice right now
export interface Voice {
  onStage: boolean; // you're on a stage: everyone in the room hears you
  spotlight: string[]; // people on the stage of your room
  blocked: string[]; // people close by you can't hear because one of you is in Focus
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
  leave(): void;
}
