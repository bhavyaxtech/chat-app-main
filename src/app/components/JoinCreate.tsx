"use client";
import { useState, useCallback, useEffect } from "react";
import { useRoomId } from "../hooks/useRoomId";
import { CopyIcon, Lock } from "lucide-react";
import { toast } from "sonner";
import { useEncryption } from "../context/EncryptionContext";
import { WebSocketMessage } from "../hooks/useWebSocket";

interface JoinCreateProps {
  connectionStatus: string;
  onCreateRoom: (password?: string) => void;
  sendMessage: (msg: WebSocketMessage) => void;
  initialRoomCode?: string;
}

async function hashPassword(pw: string): Promise<string> {
  const buf = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pw)
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function JoinCreate({
  connectionStatus,
  onCreateRoom,
  sendMessage,
  initialRoomCode,
}: JoinCreateProps) {
  const [roomCode, setRoomCode] = useState(initialRoomCode || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const { currentRoomId } = useRoomId();
  const { roomKey, generateKey, setRoomKey, keyToBase64, deriveKeyFromPassword } = useEncryption();

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode);
    }
  }, [initialRoomCode]);

  const handleJoinRoom = useCallback(async () => {
    if (!roomCode) {
      return toast.error("Room Code required");
    }
    if (!username) {
      return toast.error("Username required");
    }

    const payload: Record<string, string> = {
      username,
      roomId: roomCode,
    };

    if (password) {
      payload.password = await hashPassword(password);
      // Derive E2EE key from password if not already set via URL
      if (!roomKey) {
        const derivedKey = await deriveKeyFromPassword(password);
        setRoomKey(derivedKey);
      }
    }

    sendMessage({ type: "join", payload });
  }, [roomCode, username, password, sendMessage, roomKey, deriveKeyFromPassword, setRoomKey]);

  const handleCreateRoom = useCallback(async () => {
    if (!username) {
      return toast.error("Username required to create a room");
    }

    // Generate or derive E2EE key
    let key: Uint8Array;
    if (createPassword) {
      key = await deriveKeyFromPassword(createPassword);
    } else {
      key = generateKey();
    }
    setRoomKey(key);

    onCreateRoom(createPassword || undefined);
  }, [username, createPassword, generateKey, deriveKeyFromPassword, setRoomKey, onCreateRoom]);

  const copyToClipboard = () => {
    // Build full URL with encryption key in the hash
    if (typeof window !== "undefined" && currentRoomId) {
      let url = `${window.location.origin}?room=${currentRoomId}`;
      if (roomKey) {
        url += `#key=${keyToBase64(roomKey)}`;
      }
      navigator.clipboard.writeText(url);
      toast.success("Room link with encryption key copied!");
    }
  };

  return (
    <div className="space-y-4 w-[40vw] max-sm:w-full">
      <div className="text-sm">Connection status: {connectionStatus}</div>

      {/* Join Room */}
      <div className="flex flex-col space-y-2 pb-4">
        <input
          type="text"
          placeholder="Room Code"
          value={roomCode}
          onChange={(e) => setRoomCode(e.target.value)}
          className="border border-gray-300 dark:border-gray-800 bg-transparent text-gray-900 dark:text-gray-100 h-11 px-5 rounded-xl text-[15px] focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
        />
        <input
          type="text"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="border border-gray-300 dark:border-gray-800 bg-transparent text-gray-900 dark:text-gray-100 h-11 px-5 rounded-xl text-[15px] focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
        />
        <input
          type="password"
          placeholder="Room Password (if protected)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border border-gray-300 dark:border-gray-800 bg-transparent text-gray-900 dark:text-gray-100 h-11 px-5 rounded-xl text-[15px] focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
        />
        <button
          onClick={handleJoinRoom}
          className="border-2 border-brand-500 hover:bg-brand-500 text-brand-600 hover:text-white dark:border-brand-600 dark:text-brand-500 dark:hover:bg-brand-600 dark:hover:text-white font-medium py-2.5 px-4 rounded-xl transition-all duration-300 active:scale-[0.98]"
          disabled={connectionStatus !== "connected"}
        >
          Join Room
        </button>
      </div>

      <hr className="opacity-30 dark:opacity-100 rounded-full dark:bg-gray-950" />

      {/* Create Room */}
      <div className="pt-4 text-center space-y-2">
        <input
          type="password"
          placeholder="Set Room Password (optional)"
          value={createPassword}
          onChange={(e) => setCreatePassword(e.target.value)}
          className="w-full border border-gray-300 dark:border-gray-800 bg-transparent text-gray-900 dark:text-gray-100 h-11 px-5 rounded-xl text-[15px] focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
        />
        <button
          onClick={handleCreateRoom}
          className="bg-brand-600 hover:bg-brand-700 w-full text-white font-medium py-2.5 px-4 rounded-xl transition-all duration-300 active:scale-[0.98] shadow-md shadow-brand-500/20"
          disabled={connectionStatus !== "connected"}
        >
          Create Room
        </button>

        {currentRoomId && (
          <div className="mt-2 p-2 rounded flex flex-col">
            <span className="opacity-70 text-sm">
              Share this link to invite others (includes encryption key)
            </span>

            <div
              className="flex justify-center items-center space-x-1 mt-1 cursor-pointer"
              onClick={copyToClipboard}
            >
              <Lock className="h-3 w-3 text-green-600" />
              <span className="text-xl font-semibold">
                {currentRoomId.slice(0, 8)}…
              </span>
              <CopyIcon className="h-4 w-4" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
