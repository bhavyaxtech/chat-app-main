"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useWebSocket } from "./hooks/useWebSocket";
import JoinCreate from "./components/JoinCreate";
import { toast } from "sonner";
import { useEncryption } from "./context/EncryptionContext";

const ChatRoom = dynamic(() => import("./components/ChatRoom"), {
  loading: () => <p className="loading-room" role="status">Opening the room…</p>,
});

export type Room = {
  id: string;
  users: { id: string; username: string }[];
  isProtected?: boolean;
};

const errors: Record<string, string> = {
  ROOM_NOT_FOUND: "That room is no longer available.",
  ROOM_FULL: "This room has reached its 50-person limit.",
  WRONG_PASSWORD: "Check the room password and try again.",
  RATE_LIMITED: "Slow down and try again in a moment.",
};

export default function Home() {
  const [room, setRoom] = useState<{ id: string; isProtected: boolean } | null>(null);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [invitation, setInvitation] = useState<{ id: string; key: Uint8Array | null }>();
  const [pending, setPending] = useState(false);
  const { setRoomKey, base64ToKey } = useEncryption();
  const { connectionStatus, lastMessage, sendMessage, subscribeRoom } = useWebSocket();

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("room");
    if (!id) return;
    let key: Uint8Array | null = null;
    const rawKey = new URLSearchParams(url.hash.slice(1)).get("key");
    if (rawKey) {
      try {
        const decoded = base64ToKey(rawKey.replaceAll(" ", "+"));
        if (decoded.length === 32) key = decoded;
      } catch {
        // An invalid key should not prevent a password-based join.
      }
    }
    setInvitation({ id, key });
  }, [base64ToKey]);

  useEffect(() => {
    if (!lastMessage) return;
    const { type, payload } = lastMessage;
    if (type === "roomJoined" || type === "roomCreated") {
      setRoom({ id: payload.roomId, isProtected: !!payload.isProtected });
      setRooms(null);
      setPending(false);
    } else if (type === "left" || type === "roomLost") {
      setRoom(null);
      setRoomKey(null);
      if (type === "roomLost") toast.error(errors[payload.code] ?? "The room could not reconnect.");
    } else if (type === "rooms") {
      setRooms(payload.rooms);
    } else if (type === "error") {
      setPending(false);
      toast.error(errors[payload.code] ?? (payload.code === "INVALID_PAYLOAD"
        ? "Check your display name and room code." : "Something went wrong. Try again."));
    }
  }, [lastMessage, setRoomKey]);

  useEffect(() => {
    if (connectionStatus !== "connected") setPending(false);
  }, [connectionStatus]);

  return (
    <main className={room ? "workspace in-room" : "workspace"}>
      {room ? <ChatRoom key={room.id} roomId={room.id} isProtected={room.isProtected}
        connectionStatus={connectionStatus} sendMessage={sendMessage} subscribeRoom={subscribeRoom} /> :
        <JoinCreate connectionStatus={connectionStatus} pending={pending} invitation={invitation}
          rooms={rooms} onBrowse={() => sendMessage({ type: "rooms", payload: {} })}
          onSubmit={(type, payload, key) => {
            if (sendMessage({ type, payload })) {
              setRoomKey(key);
              setPending(true);
            } else toast.error("Chat is reconnecting.");
          }} />}
    </main>
  );
}
