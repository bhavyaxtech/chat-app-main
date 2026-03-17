let socket = null;

export function getSocket() {
  if (typeof window === "undefined") return null;

  if (!socket) {
    socket = new WebSocket(process.env.NEXT_PUBLIC_WEBSOCKET_URL || "ws://localhost:5000");
  }

  return socket;
}
