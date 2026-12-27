"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Mic, MicOff, Phone, PhoneOff, Video } from "lucide-react";
import { useRoomCall } from "../hooks/useRoomCall";

function Media({ stream, muted, video }: { stream: MediaStream; muted?: boolean; video: boolean }) {
  const element = useRef<HTMLMediaElement | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const media = element.current;
    if (!media) return;
    let mounted = true;
    media.srcObject = stream;
    media.play().then(() => {
      if (mounted) setBlocked(false);
    }, () => {
      if (mounted) setBlocked(true);
    });
    return () => {
      mounted = false;
      media.srcObject = null;
    };
  }, [stream, video]);

  return <>
    {video
      ? <video ref={node => { element.current = node; }} muted={muted} autoPlay playsInline />
      : <audio ref={node => { element.current = node; }} muted={muted} autoPlay />}
    {blocked && !muted && <button className="button subtle media-play" onClick={() => {
      void element.current?.play().then(() => setBlocked(false), () => undefined);
    }}>Play call audio</button>}
  </>;
}

const labels = {
  incoming: "Incoming call",
  preparing: "Waiting for device access",
  ringing: "Ringing…",
  connecting: "Connecting media…",
  connected: "Call connected",
};

export default function CallPanel({ session }: { session: ReturnType<typeof useRoomCall> }) {
  const { call, local, remote, muted, cameraOff, accept, finish, toggleTrack } = session;
  if (!call) return null;
  const video = call.mode === "video";
  return (
    <section className="call-panel" aria-label={video ? "Video call" : "Voice call"}>
      {video && (local || remote) && (
        <div className="video-stage">
          {remote
            ? <Media stream={remote} video />
            : <div className="video-placeholder"><Video size={32} aria-hidden /></div>}
          {local && !cameraOff &&
            <div className="local-preview"><Media stream={local} muted video /></div>}
        </div>
      )}
      {!video && remote && <Media stream={remote} video={false} />}
      <div className="call-controls">
        <span className="call-icon">{video ? <Video size={19} /> : <Phone size={18} />}</span>
        <div className="call-label" aria-live="polite">
          <strong>{call.peer.username}</strong>
          <span>{labels[call.phase]}</span>
        </div>
        {call.phase === "incoming" ? (
          <button type="button" className="button primary" onClick={() => void accept()}>
            <Phone size={16} /> Accept
          </button>
        ) : local && <>
          <button type="button" className="icon-button" title={muted ? "Unmute" : "Mute"} aria-label={muted ? "Unmute" : "Mute"} aria-pressed={muted} onClick={() => toggleTrack("audio")}>
            {muted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
          {video && <button type="button" className="icon-button" title={cameraOff ? "Turn camera on" : "Turn camera off"} aria-label={cameraOff ? "Turn camera on" : "Turn camera off"} aria-pressed={cameraOff} onClick={() => toggleTrack("video")}>
            {cameraOff ? <CameraOff size={18} /> : <Camera size={18} />}
          </button>}
        </>}
        <button type="button" className="icon-button danger" aria-label={call.phase === "incoming" ? "Decline call" : "End call"} title={call.phase === "incoming" ? "Decline call" : "End call"} onClick={() => finish()}>
          <PhoneOff size={18} />
        </button>
      </div>
    </section>
  );
}
