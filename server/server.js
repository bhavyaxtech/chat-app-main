import "dotenv/config";
import { WebSocketServer } from "ws";
import http from "node:http";
import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { saveMessage, getHistory } from "./db.js";

const PORT = Number(process.env.PORT) || 10000;
const MAX_ROOM_USERS = 50;
const MAX_HISTORY_BYTES = 6 * 1024 * 1024;

// ── Express ───────────────────────────────────────────────
const app = express();
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGIN ?? "http://localhost:3000",
  })
);

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 2_100_000 });
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 30_000);
wss.on("close", () => clearInterval(heartbeat));

// ── State: dual-map ───────────────────────────────────────
const clients = new Map(); // userId -> { ws, username, currentRoomId }
const rooms = new Map(); // roomId -> { userIds: Set, history: [], createdAt, passwordHash }

// ── Health endpoint ───────────────────────────────────────
app.get("/health", (_req, res) =>
  res.json({ status: "ok", rooms: rooms.size, clients: clients.size })
);

app.get("/", (_req, res) => res.send("WebSocket Working"));

// ── Zod schemas ───────────────────────────────────────────
const schemas = {
  create: z.object({
    username: z.string().trim().min(1).max(30),
    password: z.string().max(100).optional(),
  }),
  join: z.object({
    username: z.string().trim().min(1).max(30),
    roomId: z.string().uuid(),
    password: z.string().max(100).optional(),
  }),
  chat: z.object({
    roomId: z.string().uuid(),
    message: z.string().min(1).max(2000).trim(),
    clientId: z.string().uuid().optional(),
  }),
  image: z.object({
    roomId: z.string().uuid(),
    data: z.string().min(1).max(2_097_152),
    clientId: z.string().uuid().optional(),
  }),
  callSignal: z.object({
    roomId: z.string().uuid(),
    targetId: z.string().uuid(),
    callId: z.string().uuid(),
    signal: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("invite"), mode: z.enum(["voice", "video"]) }),
      z.object({ kind: z.enum(["accept", "end"]) }),
      z.object({ kind: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(32_768) }),
      z.object({
        kind: z.literal("ice"),
        candidate: z.object({
          candidate: z.string().max(2048),
          sdpMid: z.string().max(64).nullable().optional(),
          sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
          usernameFragment: z.string().max(256).nullable().optional(),
        }),
      }),
    ]),
  }),
  typing: z.object({ roomId: z.string().uuid() }),
  leave: z.object({ roomId: z.string().uuid() }),
  rooms: z.object({}),
};

// ── Helpers ───────────────────────────────────────────────
function stripHtml(str) {
  return str.replace(/<[^>]*>/g, "").trim();
}

function sendJson(ws, data) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
}

function sendError(ws, code, message) {
  sendJson(ws, { type: "error", payload: { code, message } });
}

function removeFromAllRooms(userId) {
  const client = clients.get(userId);
  if (!client) return;

  for (const [roomId, room] of rooms) {
    if (room.userIds.has(userId)) {
      room.userIds.delete(userId);
      // Notify remaining users
      broadcastToRoom(roomId, userId, {
        type: "userLeft",
        payload: { username: client.username, user_id: userId },
      });
      cleanupRoom(roomId);
      broadcastMembers(roomId);
    }
  }
  client.currentRoomId = null;
}

function cleanupRoom(roomId) {
  const room = rooms.get(roomId);
  if (room && room.userIds.size === 0) {
    rooms.delete(roomId);
  }
}

function broadcastToRoom(roomId, senderUserId, message) {
  const room = rooms.get(roomId);
  if (!room) return;

  const json = JSON.stringify(message);
  for (const uid of room.userIds) {
    if (uid === senderUserId) continue;
    const c = clients.get(uid);
    if (c && c.ws.readyState === c.ws.OPEN) {
      c.ws.send(json);
    }
  }
}

function broadcastMembers(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  const users = [...room.userIds].map(id => ({ id, username: clients.get(id).username }));
  broadcastToRoom(roomId, null, { type: "roomMembers", payload: { roomId, users } });
}

