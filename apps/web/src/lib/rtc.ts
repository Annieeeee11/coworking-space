"use client";

// Proximity voice and video. Everyone you can hear (same room, or close by in
// the open office: the engine decides) gets a direct WebRTC connection. The Go
// server only relays the handshake; audio and video go peer to peer.
//
// Each connection has three transceivers from the start, in this order: mic
// audio, camera video and screen-share video. Turning any of them on or off is
// a replaceTrack, with no renegotiation. The peer with the lower id makes the
// offer; the answerer matches transceivers by position.

import { rtcHooks, toast, useOffice } from "./store";

type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; bye?: boolean };

// transceiver positions
const MIC = 0, CAM = 1, SCREEN = 2;

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  stream: MediaStream; // their mic and camera
  screen: MediaStream; // their screen share
  audio: HTMLAudioElement;
  pending: RTCIceCandidateInit[];
}

const DEFAULT_ICE: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const set = useOffice.setState;
const get = useOffice.getState;

const peers = new Map<string, Peer>();
let gains: Record<string, number> = {}; // 0..1 per person, from the engine (distance, stage)
// someone an admin muted is silent here whatever their browser sends
const volumeOf = (id: string) => (get().people.some((p) => p.id === id && p.muted) ? 0 : Math.max(0, Math.min(1, gains[id] ?? 1)));
let micTrack: MediaStreamTrack | null = null;
let camTrack: MediaStreamTrack | null = null;
let screenTrack: MediaStreamTrack | null = null;
const trackFor = (slot: number) => [micTrack, camTrack, screenTrack][slot] ?? null;
let local: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
const meters = new Map<string, { an: AnalyserNode; buf: Uint8Array<ArrayBuffer>; src: MediaStreamAudioSourceNode }>();
let meterTimer: ReturnType<typeof setInterval> | null = null;

export const devices = {
  mic: typeof localStorage !== "undefined" ? localStorage.getItem("cw.micDevice") || "" : "",
  cam: typeof localStorage !== "undefined" ? localStorage.getItem("cw.camDevice") || "" : "",
};

const selfId = () => get().me?.id ?? "";
const send = (to: string, data: Signal) => get().game?.sendSignal(to, data);

function publishLocal() {
  const tracks = [micTrack, camTrack].filter(Boolean) as MediaStreamTrack[];
  local = tracks.length ? new MediaStream(tracks) : null;
  set({ local });
}

function publishStreams() {
  const streams: Record<string, MediaStream> = {};
  const screens: Record<string, MediaStream> = {};
  for (const p of peers.values()) {
    streams[p.id] = p.stream;
    screens[p.id] = p.screen;
  }
  set({ streams, screens });
}

const announce = () => get().game?.setMedia(!!micTrack, !!camTrack, !!screenTrack);

function newPeer(id: string): Peer {
  const ice = get().game?.iceServers() || DEFAULT_ICE;
  const pc = new RTCPeerConnection({ iceServers: ice });
  const stream = new MediaStream();
  const audio = new Audio();
  audio.autoplay = true;
  audio.srcObject = stream;
  audio.volume = volumeOf(id);
  const peer: Peer = { id, pc, stream, screen: new MediaStream(), audio, pending: [] };
  peers.set(id, peer);

  pc.onicecandidate = (e) => e.candidate && send(id, { candidate: e.candidate.toJSON() });
  pc.ontrack = (e) => {
    const into = pc.getTransceivers().indexOf(e.transceiver) === SCREEN ? peer.screen : stream;
    if (!into.getTracks().includes(e.track)) into.addTrack(e.track);
    if (e.track.kind === "audio") meter(id, stream);
    audio.play().catch(() => {});
    publishStreams();
  };
  // a call that never connects otherwise looks like a black tile that works
  const check = setTimeout(() => {
    if (peers.get(id) === peer && pc.remoteDescription && pc.connectionState !== "connected") setStuck(id, true);
  }, STUCK_AFTER);
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") setStuck(id, false);
    if (pc.connectionState === "closed") clearTimeout(check);
    if (pc.connectionState === "failed") {
      setStuck(id, true);
      close(id);
      if (get().nearby.includes(id)) setTimeout(() => connect(id), 1500); // try again
    }
  };
  publishStreams();
  return peer;
}

async function connect(id: string) {
  if (peers.has(id) || !selfId()) return;
  const p = newPeer(id);
  if (selfId() < id) {
    // offerer: fixed transceivers, then the offer
    p.pc.addTransceiver(micTrack ?? "audio", { direction: "sendrecv" });
    p.pc.addTransceiver(camTrack ?? "video", { direction: "sendrecv" });
    p.pc.addTransceiver(screenTrack ?? "video", { direction: "sendrecv" });
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    send(id, { sdp: p.pc.localDescription!.toJSON() });
  }
}

function close(id: string, tell = false) {
  const p = peers.get(id);
  if (!p) return;
  if (tell) send(id, { bye: true });
  p.pc.close();
  p.audio.srcObject = null;
  peers.delete(id);
  unmeter(id);
  get().game?.setLevel(id, 0);
  publishStreams();
}

