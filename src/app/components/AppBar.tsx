"use client";

import { MessagesSquare, Moon, Sun } from "lucide-react";
import { useDarkMode } from "../hooks/useDarkMode";

export default function AppBar() {
  const { isDarkMode, toggleDarkMode } = useDarkMode();
  return <header className="app-bar">
    <div className="app-brand"><MessagesSquare size={20} /><span>anon-chat</span></div>
    <button type="button" className="icon-button" onClick={toggleDarkMode} title="Toggle theme" aria-label={isDarkMode ? "Use light theme" : "Use dark theme"}>
      {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  </header>;
}
