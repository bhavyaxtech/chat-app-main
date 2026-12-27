"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ImagePlus, Link2, Lock, LogOut, MessageCircle, Phone, Send, Users, Video, X } from "lucide-react";
import { toast } from "sonner";
import nacl from "tweetnacl";
import { useEncryption } from "../context/EncryptionContext";
import { useUserId } from "../hooks/useUserId";
import { useRoomCall, type Participant } from "../hooks/useRoomCall";
import type { ConnectionStatus, WebSocketMessage } from "../hooks/useWebSocket";

const CallPanel = dynamic(() => import("./CallPanel"), { ssr: false });
const allowedTypes = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

type Message = {
  id: string;
  clientId?: string;
  optimistic?: boolean;
  username: string;
  user_id: string;
  message?: string;
  image?: string;
  sent_at?: number;
};

type HistoryMessage = Omit<Message, "message" | "image"> & { content: string; type: "chat" | "image" };
type Props = {
  roomId: string;
  isProtected: boolean;
  connectionStatus: ConnectionStatus;
  sendMessage: (message: WebSocketMessage) => boolean;
  subscribeRoom: (listener: (message: WebSocketMessage) => void) => () => void;
};

function decodeBase64(value: string) {
  const decoded = atob(value);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes;
}

function encodeBase64(value: Uint8Array) {
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += 8192) {
    parts.push(String.fromCharCode(...value.subarray(i, i + 8192)));
  }
  return btoa(parts.join(""));
}

function encrypt(value: string, key: Uint8Array) {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(new TextEncoder().encode(value), nonce, key);
  return encodeBase64(nonce) + ":" + encodeBase64(box);
}

function readContent(value: string, key: Uint8Array | null) {
  const separator = value.indexOf(":");
  if (separator !== 32 || !/^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(value)) return value;
  if (!key) return "Open the original invite link to view this message.";
  try {
    const nonce = decodeBase64(value.slice(0, separator));
    const box = decodeBase64(value.slice(separator + 1));
    const content = nacl.secretbox.open(box, nonce, key);
    if (content) return new TextDecoder().decode(content);
  } catch {
    // Treat unreadable ciphertext like a mismatched room key.
  }
  return "This room key couldn’t open the message.";
}

const MessageBubble = memo(function MessageBubble({ message, mine, roomKey, onImage }: {
  message: Message; mine: boolean; roomKey: Uint8Array | null; onImage: (image: string) => void;
}) {
  const content = readContent(message.image ?? message.message ?? "", roomKey);
  const image = message.image && /^data:image\/(jpeg|png|gif|webp);base64,/.test(content);

  return <article className={mine ? "message mine" : "message"}>
    <div className="message-meta">
      <strong>{mine ? "You" : message.username}</strong>
      {message.sent_at && <time>{timeFormat.format(message.sent_at)}</time>}
    </div>
    {image
      ? <button className="message-image" type="button" onClick={() => onImage(content)} aria-label="Open shared image">
          <img src={content} alt="Shared image" loading="lazy" decoding="async" />
        </button>
      : <div className="message-text">{content}</div>}
  </article>;
});

