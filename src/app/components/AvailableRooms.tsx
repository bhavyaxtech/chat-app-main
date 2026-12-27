import { ArrowUpRight, Lock, Users } from "lucide-react";
import type { Room } from "../page";

export default function AvailableRooms({ rooms, onSelect }: { rooms: Room[]; onSelect: (room: Room) => void }) {
  return <section className="available">
    <h2>Active rooms</h2>
    {rooms.length ? <ul>
      {rooms.map(room => <li key={room.id}>
        <button type="button" onClick={() => onSelect(room)}>
          <span>{room.isProtected && <Lock size={14} />}Room {room.id.slice(0, 8)}</span>
          <span><Users size={16} /> {room.users.length} <ArrowUpRight size={16} /></span>
        </button>
      </li>)}
    </ul> : <p>No active rooms. Create one to start chatting.</p>}
  </section>;
}
