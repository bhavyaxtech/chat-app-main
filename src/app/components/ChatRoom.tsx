"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { WebSocketMessage } from "../hooks/useWebSocket";
import { toast } from "sonner";
import { CopyIcon, Lock, ShieldAlert, ImageIcon, Send } from "lucide-react";
import { useUserId } from "../hooks/useUserId";
import { useEncryption } from "../context/EncryptionContext";
import imageCompression from "browser-image-compression";
import nacl from "tweetnacl";

interface ChatRoomProps {
  roomId: string;
  isProtected?: boolean;
  connectionStatus: string;
  lastMessage: WebSocketMessage | null;
  onSendMessage: (msg: WebSocketMessage) => void;
}

interface Message {
  id?: string;
  username: string;
  message?: string;
  user_id: string;
  image?: string;
  isSelf?: boolean;
}

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

function encodeUTF8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function encodeBase64(arr: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encrypt(text: string, key: Uint8Array): string {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(encodeUTF8(text), nonce, key);
  return encodeBase64(nonce) + ":" + encodeBase64(box);
}

function decrypt(payload: string, key: Uint8Array): string | null {
  try {
    const [nonceB64, boxB64] = payload.split(":");
    if (!nonceB64 || !boxB64) return null;
    const opened = nacl.secretbox.open(
      decodeBase64(boxB64),
      decodeBase64(nonceB64),
      key
    );
    return opened ? new TextDecoder().decode(opened) : null;
  } catch {
    return null;
  }
}

function isEncryptedPayload(str: string): boolean {
  return typeof str === "string" && /^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(str);
}

export default function ChatRoom({
  roomId,
  isProtected,
  connectionStatus,
  lastMessage,
  onSendMessage,
}: ChatRoomProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [typingUser, setTypingUser] = useState<string | null>(null);

  const chatBoxRef = useRef<HTMLDivElement | null>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const { userId } = useUserId();
  const { roomKey } = useEncryption();

  // Process incoming messages
  useEffect(() => {
    if (!lastMessage) return;

    switch (lastMessage.type) {
      case "chat": {
        const msg = lastMessage.payload;
        if (msg.id && seenIds.current.has(msg.id)) return;
        if (msg.id) seenIds.current.add(msg.id);

        let displayMessage = msg.message;
        if (displayMessage && isEncryptedPayload(displayMessage)) {
          if (roomKey) {
            const decrypted = decrypt(displayMessage, roomKey);
            displayMessage = decrypted ?? "[encrypted message — key mismatch]";
          } else {
            displayMessage = "[encrypted message — no key]";
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            ...msg,
            message: displayMessage,
            isSelf: msg.user_id === userId,
          },
        ]);
        break;
      }

      case "image": {
        const msg = lastMessage.payload;
        if (msg.id && seenIds.current.has(msg.id)) return;
        if (msg.id) seenIds.current.add(msg.id);

        let displayImage = msg.image;
        if (displayImage && isEncryptedPayload(displayImage)) {
          if (roomKey) {
            const decrypted = decrypt(displayImage, roomKey);
            displayImage = decrypted ?? "[encrypted image — key mismatch]";
          } else {
            displayImage = "[encrypted image — no key]";
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            ...msg,
            image: displayImage,
            isSelf: msg.user_id === userId,
          },
        ]);
        break;
      }

      case "history": {
        const history = lastMessage.payload;
        if (!Array.isArray(history)) break;

        const mapped: Message[] = history.map(
          (m: {
            id: string;
            user_id: string;
            username: string;
            type: string;
            content: string;
          }) => {
            const isSelf = m.user_id === userId;
            let content = m.content;

            if (content && isEncryptedPayload(content)) {
              if (roomKey) {
                const decrypted = decrypt(content, roomKey);
                if (decrypted !== null) {
                  content = decrypted;
                } else {
                  content = m.type === "image" ? "[encrypted image — key mismatch]" : "[encrypted message — key mismatch]";
                }
              } else {
                content = m.type === "image" ? "[encrypted image — no key]" : "[encrypted message — no key]";
              }
            }

            if (m.type === "image") {
              return {
                id: m.id,
                username: isSelf ? "You" : m.username,
                user_id: m.user_id,
                image: content,
                isSelf,
              };
            }
            return {
              id: m.id,
              username: isSelf ? "You" : m.username,
              user_id: m.user_id,
              message: content,
              isSelf,
            };
          }
        );

        // Add all history IDs to seen set
        mapped.forEach((m) => {
          if (m.id) seenIds.current.add(m.id);
        });

        setMessages(mapped);
        break;
      }

      case "typing": {
        if (lastMessage.payload.user_id !== userId) {
          setTypingUser(lastMessage.payload.username);
          setTimeout(() => setTypingUser(null), 1000);
        }
        break;
      }

      case "error": {
        const { code, message } = lastMessage.payload;
        switch (code) {
          case "ROOM_NOT_FOUND":
            toast.error("Room not found.");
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
          default:
            toast.error(`Error: ${message ?? "Unknown error"}`);
        }
        break;
      }
    }
  }, [lastMessage, userId, roomKey]);

  // Auto-scroll
  useEffect(() => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [messages]);

  const handleTyping = () => {
    onSendMessage({ type: "typing", payload: { roomId } });
  };

  const handleSendMessage = () => {
    if (!inputMessage.trim()) return;

    const myMsg: Message = {
      username: "You",
      message: inputMessage,
      user_id: userId,
      isSelf: true,
    };
    setMessages((prev) => [...prev, myMsg]);

    // Encrypt if key exists
    const outMessage = roomKey
      ? encrypt(inputMessage, roomKey)
      : inputMessage;

    onSendMessage({
      type: "chat",
      payload: { message: outMessage, roomId },
    });

    setInputMessage("");
  };

  const handleImageUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      if (!ALLOWED_TYPES.includes(file.type)) {
        toast.error("Only JPEG, PNG, GIF, and WebP images are allowed.");
        e.target.value = "";
        return;
      }

      try {
        const compressed = await imageCompression(file, {
          maxSizeMB: 1,
          maxWidthOrHeight: 1280,
          useWebWorker: true,
        });

        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;

          const myImg: Message = {
            username: "You",
            user_id: userId,
            image: base64,
            isSelf: true,
          };
          setMessages((prev) => [...prev, myImg]);

          const outData = roomKey ? encrypt(base64, roomKey) : base64;

          onSendMessage({
            type: "image",
            payload: { data: outData, roomId },
          });
        };
        reader.readAsDataURL(compressed);
      } catch {
        toast.error("Image compression failed. Try a smaller image.");
      }

      e.target.value = "";
    },
    [roomId, userId, onSendMessage, roomKey]
  );

  const handleCopy = () => {
    // Copy full URL with encryption key hash if available
    if (typeof window !== "undefined") {
      const url = `${window.location.origin}?room=${roomId}`;
      navigator.clipboard.writeText(url);
      toast.success("Room link copied!");
    } else {
      navigator.clipboard.writeText(roomId);
      toast.success("Room Code Copied!");
    }
  };

  if (connectionStatus === "connecting")
    return (
      <div className="text-amber-600 font-medium animate-pulse">
        Connecting…
      </div>
    );

  return (
    <div className="w-full max-w-2xl">
      {/* Header */}
      <div className="flex justify-between items-center px-4 py-2 border rounded-lg">
        <div className="flex items-center gap-2">
          <h2>Room: {roomId.slice(0, 8)}…</h2>
          {roomKey ? (
            <span className="flex items-center gap-1 text-green-600 text-xs">
              <Lock className="h-3 w-3" /> Encrypted
            </span>
          ) : isProtected ? (
            <span className="flex items-center gap-1 text-red-500 text-xs" title="Missing encryption key">
              <ShieldAlert className="h-3 w-3" /> Missing E2E Key
            </span>
          ) : (
            <span className="flex items-center gap-1 text-amber-600 text-xs">
              <ShieldAlert className="h-3 w-3" /> Unencrypted
            </span>
          )}
        </div>
        <CopyIcon
          className="h-4 w-4 cursor-pointer hover:scale-110 transition"
          onClick={handleCopy}
        />
      </div>

      {/* Chat */}
      <div className="pt-6">
        <div
          ref={chatBoxRef}
          className="h-[60vh] overflow-y-auto flex flex-col space-y-3 pb-5"
        >
          {messages.map((msg, i) => {
            const mine = msg.isSelf || msg.user_id === userId;
            const isKeyMismatch =
              msg.message === "[encrypted message — key mismatch]";

            return (
              <div
                key={msg.id ?? i}
                className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
              >
                <span className="text-xs opacity-60">
                  {mine ? "You" : msg.username}
                </span>

                {msg.image ? (
                  msg.image.startsWith("data:image/") ? (
                    <img
                      src={msg.image}
                      alt="Shared chat image"
                      className="max-w-[200px] rounded-lg shadow"
                    />
                  ) : (
                    <span
                      className={`px-4 py-2.5 rounded-2xl max-w-[75%] shadow-sm break-words text-[15px] italic text-gray-400 bg-gray-100 dark:bg-zinc-800`}
                    >
                      {msg.image}
                    </span>
                  )
                ) : (
                  <span
                    className={`px-4 py-2.5 rounded-2xl max-w-[75%] shadow-sm break-words text-[15px] ${msg.message?.startsWith("[encrypted")
                      ? "italic text-gray-400 bg-gray-100 dark:bg-zinc-800"
                      : mine
                        ? "bg-brand-600 text-white rounded-br-sm"
                        : "bg-gray-100 dark:bg-zinc-900 text-gray-900 dark:text-gray-100 border border-gray-200 dark:border-zinc-800 rounded-bl-sm"
                      }`}
                  >
                    {msg.message}
                  </span>
                )}
              </div>
            );
          })}

          {/* typing */}
          {typingUser && (
            <div className="text-sm text-gray-500 italic flex items-center gap-1">
              {typingUser} is typing
              <span className="animate-pulse">...</span>
            </div>
          )}
        </div>

        {/* Input */}
        <div className="flex items-center space-x-2 mt-3 p-2 bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl">
          <input
            type="file"
            id="imgUpload"
            className="hidden"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={handleImageUpload}
          />

          <label
            htmlFor="imgUpload"
            className="p-2 text-gray-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-900/30 rounded-full cursor-pointer transition-colors"
          >
            <ImageIcon className="h-5 w-5" />
          </label>

          <input
            type="text"
            value={inputMessage}
            onChange={(e) => {
              setInputMessage(e.target.value);
              handleTyping();
            }}
            onKeyUp={(e) => e.key === "Enter" && handleSendMessage()}
            className="flex-1 bg-transparent border-none px-2 h-10 text-gray-900 dark:text-white focus:outline-none placeholder:text-gray-500 text-[15px]"
            placeholder="Type a message..."
          />

          <button
            onClick={handleSendMessage}
            disabled={!inputMessage.trim()}
            className="p-2 bg-brand-600 hover:bg-brand-700 disabled:bg-gray-300 disabled:dark:bg-zinc-800 disabled:cursor-not-allowed text-white rounded-full transition-all duration-300 active:scale-95 shadow-sm"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
