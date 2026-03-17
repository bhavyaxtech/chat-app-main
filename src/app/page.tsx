"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ChatRoom from "./components/ChatRoom";
import JoinCreate from "./components/JoinCreate";
import { useWebSocket } from "./hooks/useWebSocket";
import { MessagesSquare } from "lucide-react";
import AvailableRooms from "./components/AvailableRooms";
import { toast } from "sonner";
import { useEncryption } from "./context/EncryptionContext";

export type RoomUser = {
  id: string;
  username: string;
};

export type Room = {
  id: string;
  users: RoomUser[];
  isProtected?: boolean;
};

async function hashPassword(pw: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pw)
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function Home() {
  const [roomId, setRoomId] = useState<string | null>(null);
  const [isRoomProtected, setIsRoomProtected] = useState<boolean>(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [username, setUsername] = useState<string>("");
  const [initialRoomCode, setInitialRoomCode] = useState<string>("");

  const { setRoomKey, base64ToKey } = useEncryption();
  const usernameRef = useRef(username);
  const roomIdRef = useRef(roomId);
  useEffect(() => {
    usernameRef.current = username;
  }, [username]);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  // Reconnect callback: re-join the current room
  const onReconnected = useCallback(() => {
    if (roomIdRef.current && usernameRef.current) {
      sendMessage({
        type: "join",
        payload: {
          roomId: roomIdRef.current,
          username: usernameRef.current,
        },
      });
    }
  }, []);

  const { connectionStatus, lastMessage, sendMessage } = useWebSocket({
    onReconnected,
  });

  // Parse encryption key from URL hash on mount
  useEffect(() => {
    if (typeof window === "undefined") return;

    const hash = window.location.hash;
    if (hash.includes("key=")) {
      const keyB64 = hash.split("key=")[1];
      if (keyB64) {
        try {
          const key = base64ToKey(keyB64);
          setRoomKey(key);
        } catch {
          console.error("Invalid encryption key in URL");
        }
      }
    }

    // Parse room from URL query params
    const params = new URLSearchParams(window.location.search);
    const roomFromUrl = params.get("room");
    if (roomFromUrl) {
      setInitialRoomCode(roomFromUrl);
      setRoomId(null); // Will need to join via the form
    }
  }, [base64ToKey, setRoomKey]);

  useEffect(() => {
    if (!lastMessage) return;

    switch (lastMessage.type) {
      case "rooms":
        setRooms(lastMessage.payload.rooms);
        if (!lastMessage.payload.rooms.length) toast.info("No rooms found");
        else toast.success("Rooms fetched successfully");
        break;

      case "roomJoined":
        setRoomId(lastMessage.payload.roomId);
        setIsRoomProtected(!!lastMessage.payload.isProtected);
        break;

      case "roomCreated":
        setRoomId(lastMessage.payload.roomId);
        setIsRoomProtected(!!lastMessage.payload.isProtected);
        break;

      case "error": {
        const { code, message } = lastMessage.payload;
        switch (code) {
          case "ROOM_NOT_FOUND":
            toast.error("Room not found.");
            setRoomId(null);
            break;
          case "ROOM_FULL":
            toast.error("This room is full (50 users max).");
            break;
          case "WRONG_PASSWORD":
            toast.error("Incorrect room password.");
            break;
          case "RATE_LIMITED":
            toast.error("You are sending messages too fast.");
            break;
          case "INVALID_PAYLOAD":
            toast.error(`Invalid data: ${message ?? "Check your input"}`);
            break;
          default:
            toast.error(`Error: ${message ?? "Unknown error"}`);
        }
        break;
      }

      case "left":
        setRoomId(null);
        break;
    }
  }, [lastMessage]);

  const createRoom = useCallback(
    async (password?: string) => {
      if (!usernameRef.current) {
        // Username is stored in JoinCreate — we pass it through the payload
      }

      const payload: Record<string, string> = {
        username: usernameRef.current || "Guest",
      };

      if (password) {
        payload.password = await hashPassword(password);
      }

      sendMessage({ type: "create", payload });
    },
    [sendMessage]
  );

  const fetchRooms = () => {
    sendMessage({ type: "rooms", payload: {} });
  };

  // Track username from JoinCreate
  const handleUsernameFromJoinCreate = useCallback((name: string) => {
    setUsername(name);
    usernameRef.current = name;
  }, []);

  return (
    <>
      <main className="flex flex-col items-center p-4">
        <h1 className="text-4xl font-bold mb-8 flex items-center gap-3">
          <MessagesSquare className="h-8 w-8" />
          anon-chat
        </h1>

        {roomId ? (
          <ChatRoom
            key={roomId}
            roomId={roomId}
            isProtected={isRoomProtected}
            connectionStatus={connectionStatus}
            lastMessage={lastMessage}
            onSendMessage={(msg) => sendMessage(msg)}
          />
        ) : (
          <JoinCreate
            connectionStatus={connectionStatus}
            onCreateRoom={createRoom}
            sendMessage={sendMessage}
            initialRoomCode={initialRoomCode}
          />
        )}

        {!roomId && (
          <button
            className="text-xs mt-2 hover:scale-105 transition"
            onClick={fetchRooms}
          >
            See Available Rooms
          </button>
        )}
      </main>

      {!roomId && rooms.length > 0 && (
        <AvailableRooms rooms={rooms} sendMessage={sendMessage} />
      )}
    </>
  );
}
