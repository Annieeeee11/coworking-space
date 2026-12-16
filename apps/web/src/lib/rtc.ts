"use client";

// Proximity voice and video. Everyone you can hear (same room, or close by in
// the open office: the engine decides) gets a direct WebRTC connection. The Go
// server only relays the handshake; audio and video go peer to peer.
//
// Each connection has one audio and one video transceiver from the start, so
// turning the mic or camera on or off is a replaceTrack, with no renegotiation.
// The peer with the lower id makes the offer.

import { rtcHooks, toast, useOffice } from "./store";

type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; bye?: boolean };

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  stream: MediaStream;
  audio: HTMLAudioElement;
  pending: RTCIceCandidateInit[];
}

const DEFAULT_ICE: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const set = useOffice.setState;
const get = useOffice.getState;

const peers = new Map<string, Peer>();
let gains: Record<string, number> = {}; // 0..1 per person, from the engine (distance, stage)
const volumeOf = (id: string) => Math.max(0, Math.min(1, gains[id] ?? 1));
let micTrack: MediaStreamTrack | null = null;
let camTrack: MediaStreamTrack | null = null;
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
  for (const p of peers.values()) streams[p.id] = p.stream;
  set({ streams });
}

function newPeer(id: string): Peer {
  const ice = get().game?.iceServers() || DEFAULT_ICE;
  const pc = new RTCPeerConnection({ iceServers: ice });
  const stream = new MediaStream();
  const audio = new Audio();
  audio.autoplay = true;
  audio.srcObject = stream;
  audio.volume = volumeOf(id);
  const peer: Peer = { id, pc, stream, audio, pending: [] };
  peers.set(id, peer);

  pc.onicecandidate = (e) => e.candidate && send(id, { candidate: e.candidate.toJSON() });
  pc.ontrack = (e) => {
    if (!stream.getTracks().includes(e.track)) stream.addTrack(e.track);
    if (e.track.kind === "audio") meter(id, stream);
    audio.play().catch(() => {});
    publishStreams();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") {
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
  if (data.bye) return close(from);
  let p = peers.get(from);
  if (data.sdp) {
    if (data.sdp.type === "offer") {
      // Focus may have started since they called: turn it down
      if (get().game && !get().game!.canHear(from)) {
        if (p) close(from);
        return send(from, { bye: true });
      }
      if (p && p.pc.signalingState !== "stable") close(from); // a crossed offer: start over
      p = peers.get(from) ?? newPeer(from);
      await p.pc.setRemoteDescription(data.sdp);
      // answer with our tracks on the offerer's transceivers
      for (const t of p.pc.getTransceivers()) {
        t.direction = "sendrecv";
        const kind = t.receiver.track.kind;
        await t.sender.replaceTrack(kind === "audio" ? micTrack : camTrack);
      }
      const answer = await p.pc.createAnswer();
      await p.pc.setLocalDescription(answer);
      send(from, { sdp: p.pc.localDescription!.toJSON() });
    } else if (p && p.pc.signalingState === "have-local-offer") {
      await p.pc.setRemoteDescription(data.sdp);
    }
    if (p) for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
  } else if (data.candidate) {
    if (!p) return;
    if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate).catch(() => {});
    else p.pending.push(data.candidate);
  }
}

function onGains(next: Record<string, number>) {
  gains = next;
  for (const p of peers.values()) p.audio.volume = volumeOf(p.id);
}

function onNearby(ids: string[]) {
  const want = new Set(ids);
  for (const id of [...peers.keys()]) if (!want.has(id)) close(id, true);
  for (const id of ids) connect(id).catch(() => close(id));
}

async function replaceAll(kind: "audio" | "video", track: MediaStreamTrack | null) {
  for (const p of peers.values()) {
    for (const t of p.pc.getTransceivers()) {
      if (t.receiver.track.kind === kind && t.currentDirection !== "stopped") await t.sender.replaceTrack(track).catch(() => {});
    }
  }
}

function mediaError(e: unknown, what: string) {
  const name = (e as { name?: string })?.name;
  const msg =
    !window.isSecureContext ? `${what} needs https or localhost. Open the office at its https address.`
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
    await replaceAll("audio", micTrack);
    meter("me", new MediaStream([micTrack]));
  } else if (!on && micTrack) {
    micTrack.stop();
    micTrack = null;
    await replaceAll("audio", null);
    unmeter("me");
    get().game?.setLevel(null, 0);
  }
  set({ mic: !!micTrack, mediaError: null });
  get().game?.setMedia(!!micTrack, !!camTrack);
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
    await replaceAll("video", camTrack);
  } else if (!on && camTrack) {
    camTrack.stop();
    camTrack = null;
    await replaceAll("video", null);
  }
  set({ cam: !!camTrack, mediaError: null });
  get().game?.setMedia(!!micTrack, !!camTrack);
  publishLocal();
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
  rtcHooks.signal = (from, data) => { onSignal(from, data).catch(() => close(from)); };
  return stopRTC;
}

export function stopRTC() {
  for (const id of [...peers.keys()]) close(id, true);
  micTrack?.stop();
  camTrack?.stop();
  micTrack = camTrack = null;
  if (meterTimer) clearInterval(meterTimer);
  meterTimer = null;
  meters.clear();
  set({ mic: false, cam: false, local: null, streams: {}, speaking: {} });
  rtcHooks.nearby = rtcHooks.signal = rtcHooks.gains = undefined;
  gains = {};
}