async function onSignal(from: string, raw: unknown) {
  const data = raw as Signal;
  if (!data || typeof data !== "object") return;
  if (data.bye) {
    close(from);
    // they hung up before seeing us nearby (positions arrive a little late):
    // if we still want this call, offer once more in a moment
    if (selfId() < from && get().nearby.includes(from) && !retried.has(from)) {
      retried.add(from);
      setTimeout(() => get().nearby.includes(from) && connect(from).catch(() => close(from)), 1500);
    }
    return;
  }
  let p = peers.get(from);
  if (data.sdp) {
    if (data.sdp.type === "offer") {
      // Answer only someone you could hear: near you, in your room, or
      // spotlit. Our mic, camera and screen go into the answer, so an offer
      // from anyone else is turned down. Their position may lag a moment
      // behind the offer, so give it a short grace first.
      const near = () => get().nearby.includes(from);
      if (!near()) await until(near, 1500);
      // Focus or a block may have started since they called: turn it down too
      if (!near() || (get().game && !get().game!.canHear(from))) {
        if (peers.get(from)) close(from);
        return send(from, { bye: true });
      }
      p = peers.get(from);
      if (p && p.pc.signalingState !== "stable") close(from); // a crossed offer: start over
      p = peers.get(from) ?? newPeer(from);
      // candidates that came in while we waited to see them nearby
      const early = waiting.get(from);
      waiting.delete(from);
      if (early) p.pending.push(...early);
      await p.pc.setRemoteDescription(data.sdp);
      // answer with our tracks on the offerer's transceivers
      const ts = p.pc.getTransceivers();
      for (let i = 0; i < ts.length; i++) {
        ts[i].direction = "sendrecv";
        await ts[i].sender.replaceTrack(trackFor(i));
      }
      const answer = await p.pc.createAnswer();
      await p.pc.setLocalDescription(answer);
      send(from, { sdp: p.pc.localDescription!.toJSON() });
    } else if (p && p.pc.signalingState === "have-local-offer") {
      await p.pc.setRemoteDescription(data.sdp);
    }
    if (p) for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
  } else if (data.candidate) {
    if (!p) {
      // the offer may still be waiting for their position: keep a few until then
      const list = waiting.get(from) ?? [];
      if (list.length < 50) list.push(data.candidate);
      waiting.set(from, list);
      setTimeout(() => waiting.get(from) === list && waiting.delete(from), 5000);
      return;
    }
    if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate).catch(() => {});
    else p.pending.push(data.candidate);
  }
}

function onGains(next: Record<string, number>) {
  gains = next;
  for (const p of peers.values()) p.audio.volume = volumeOf(p.id);
}

// connection candidates from callers whose offer is still waiting
const waiting = new Map<string, RTCIceCandidateInit[]>();

// who we offered to again after a hang-up, so a refusal doesn't loop
const retried = new Set<string>();

const STUCK_AFTER = 12_000; // ms: long enough for a slow network, short enough to explain a silent call
let toldStuck = false;
function setStuck(id: string, on: boolean) {
  const stuck = get().stuck;
  if (!!stuck[id] === on) return;
  const next = { ...stuck };
  if (on) next[id] = true;
  else delete next[id];
  set({ stuck: next });
  if (on && !toldStuck) {
    toldStuck = true; // once per visit: the tile keeps saying it
    const name = get().people.find((p) => p.id === id)?.name ?? "someone";
    toast({ title: `Couldn't connect the call with ${name}: your networks block direct calls. The office needs a TURN relay (see the README).` }, 10000, false);
  }
}

/** Waits until ok() holds or ms pass, checking every 100 ms. */
function until(ok: () => boolean, ms: number) {
  return new Promise<void>((done) => {
    const end = Date.now() + ms;
    const tick = () => (ok() || Date.now() >= end ? done() : setTimeout(tick, 100));
    tick();
  });
}

function onNearby(ids: string[]) {
  const want = new Set(ids);
  for (const id of [...retried]) if (!want.has(id)) retried.delete(id);
  for (const id of [...peers.keys()]) if (!want.has(id)) close(id, true);
  for (const id of Object.keys(get().stuck)) if (!want.has(id)) setStuck(id, false);
  for (const id of ids) connect(id).catch(() => close(id));
}

async function replaceAll(slot: number, track: MediaStreamTrack | null) {
  for (const p of peers.values()) {
    const t = p.pc.getTransceivers()[slot];
    if (t && t.currentDirection !== "stopped") await t.sender.replaceTrack(track).catch(() => {});
  }
}

function mediaError(e: unknown, what: string) {
  const name = (e as { name?: string })?.name;
  const msg =
    !window.isSecureContext ? `${what} needs https or localhost. Open the office at its https address.`
    : name === "NotAllowedError" && what === "Screen sharing" ? "Screen sharing was cancelled or blocked."
    : name === "NotAllowedError" ? `Your browser blocked the ${what.toLowerCase()}. Allow it in the address bar, then try again.`
    : name === "NotFoundError" ? `No ${what.toLowerCase()} found.`
    : `Couldn't start the ${what.toLowerCase()}.`;
  set({ mediaError: msg });
  toast({ title: msg }, 6000, false);
}

