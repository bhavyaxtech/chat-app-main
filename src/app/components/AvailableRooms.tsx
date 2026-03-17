"use client";
import React, { useState } from "react";
import type { Room } from "../page";
import { toast } from "sonner";
import { UsersRoundIcon, Lock } from "lucide-react";
import { WebSocketMessage } from "../hooks/useWebSocket";
import { useEncryption } from "../context/EncryptionContext";

async function hashPassword(pw: string): Promise<string> {
    const buf = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(pw)
    );
    return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

export default function AvailableRooms({
    rooms,
    sendMessage,
}: Readonly<{ rooms: Room[]; sendMessage: (msg: WebSocketMessage) => void }>) {
    const [username, setUsername] = useState("");
    const [passwords, setPasswords] = useState<Record<string, string>>({});
    const { roomKey, setRoomKey, deriveKeyFromPassword } = useEncryption();

    const handleJoinRoom = async (room: Room) => {
        if (!room.id) {
            return toast.error("Room Code required");
        }
        if (!username) {
            return toast.error("Username required");
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const payload: Record<string, any> = {
            username,
            roomId: room.id,
        };

        if (room.isProtected) {
            const pw = passwords[room.id];
            if (!pw) {
                return toast.error("This room requires a password");
            }
            payload.password = await hashPassword(pw);

            // Derive E2EE key from password if not already set
            if (!roomKey) {
                const derivedKey = await deriveKeyFromPassword(pw);
                setRoomKey(derivedKey);
            }
        }

        sendMessage({ type: "join", payload });
    };

    return (
        <div className="w-full flex flex-wrap justify-center gap-4 pb-5 px-40 max-sm:px-4">
            {rooms ? (
                rooms.map((room: Room) => (
                    <article
                        className="w-[40vw] max-sm:w-full bg-white dark:bg-zinc-950 rounded-2xl border border-gray-200 dark:border-zinc-800 shadow-sm"
                        key={room.id}
                    >
                        <div className="p-6 space-y-4">
                            <header className="flex justify-between items-center text-gray-700 dark:text-gray-300">
                                <div className="flex items-center gap-2">
                                    <h2 className="text-[15px] font-normal">Room Code</h2>
                                    {room.isProtected && (
                                        <Lock className="h-3.5 w-3.5 text-amber-500" />
                                    )}
                                </div>
                                <div className="flex items-center justify-center gap-2">
                                    <span>
                                        <UsersRoundIcon className="h-4 w-4" />
                                    </span>
                                    <span className="text-[15px]">
                                        {room.users.length} active user
                                        {room.users.length !== 1 ? "s" : ""}
                                    </span>
                                </div>
                            </header>

                            <main className="space-y-4">
                                <div
                                    className="font-mono text-2xl tracking-wider font-bold bg-gray-50 dark:bg-[#000000] border border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-white rounded-xl p-3 text-center"
                                    aria-label={`Room code: ${room.id}`}
                                >
                                    {room.id}
                                </div>
                            </main>

                            <footer>
                                <input
                                    type="text"
                                    placeholder="Username"
                                    onChange={(e) => setUsername(e.target.value)}
                                    className="w-full h-11 px-4 text-[15px] rounded-xl mb-3 border border-gray-300 dark:border-zinc-800 bg-transparent text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
                                />
                                {room.isProtected && (
                                    <input
                                        type="password"
                                        placeholder="Room Password"
                                        value={passwords[room.id] ?? ""}
                                        onChange={(e) =>
                                            setPasswords((prev) => ({
                                                ...prev,
                                                [room.id]: e.target.value,
                                            }))
                                        }
                                        className="w-full h-11 px-4 text-[15px] rounded-xl mb-3 border border-gray-300 dark:border-zinc-800 bg-transparent text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-all placeholder:text-gray-500"
                                    />
                                )}
                                <button
                                    className="w-full h-10 text-[15px] font-medium hover:bg-brand-700 text-white bg-brand-600 rounded-xl transition-all duration-300 focus:outline-none focus:ring-offset-2 active:scale-[0.98] shadow-md shadow-brand-500/20"
                                    onClick={() => handleJoinRoom(room)}
                                >
                                    Join Room
                                </button>
                            </footer>
                        </div>
                    </article>
                ))
            ) : (
                <span>No Room Available</span>
            )}
        </div>
    );
}