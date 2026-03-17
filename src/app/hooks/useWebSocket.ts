/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { toast } from "sonner";
import { useRoomId } from "./useRoomId";
import { useUserId } from "./useUserId";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:5000";

type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface WebSocketMessage {
  type: string;
  payload: any;
}

interface UseWebSocketOptions {
  onReconnected?: () => void;
}

export function useWebSocket(options?: UseWebSocketOptions) {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connecting");
  const [lastMessage, setLastMessage] = useState<WebSocketMessage | null>(null);

  const ws = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasConnectedOnce = useRef(false);
  const onReconnectedRef = useRef(options?.onReconnected);

  const { setCurrentRoomId } = useRoomId();
  const { setUserId } = useUserId();

  // Keep the callback ref up to date
  useEffect(() => {
    onReconnectedRef.current = options?.onReconnected;
  }, [options?.onReconnected]);

  const connect = useCallback(() => {
    if (ws.current) return;

    const socket = new WebSocket(WS_URL);
    ws.current = socket;
    setConnectionStatus("connecting");

    socket.onopen = () => {
      console.log("WS connected");
      setConnectionStatus("connected");

      if (reconnectRef.current) {
        clearTimeout(reconnectRef.current);
        reconnectRef.current = null;
      }

      // Fire reconnect callback on subsequent connections (not the first)
      if (hasConnectedOnce.current) {
        toast.success("Reconnected");
        onReconnectedRef.current?.();
      }
      hasConnectedOnce.current = true;
    };

    socket.onclose = () => {
      console.log("WS disconnected");
      setConnectionStatus("disconnected");
      ws.current = null;

      if (hasConnectedOnce.current) {
        toast.error("Disconnected. Attempting to reconnect...", {
          id: "ws-disconnect",
          duration: Infinity,
        });
      }

      reconnectRef.current = setTimeout(() => connect(), 4000);
    };

    socket.onerror = () => {
      setConnectionStatus("disconnected");
    };

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);

        if (message.type === "roomCreated") {
          toast.success("Room created!");
          setCurrentRoomId(message.payload.roomId);
        }

        if (message.type === "roomJoined") {
          setUserId(message.payload.user_id);
          toast.success("Room joined!");
          toast.dismiss("ws-disconnect");
        }

        setLastMessage(message);
      } catch {
        console.error("Failed to parse WS message");
      }
    };
  }, []);

  useEffect(() => {
    connect();

    return () => {
      if (ws.current) {
        ws.current.close();
        ws.current = null;
      }
      if (reconnectRef.current) {
        clearTimeout(reconnectRef.current);
      }
    };
  }, []);

  const sendMessage = useCallback((msg: WebSocketMessage) => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      if (msg.type === "leave") setCurrentRoomId("");
      ws.current.send(JSON.stringify(msg));
    } else {
      toast.error("WebSocket is not open");
    }
  }, []);

  return { connectionStatus, lastMessage, sendMessage };
}