export async function setMic(on: boolean) {
  if (on && !micTrack) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: devices.mic ? { ideal: devices.mic } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micTrack = s.getAudioTracks()[0];
    } catch (e) {
      return mediaError(e, "Microphone");
    }
    await replaceAll(MIC, micTrack);
    meter("me", new MediaStream([micTrack]));
  } else if (!on && micTrack) {
    micTrack.stop();
    micTrack = null;
    await replaceAll(MIC, null);
    unmeter("me");
    get().game?.setLevel(null, 0);
  }
  set({ mic: !!micTrack, mediaError: null });
  announce();
  publishLocal();
}

export async function setCam(on: boolean) {
  if (on && !camTrack) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: devices.cam ? { ideal: devices.cam } : undefined, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } },
      });
      camTrack = s.getVideoTracks()[0];
    } catch (e) {
      return mediaError(e, "Camera");
    }
    await replaceAll(CAM, camTrack);
  } else if (!on && camTrack) {
    camTrack.stop();
    camTrack = null;
    await replaceAll(CAM, null);
  }
  set({ cam: !!camTrack, mediaError: null });
  announce();
  publishLocal();
}

export async function setScreen(on: boolean) {
  if (on && !screenTrack) {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      set({ mediaError: "This browser can't share its screen." });
      return void toast({ title: "This browser can't share its screen." }, 6000, false);
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({
        // capped at 1080p: a Retina screen at full size leaves a relayed call so little
        // bandwidth that the browser keeps the size and drops frames, which feels like lag
        video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      screenTrack = s.getVideoTracks()[0];
    } catch (e) {
      return mediaError(e, "Screen sharing");
    }
    screenTrack.contentHint = "detail"; // keep text sharp rather than motion smooth
    const mine = screenTrack;
    mine.onended = () => { if (screenTrack === mine) setScreen(false); }; // the browser's own "Stop sharing"
    await replaceAll(SCREEN, screenTrack);
  } else if (!on && screenTrack) {
    screenTrack.onended = null;
    screenTrack.stop();
    screenTrack = null;
    await replaceAll(SCREEN, null);
  }
  set({ screen: !!screenTrack, localScreen: screenTrack ? new MediaStream([screenTrack]) : null, mediaError: null });
  announce();
}

export async function listDevices(kind: "audioinput" | "videoinput") {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === kind);
  } catch {
    return [];
  }
}

export async function pickDevice(kind: "mic" | "cam", id: string) {
  devices[kind] = id;
  localStorage.setItem(kind === "mic" ? "cw.micDevice" : "cw.camDevice", id);
  // restart the track on the new device if it is on
  if (kind === "mic" && micTrack) { await setMic(false); await setMic(true); }
  if (kind === "cam" && camTrack) { await setCam(false); await setCam(true); }
}

// speaking levels: a little analyser per audio stream, read ten times a second
function meter(id: string, stream: MediaStream) {
  unmeter(id);
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    const src = audioCtx.createMediaStreamSource(stream);
    const an = audioCtx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    meters.set(id, { an, buf: new Uint8Array(new ArrayBuffer(an.fftSize)), src });
  } catch {
    return;
  }
  meterTimer ??= setInterval(readMeters, 100);
}
function unmeter(id: string) {
  const m = meters.get(id);
  if (m) { m.src.disconnect(); meters.delete(id); }
}
function readMeters() {
  const speaking: Record<string, boolean> = {};
  const game = get().game;
  for (const [id, m] of meters) {
    m.an.getByteTimeDomainData(m.buf);
    let sum = 0;
    for (const v of m.buf) sum += (v - 128) * (v - 128);
    const lvl = Math.min(1, Math.sqrt(sum / m.buf.length) / 40);
    const muted = id === "me" ? !micTrack : !get().people.find((p) => p.id === id)?.mic;
    const l = muted ? 0 : lvl;
    game?.setLevel(id === "me" ? null : id, l);
    if (l > 0.08) speaking[id] = true;
  }
  const prev = get().speaking;
  if (Object.keys(prev).join() !== Object.keys(speaking).join()) set({ speaking });
}

export function startRTC() {
  rtcHooks.nearby = onNearby;
  rtcHooks.gains = onGains;
  rtcHooks.micOff = () => void setMic(false);
  rtcHooks.signal = (from, data) => { onSignal(from, data).catch(() => close(from)); };
  return stopRTC;
}

export function stopRTC() {
  for (const id of [...peers.keys()]) close(id, true);
  micTrack?.stop();
  camTrack?.stop();
  screenTrack?.stop();
  micTrack = camTrack = screenTrack = null;
  if (meterTimer) clearInterval(meterTimer);
  meterTimer = null;
  meters.clear();
  set({ mic: false, cam: false, screen: false, local: null, localScreen: null, streams: {}, screens: {}, stuck: {}, speaking: {} });
  rtcHooks.nearby = rtcHooks.signal = rtcHooks.gains = rtcHooks.micOff = undefined;
  gains = {};
}
