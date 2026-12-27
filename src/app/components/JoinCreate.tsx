"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Headphones, Images, Lock, Video } from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { useEncryption } from "../context/EncryptionContext";
import type { ConnectionStatus } from "../hooks/useWebSocket";
import type { Room } from "../page";
import AvailableRooms from "./AvailableRooms";

type Props = {
  connectionStatus: ConnectionStatus;
  pending: boolean;
  invitation?: { id: string; key: Uint8Array | null };
  rooms: Room[] | null;
  onBrowse: () => void;
  onSubmit: (type: "join" | "create", payload: Record<string, string>, key: Uint8Array | null) => void;
};

async function hashPassword(password: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export default function JoinCreate({ connectionStatus, pending, invitation, rooms, onBrowse, onSubmit }: Props) {
  const [mode, setMode] = useState<"join" | "create">("create");
  const [username, setUsername] = useState("");
  const [roomId, setRoomId] = useState("");
  const [password, setPassword] = useState("");
  const [protectedRoom, setProtectedRoom] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const { generateKey, deriveKeyFromPassword } = useEncryption();
  const connected = connectionStatus === "connected";

  useEffect(() => {
    if (!invitation) return;
    setMode("join");
    setRoomId(invitation.id);
  }, [invitation]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = username.trim();
    const code = roomId.trim();
    if (!connected || pending || preparing) return;
    if (!name) {
      toast.error("Enter a display name.");
      return;
    }
    if (mode === "join" && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(code)) {
      toast.error("Enter the full room code from your invite link.");
      return;
    }
    setPreparing(true);
    try {
      const payload: Record<string, string> = { username: name };
      let key = mode === "join" && code === invitation?.id ? invitation.key : null;
      if (mode === "join") payload.roomId = code.toLowerCase();
      if (password) {
        payload.password = await hashPassword(password);
        key ??= await deriveKeyFromPassword(password);
      } else if (mode === "create") {
        key = generateKey();
      }
      onSubmit(mode, payload, key);
    } catch {
      toast.error("Couldn’t prepare the room. Try again.");
    } finally {
      setPreparing(false);
    }
  }

  function showMode(next: "join" | "create") {
    if (next !== mode) setPassword("");
    setMode(next);
  }

  return <>
    <div className="lobby">
      <section className="lobby-intro">
        <h1>Anonymous chat,<br /><em>with an invite.</em></h1>
        <p>Create a room, share the link, and chat using any display name. No account needed.</p>
      </section>
      <div className="lobby-scene">
        <div className="lobby-photo">
          <Image src="/coffee-table.webp" alt="" width={1120} height={560} unoptimized />
        </div>
        <ul className="features" aria-label="Ways to chat">
          <li><Headphones size={17} /> Voice calls</li>
          <li><Video size={18} /> Video calls</li>
          <li><Images size={17} /> Image sharing</li>
        </ul>
      </div>
      <section className="lobby-card" id="room-form">
        <div className="lobby-card-header">
          <h2>{mode === "create" ? "Start a room" : "Join a room"}</h2>
          <span className="connection" role="status"><i className={connected ? "status-dot online" : "status-dot"} />{connected ? "Online" : "Connecting"}</span>
        </div>
        <div className="mode-picker" aria-label="Room action">
          <button type="button" disabled={pending || preparing} aria-pressed={mode === "create"} onClick={() => showMode("create")}>Create</button>
          <button type="button" disabled={pending || preparing} aria-pressed={mode === "join"} onClick={() => showMode("join")}>Join</button>
        </div>
        <form className="lobby-form" onSubmit={submit}>
          <label>Display name<input name="username" placeholder="e.g. Hazel" autoComplete="off" value={username} onChange={event => setUsername(event.target.value)} maxLength={30} required /></label>
          {mode === "join" && <label>Room code<input name="room" placeholder="Paste the room code" value={roomId} onChange={event => setRoomId(event.target.value)} autoComplete="off" required /></label>}
          {mode === "join" || protectedRoom ? <label>{mode === "join" ? "Password (if required)" : "Room password"}
            <input type="password" autoComplete={mode === "join" ? "current-password" : "new-password"} placeholder="Enter room password" value={password} onChange={event => setPassword(event.target.value)} maxLength={100} required={mode === "create"} />
          </label> : <button type="button" className="password-option" onClick={() => setProtectedRoom(true)}><Lock size={15} /> Add a room password</button>}
          <button type="submit" className="button primary room-submit" disabled={!connected || pending || preparing}>
            {pending || preparing ? "Opening room…" : mode === "create" ? "Create room" : "Join room"}
            <ArrowRight size={18} />
          </button>
        </form>
        <button type="button" className="browse" disabled={!connected || pending} onClick={onBrowse}>Browse active rooms <ArrowRight size={15} /></button>
      </section>
    </div>
    {rooms && <AvailableRooms rooms={rooms} onSelect={room => {
      showMode("join");
      setRoomId(room.id);
      document.getElementById("room-form")?.scrollIntoView({ block: "center", behavior: "smooth" });
      document.querySelector<HTMLInputElement>("#room-form input[name=username]")?.focus({ preventScroll: true });
    }} />}
  </>;
}
