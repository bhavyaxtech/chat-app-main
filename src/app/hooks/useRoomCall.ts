"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ConnectionStatus, WebSocketMessage } from "./useWebSocket";

export type Participant = { id: string; username: string };
export type CallMode = "voice" | "video";
type Signal =
  | { kind: "invite"; mode: CallMode }
  | { kind: "accept" | "end" }
  | { kind: "offer" | "answer"; sdp: string }
  | { kind: "ice"; candidate: RTCIceCandidateInit };

type CallEvent = { fromId: string; username: string; callId: string; signal: Signal };
type Phase = "incoming" | "preparing" | "ringing" | "connecting" | "connected";
type Session = {
  id: string;
  peer: Participant;
  mode: CallMode;
  phase: Phase;
  outgoing: boolean;
  timer?: ReturnType<typeof setTimeout>;
  local?: MediaStream;
  connection?: RTCPeerConnection;
  candidates: RTCIceCandidateInit[];
};

export function useRoomCall(
  roomId: string,
  status: ConnectionStatus,
  send: (message: WebSocketMessage) => boolean,
) {
  const current = useRef<Session | null>(null);
  const [call, setCall] = useState<Pick<Session, "peer" | "mode" | "phase"> | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const signal = useCallback((session: Session, value: Signal) => send({
    type: "callSignal",
    payload: { roomId, targetId: session.peer.id, callId: session.id, signal: value },
  }), [roomId, send]);

  const dispose = useCallback((session: Session) => {
    current.current = null;
    clearTimeout(session.timer);
    session.connection?.close();
    session.local?.getTracks().forEach(track => track.stop());
  }, []);

  const finish = useCallback((notify = true, message?: string) => {
    const session = current.current;
    if (!session) return;
    if (notify && (!session.outgoing || session.phase !== "preparing")) {
      signal(session, { kind: "end" });
    }
    dispose(session);
    setCall(null);
    setLocal(null);
    setRemote(null);
    setMuted(false);
    setCameraOff(false);
    if (message) toast.info(message);
  }, [dispose, signal]);

  const phase = useCallback((session: Session, next: Phase) => {
    session.phase = next;
    setCall({ peer: session.peer, mode: session.mode, phase: next });
    clearTimeout(session.timer);
    if (next !== "connected") {
      session.timer = setTimeout(() => {
        if (current.current === session) finish(true, "The call timed out.");
      }, 35_000);
    }
  }, [finish]);

  const openMedia = useCallback(async (session: Session) => {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      finish(true, "Calling requires a supported browser and a secure connection.");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: session.mode === "video" ? { width: { ideal: 960 }, height: { ideal: 540 } } : false,
      });
      if (current.current !== session) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      session.local = stream;
      setLocal(stream);
      return true;
    } catch {
      if (current.current === session) {
        finish(true, session.mode === "video"
          ? "Check camera and microphone access, or try a voice call."
          : "Check microphone access and try again.");
      }
      return false;
    }
  }, [finish]);

  const createConnection = useCallback((session: Session) => {
    const connection = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    session.connection = connection;
    session.local?.getTracks().forEach(track => connection.addTrack(track, session.local!));
    connection.onicecandidate = ({ candidate }) => {
      if (candidate && current.current === session) {
        signal(session, { kind: "ice", candidate: candidate.toJSON() });
      }
    };
    connection.ontrack = ({ streams }) => {
      if (current.current === session && streams[0]) setRemote(streams[0]);
    };
    connection.onconnectionstatechange = () => {
      if (current.current !== session) return;
      if (connection.connectionState === "connected") phase(session, "connected");
      if (connection.connectionState === "failed") finish(true, "The media connection failed.");
      if (connection.connectionState === "disconnected") phase(session, "connecting");
    };
    return connection;
  }, [finish, phase, signal]);

  const start = useCallback(async (peer: Participant, mode: CallMode) => {
    if (current.current) return;
    const session: Session = {
      id: crypto.randomUUID(), peer, mode, phase: "preparing", outgoing: true, candidates: [],
    };
    current.current = session;
    phase(session, "preparing");
    if (!(await openMedia(session))) return;
    if (signal(session, { kind: "invite", mode })) phase(session, "ringing");
    else finish(false, "The room is reconnecting.");
  }, [finish, openMedia, phase, signal]);

  const accept = useCallback(async () => {
    const session = current.current;
    if (!session || session.phase !== "incoming") return;
    phase(session, "preparing");
    if (!(await openMedia(session))) return;
    try {
      createConnection(session);
      if (signal(session, { kind: "accept" })) phase(session, "connecting");
      else finish(false, "The room is reconnecting.");
    } catch {
      finish(true, "The media connection could not start.");
    }
  }, [createConnection, finish, openMedia, phase, signal]);

  const onSignal = useCallback(async (event: CallEvent) => {
    const { signal: incoming, callId, fromId, username } = event;
    const active = current.current;
    if (incoming.kind === "invite") {
      const next: Session = {
        id: callId, peer: { id: fromId, username }, mode: incoming.mode,
        phase: "incoming", outgoing: false, candidates: [],
      };
      if (active) {
        if (active.id === callId && active.peer.id === fromId) return;
        if (active.peer.id !== fromId || active.phase !== "ringing" || active.id < callId) {
          signal(next, { kind: "end" });
          return;
        }
        finish(false);
      }
      current.current = next;
      phase(next, "incoming");
      return;
    }
    if (!active || active.id !== callId || active.peer.id !== fromId) return;
    if (incoming.kind === "end") {
      finish(false, active.phase === "ringing" ? "The participant declined or is busy." : "Call ended.");
      return;
    }

    try {
      if (incoming.kind === "accept" && active.phase === "ringing") {
        const connection = createConnection(active);
        phase(active, "connecting");
        await connection.setLocalDescription(await connection.createOffer());
        if (current.current === active && connection.localDescription?.sdp) {
          signal(active, { kind: "offer", sdp: connection.localDescription.sdp });
        }
        return;
      }

      const connection = active.connection;
      if (incoming.kind === "ice") {
        if (!connection?.remoteDescription) {
          if (active.candidates.length < 128) active.candidates.push(incoming.candidate);
        } else {
          await connection.addIceCandidate(incoming.candidate).catch(() => undefined);
        }
        return;
      }

      if (!connection || (incoming.kind !== "offer" && incoming.kind !== "answer")) return;
      if ((incoming.kind === "offer" && active.outgoing) ||
          (incoming.kind === "answer" && !active.outgoing) || connection.remoteDescription) return;

      await connection.setRemoteDescription({ type: incoming.kind, sdp: incoming.sdp });
      for (const candidate of active.candidates.splice(0)) {
        await connection.addIceCandidate(candidate).catch(() => undefined);
      }
      if (incoming.kind === "offer" && current.current === active) {
        await connection.setLocalDescription(await connection.createAnswer());
        if (current.current === active && connection.localDescription?.sdp) {
          signal(active, { kind: "answer", sdp: connection.localDescription.sdp });
        }
      }
    } catch {
      if (current.current === active) finish(true, "The media connection could not start.");
    }
  }, [createConnection, finish, phase, signal]);

  const onPeerLeft = useCallback((id: string) => {
    if (current.current?.peer.id === id) finish(false, "The participant left the room.");
  }, [finish]);

  useEffect(() => {
    if (status !== "connected") finish(false);
  }, [finish, status]);

  useEffect(() => () => {
    if (current.current) dispose(current.current);
  }, [dispose]);

  function toggleTrack(kind: "audio" | "video") {
    const track = current.current?.local?.getTracks().find(item => item.kind === kind);
    if (!track) return;
    track.enabled = !track.enabled;
    if (kind === "audio") setMuted(!track.enabled);
    else setCameraOff(!track.enabled);
  }

  return { call, local, remote, muted, cameraOff, start, accept, finish, onSignal, onPeerLeft, toggleTrack };
}
