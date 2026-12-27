/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRoomId } from "./useRoomId";
import { useUserId } from "./useUserId";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type WebSocketMessage = { type: string; payload: any };

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:10000";
const roomEvents = new Set(["roomMembers", "chat", "image", "typing", "history", "callSignal", "userLeft"]);
type Listener = (message: WebSocketMessage) => void;

export function useWebSocket() {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("connecting");
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const activeRoom = useRef<WebSocketMessage | null>(null);
  const pendingJoin = useRef<WebSocketMessage | null>(null);
  const roomListener = useRef<Listener | null>(null);
  const backlog = useRef<WebSocketMessage[]>([]);
  const { setCurrentRoomId } = useRoomId();
  const { setUserId } = useUserId();

  useEffect(() => {
    let reconnect: ReturnType<typeof setTimeout>;
    let disposed = false;
    let retry = 0;

    function connect() {
      const socket = new WebSocket(WS_URL);
      socketRef.current = socket;
      setConnectionStatus("connecting");

      socket.onopen = () => {
        if (disposed) return;
        retry = 0;
        if (activeRoom.current) {
          pendingJoin.current = activeRoom.current;
          socket.send(JSON.stringify(activeRoom.current));
        } else {
          setConnectionStatus("connected");
        }
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        let message: WebSocketMessage;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        const deliver = (value: WebSocketMessage) => {
          if (roomListener.current) roomListener.current(value);
          else backlog.current.push(value);
        };

        switch (message.type) {
          case "roomCreated":
          case "roomJoined":
            activeRoom.current = {
              type: "join",
              payload: { ...pendingJoin.current?.payload, roomId: message.payload.roomId },
            };
            backlog.current = [];
            pendingJoin.current = null;
            setUserId(message.payload.user_id);
            setCurrentRoomId(message.payload.roomId);
            setConnectionStatus("connected");
            setLastMessage(message);
            return;
          case "left":
            activeRoom.current = null;
            backlog.current = [];
            setCurrentRoomId("");
            break;
          case "error":
            if (pendingJoin.current) {
              if (activeRoom.current === pendingJoin.current) {
                activeRoom.current = null;
                setCurrentRoomId("");
                setLastMessage({ type: "roomLost", payload: message.payload });
                setConnectionStatus("connected");
                pendingJoin.current = null;
                return;
              }
              pendingJoin.current = null;
            }
            if (message.payload.code === "CALL_UNAVAILABLE") {
              deliver(message);
              return;
            }
            break;
        }

        if (roomEvents.has(message.type)) deliver(message);
        else setLastMessage(message);
      };

      socket.onclose = () => {
        if (disposed) return;
        pendingJoin.current = null;
        setConnectionStatus("disconnected");
        reconnect = setTimeout(connect, Math.min(1000 * 2 ** retry++, 8000));
      };
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(reconnect);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [setCurrentRoomId, setUserId]);

  const sendMessage = useCallback((message: WebSocketMessage) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;

    if (message.type === "join" || message.type === "create") pendingJoin.current = message;
    if (message.type === "leave") activeRoom.current = null;
    socket.send(JSON.stringify(message));
    return true;
  }, []);

  const subscribeRoom = useCallback((listener: Listener) => {
    roomListener.current = listener;
    const queued = backlog.current;
    backlog.current = [];
    queued.forEach(listener);
    return () => {
      if (roomListener.current === listener) roomListener.current = null;
    };
  }, []);

  return { connectionStatus, lastMessage, sendMessage, subscribeRoom };
}