function serializeRooms() {
  const result = [];
  for (const [id, room] of rooms) {
    const users = [];
    for (const uid of room.userIds) {
      const c = clients.get(uid);
      users.push({ id: uid, username: c?.username ?? "Guest" });
    }
    result.push({
      id,
      users,
      isProtected: !!room.passwordHash,
    });
  }
  return result;
}

// ── WebSocket ─────────────────────────────────────────────
wss.on("connection", (ws) => {
  const userId = uuidv4();
  ws.user_id = userId;
  ws.username = "Guest";
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("error", error => console.error("Socket error:", error.message));

  clients.set(userId, { ws, username: "Guest", currentRoomId: null });
  console.log(`Client connected: ${userId}`);

  // Rate limiting
  ws.messageCount = 0;
  ws.signalCount = 0;
  ws.rateLimitTimer = setInterval(() => {
    ws.messageCount = 0;
    ws.signalCount = 0;
  }, 1000);

  ws.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      sendError(ws, "INVALID_PAYLOAD", "Invalid JSON payload");
      return;
    }

    if (!message || typeof message !== "object" || typeof message.type !== "string") {
      sendError(ws, "INVALID_PAYLOAD", "Invalid message");
      return;
    }

    const { type, payload } = message;
    const isCallSignal = type === "callSignal";
    if (isCallSignal ? ++ws.signalCount > 60 : ++ws.messageCount > 20) {
      sendError(ws, "RATE_LIMITED", "Rate limit exceeded");
      return;
    }

    // Validate payload with Zod
    const schema = schemas[type];
    if (!Object.hasOwn(schemas, type)) {
      sendError(ws, "INVALID_PAYLOAD", "Unknown message type");
      return;
    }

    const result = schema.safeParse(payload ?? {});
    if (!result.success) {
      sendError(ws, "INVALID_PAYLOAD", result.error.message);
      return;
    }

    const data = result.data;

    switch (type) {
      case "create": {
        removeFromAllRooms(userId);

        const username = stripHtml(data.username);
        ws.username = username;
        clients.get(userId).username = username;

        const roomId = uuidv4();
        const passwordHash = data.password
          ? crypto.createHash("sha256").update(data.password).digest("hex")
          : null;

        rooms.set(roomId, {
          userIds: new Set([userId]),
          createdAt: Date.now(),
          passwordHash,
        });

        clients.get(userId).currentRoomId = roomId;

        sendJson(ws, {
          type: "roomCreated",
          payload: { roomId, user_id: userId, isProtected: !!passwordHash },
        });
        broadcastMembers(roomId);
        break;
      }

      case "join": {
        const { roomId, username: rawUsername, password } = data;
        const room = rooms.get(roomId);

        if (!room) {
          sendError(ws, "ROOM_NOT_FOUND", "Room not found");
          break;
        }

        // Password check
        if (room.passwordHash) {
          if (!password) {
            sendError(ws, "WRONG_PASSWORD", "Password required");
            break;
          }
          const hash = crypto
            .createHash("sha256")
            .update(password)
            .digest("hex");
          if (hash !== room.passwordHash) {
            sendError(ws, "WRONG_PASSWORD", "Incorrect room password");
            break;
          }
        }

        // Capacity check
        if (room.userIds.size >= MAX_ROOM_USERS) {
          sendError(ws, "ROOM_FULL", "Room is full (50 users max)");
          break;
        }

        removeFromAllRooms(userId);

        const username = stripHtml(rawUsername);
        ws.username = username;
        clients.get(userId).username = username;
        clients.get(userId).currentRoomId = roomId;

        room.userIds.add(userId);

        sendJson(ws, {
          type: "roomJoined",
          payload: { roomId, user_id: userId, isProtected: !!room.passwordHash },
        });

        // Send message history to the newly joined client
        try {
          const history = [];
          let bytes = 0;
          for (const entry of getHistory.iterate(roomId)) {
            bytes += Buffer.byteLength(entry.content);
            if (bytes > MAX_HISTORY_BYTES) break;
            history.push(entry);
          }
          sendJson(ws, { type: "history", payload: history.reverse() });
        } catch (e) {
          console.error("Failed to load history:", e);
        }

        broadcastMembers(roomId);

        // Notify room that a new user joined
        broadcastToRoom(roomId, userId, {
          type: "userJoined",
          payload: { username, user_id: userId },
        });
        break;
      }

      case "rooms": {
        sendJson(ws, {
          type: "rooms",
          payload: { rooms: serializeRooms() },
        });
        break;
      }

      case "leave": {
        if (clients.get(userId).currentRoomId === data.roomId) removeFromAllRooms(userId);

        sendJson(ws, { type: "left", payload: {} });
        break;
      }

      case "chat": {
        const { roomId, message: rawMessage } = data;
        const room = rooms.get(roomId);
        if (!room || !room.userIds.has(userId)) break;

        const cleanMessage = stripHtml(rawMessage);
        if (!cleanMessage) break;
        const messageId = uuidv4();

        const outbound = {
          type: "chat",
          payload: {
            id: messageId,
            username: ws.username,
            message: cleanMessage,
            user_id: userId,
            sent_at: Date.now(),
          },
        };

        // Preserve optimistic display for clients from earlier deployments.
        broadcastToRoom(roomId, userId, outbound);
        if (data.clientId) sendJson(ws, {
          ...outbound, payload: { ...outbound.payload, clientId: data.clientId },
        });

        // Persist to SQLite
        try {
          saveMessage.run({
            id: messageId,
            roomId,
            userId,
            username: ws.username,
            type: "chat",
            content: cleanMessage,
            sentAt: outbound.payload.sent_at,
          });
        } catch (e) {
          console.error("Failed to save message:", e);
        }
        break;
      }

      case "image": {
        const { roomId, data: imageData } = data;
        const room = rooms.get(roomId);
        if (!room || !room.userIds.has(userId)) break;

        const messageId = uuidv4();

        const outbound = {
          type: "image",
          payload: {
            id: messageId,
            username: ws.username,
            image: imageData,
            user_id: userId,
            sent_at: Date.now(),
          },
        };

        // Preserve optimistic display for clients from earlier deployments.
        broadcastToRoom(roomId, userId, outbound);
        if (data.clientId) sendJson(ws, {
          ...outbound, payload: { ...outbound.payload, clientId: data.clientId },
        });

        // Persist to SQLite
        try {
          saveMessage.run({
            id: messageId,
            roomId,
            userId,
            username: ws.username,
            type: "image",
            content: imageData,
            sentAt: outbound.payload.sent_at,
          });
        } catch (e) {
          console.error("Failed to save image message:", e);
        }
        break;
      }

      case "callSignal": {
        const { roomId, targetId, callId, signal } = data;
        const sender = clients.get(userId);
        const target = clients.get(targetId);
        if (targetId === userId || sender.currentRoomId !== roomId ||
            target?.currentRoomId !== roomId || target.ws.readyState !== target.ws.OPEN) {
          sendError(ws, "CALL_UNAVAILABLE", "That participant is unavailable.");
          break;
        }
        sendJson(target.ws, {
          type: "callSignal",
          payload: { roomId, callId, fromId: userId, username: sender.username, signal },
        });
        break;
      }

      case "typing": {
        const { roomId } = data;
        const room = rooms.get(roomId);
        if (!room || !room.userIds.has(userId)) break;

        broadcastToRoom(roomId, userId, {
          type: "typing",
          payload: {
            username: ws.username,
            user_id: userId,
          },
        });
        break;
      }
    }
  });

  ws.on("close", () => {
    console.log(`Client disconnected: ${userId}`);
    clearInterval(ws.rateLimitTimer);
    removeFromAllRooms(userId);
    clients.delete(userId);
  });
});

// ── Graceful shutdown ─────────────────────────────────────
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down...");
  clearInterval(heartbeat);
  wss.clients.forEach((ws) => ws.close(1001, "Server shutting down"));
  server.close(() => process.exit(0));
});

// ── Start ─────────────────────────────────────────────────
server.listen(PORT, () =>
  console.log(`WebSocket Server running on port ${PORT}`)
);
