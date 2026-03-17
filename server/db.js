import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new Database(path.join(__dirname, "chat.db"));

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('chat', 'image')),
    content TEXT NOT NULL,
    sent_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_room ON messages(room_id, sent_at);
`);

export const saveMessage = db.prepare(
  `INSERT INTO messages (id, room_id, user_id, username, type, content, sent_at)
   VALUES (@id, @roomId, @userId, @username, @type, @content, @sentAt)`
);

export const getHistory = db.prepare(
  `SELECT * FROM messages WHERE room_id = ? ORDER BY sent_at DESC LIMIT 50`
);

export default db;