export default function ChatRoom({ roomId, isProtected, connectionStatus, sendMessage, subscribeRoom }: Props) {
  const { userId } = useUserId();
  const { roomKey, keyToBase64 } = useEncryption();
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<Participant[] | null>(null);
  const [selectedPeer, setSelectedPeer] = useState("");
  const [text, setText] = useState("");
  const [typing, setTyping] = useState("");
  const [attachment, setAttachment] = useState<{ file: File; preview: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const atBottom = useRef(true);
  const lastTyping = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(false);
  const connected = connectionStatus === "connected";
  const call = useRoomCall(roomId, connectionStatus, sendMessage);
  const { onSignal, onPeerLeft, finish } = call;
  const peers = members?.filter(member => member.id !== userId) ?? [];
  const peer = peers.find(member => member.id === selectedPeer) ?? peers[0];

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(typingTimer.current);
    };
  }, []);

  useEffect(() => subscribeRoom(({ type, payload }) => {
    switch (type) {
      case "roomMembers":
        if (payload.roomId === roomId) setMembers(payload.users);
        break;
      case "callSignal":
        if (payload.roomId === roomId) void onSignal(payload);
        break;
      case "error":
        finish(false, payload.message);
        break;
      case "userLeft":
        onPeerLeft(payload.user_id);
        break;
      case "typing":
        clearTimeout(typingTimer.current);
        setTyping(payload.username);
        typingTimer.current = setTimeout(() => setTyping(""), 1500);
        break;
      case "history":
        if (Array.isArray(payload)) {
          setMessages(previous => {
            const byId = new Map(previous.map(message => [message.id, message]));
            for (const { content, type: kind, ...message } of payload as HistoryMessage[]) {
              byId.set(message.id, kind === "image" ? { ...message, image: content } : { ...message, message: content });
            }
            return [...byId.values()].sort((a, b) => (a.sent_at ?? 0) - (b.sent_at ?? 0)).slice(-100);
          });
        }
        break;
      case "chat":
      case "image":
        setMessages(previous => {
          // Reconcile the server ID with the optimistic bubble when a new server acknowledges it.
          const index = previous.findIndex(item => item.id === payload.id || item.id === payload.clientId);
          if (index === -1) return [...previous, payload].slice(-100);
          return previous.map((item, i) => i === index ? payload : item);
        });
        break;
    }
  }), [finish, onPeerLeft, onSignal, roomId, subscribeRoom]);

  useEffect(() => () => {
    if (attachment) URL.revokeObjectURL(attachment.preview);
  }, [attachment]);

  useEffect(() => {
    if (image) dialog.current?.showModal();
  }, [image]);

  const scrollToLatest = useCallback(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    atBottom.current = true;
    setShowLatest(false);
  }, []);

  useLayoutEffect(() => {
    if (atBottom.current) scrollToLatest();
  }, [messages, typing, scrollToLatest]);

  useEffect(() => {
    const content = list.current?.firstElementChild;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) scrollToLatest();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollToLatest]);

  function chooseImage(file?: File) {
    if (!file) return;
    if (!allowedTypes.includes(file.type)) {
      toast.error("Choose a JPEG, PNG, GIF, or WebP image.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error("Choose an image under 12 MB.");
      return;
    }
    setAttachment({ file, preview: URL.createObjectURL(file) });
  }

  function sendContent(kind: "chat" | "image", content: string) {
    const outgoing = roomKey ? encrypt(content, roomKey) : content;
    const clientId = crypto.randomUUID();
    const sent = sendMessage({
      type: kind,
      payload: { roomId, clientId, [kind === "chat" ? "message" : "data"]: outgoing },
    });
    if (!sent) {
      toast.error("Chat is reconnecting. Try again once you’re online.");
      return false;
    }
    atBottom.current = true;
    setMessages(previous => [...previous, {
      id: clientId, username: "You", user_id: userId, sent_at: Date.now(), optimistic: true,
      [kind === "chat" ? "message" : "image"]: outgoing,
    }].slice(-100));
    return true;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!connected || sending) return;
    const message = text.trim();
    if (new TextEncoder().encode(message).length > (roomKey ? 1400 : 2000)) {
      toast.error("This message is too long. Split it into shorter messages.");
      return;
    }
    if (attachment) {
      setSending(true);
      try {
        const { default: compress } = await import("browser-image-compression");
        const file = attachment.file;
        const compressed = file.type === "image/gif" ? file : await compress(file, {
          maxSizeMB: 0.85, maxWidthOrHeight: 1440, useWebWorker: true,
        });
        if (compressed.size > 1_100_000) {
          toast.error("This image is too large to send. Try a smaller image.");
          return;
        }
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(compressed);
        });
        if (!mounted.current || !sendContent("image", data)) return;
        setAttachment(null);
      } catch {
        if (mounted.current) toast.error("Couldn’t prepare the image. Try another file.");
        return;
      } finally {
        if (mounted.current) setSending(false);
      }
    }
    if (message && sendContent("chat", message)) setText("");
  }

  async function invite() {
    const url = new URL("/", window.location.origin);
    url.searchParams.set("room", roomId);
    if (roomKey) url.hash = new URLSearchParams({ key: keyToBase64(roomKey) }).toString();
    try {
      await navigator.clipboard.writeText(url.href);
      toast.success("Invite link copied.");
    } catch {
      toast.error("Couldn’t copy the invite link.");
    }
  }

  return (
    <section className="chat-shell">
      <header className="room-header">
        <div className="room-title">
          <span className="room-icon"><MessageCircle size={23} /></span>
          <div><h1>Room {roomId.slice(0, 8)}</h1>
            <div className="room-meta">
              <span className={connected ? "status-dot online" : "status-dot"} />
              <span className="presence-text">{connected ? members ? `${members.length} online` : "Online" : "Reconnecting"}</span>
              {roomKey || isProtected ? <span><Lock size={12} /> {roomKey ? "Encrypted chat" : "Password protected"}</span> : null}
            </div>
          </div>
        </div>
        <div className="room-actions">
          <button type="button" className="button subtle invite" onClick={() => void invite()} aria-label="Copy invite link"><Link2 size={17} /><span>Invite</span></button>
          <button type="button" className="icon-button" disabled={!connected} onClick={() => { finish(); sendMessage({ type: "leave", payload: { roomId } }); }} aria-label="Leave room" title="Leave room"><LogOut size={18} /></button>
        </div>
      </header>
      {members && <div className="room-toolbar">
        <div className="participants">
          <Users size={17} aria-hidden />
          {peer ? <select aria-label="Call participant" value={peer.id} onChange={event => setSelectedPeer(event.target.value)}>
            {peers.map(member => <option key={member.id} value={member.id}>{member.username}</option>)}
          </select> : <span>Invite someone to start a call</span>}
        </div>
        <div className="room-actions">
          <button type="button" className="button room-call" aria-label="Voice call" title="Voice call" disabled={!peer || !connected || !!call.call} onClick={() => peer && void call.start(peer, "voice")}><Phone size={17} /><span>Voice</span></button>
          <button type="button" className="button room-call" aria-label="Video call" title="Video call" disabled={!peer || !connected || !!call.call} onClick={() => peer && void call.start(peer, "video")}><Video size={19} /><span>Video</span></button>
        </div>
      </div>}
      {call.call && <CallPanel session={call} />}
      <div className="chat-log" ref={list} role="log" aria-label="Room messages" onScroll={event => {
        const view = event.currentTarget;
        atBottom.current = view.scrollHeight - view.clientHeight - view.scrollTop < 64;
        setShowLatest(!atBottom.current);
      }}>
        <div className="message-list">
          {!messages.length && <div className="chat-empty"><span className="room-icon"><MessageCircle size={26} strokeWidth={1.6} /></span><strong>Start the conversation</strong><span>Send a message, share an image, or invite a friend.</span></div>}
          {messages.map(message => <MessageBubble key={message.clientId ?? message.id} message={message} mine={message.user_id === userId || !!message.optimistic} roomKey={roomKey} onImage={setImage} />)}
        </div>
      </div>
      {showLatest && <button type="button" className="button subtle latest" onClick={scrollToLatest}><ArrowDown size={16} /> Latest messages</button>}
      <footer className="chat-footer">
        <div className="typing" aria-live="polite">{typing ? `${typing} is typing…` : ""}</div>
        <form onSubmit={submit}>
          {attachment && <div className="attachment">
            <img src={attachment.preview} alt="Attachment preview" />
            <span>{attachment.file.name}</span>
            <button type="button" disabled={sending} className="icon-button" aria-label="Remove attachment" onClick={() => setAttachment(null)}><X size={16} /></button>
          </div>}
          <div className="composer">
            <input type="file" hidden ref={fileInput} accept={allowedTypes.join(",")} onChange={event => {
              chooseImage(event.target.files?.[0]);
              event.target.value = "";
            }} />
            <button type="button" className="icon-button" aria-label="Attach image" title="Attach image" disabled={!connected || sending} onClick={() => fileInput.current?.click()}><ImagePlus size={21} /></button>
            <input type="text" aria-label="Message" placeholder="Write a message…" value={text} maxLength={2000} disabled={sending}
              onPaste={event => {
                const file = [...event.clipboardData.files].find(item => allowedTypes.includes(item.type));
                if (file && !sending) { event.preventDefault(); chooseImage(file); }
              }}
              onChange={event => {
                setText(event.target.value);
                if (connected && Date.now() - lastTyping.current > 1100) {
                  lastTyping.current = Date.now();
                  sendMessage({ type: "typing", payload: { roomId } });
                }
              }} />
            <button type="submit" className="icon-button send" aria-label={sending ? "Preparing image" : "Send message"} title="Send message" disabled={!connected || sending || (!text.trim() && !attachment)}><Send size={19} /></button>
          </div>
        </form>
      </footer>
      <dialog ref={dialog} className="image-dialog" aria-label="Shared image" onClose={() => setImage(null)} onClick={event => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
        <button type="button" className="icon-button" aria-label="Close image" onClick={() => dialog.current?.close()}><X size={20} /></button>
        {image && <img src={image} alt="Shared image" />}
      </dialog>
    </section>
  );
}
