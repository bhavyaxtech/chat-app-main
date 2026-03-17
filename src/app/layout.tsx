import type { Metadata } from "next";
import "./globals.css";
import RoomIdContextProvider from "./context/RoomIdContext";
import { Toaster } from 'sonner'
import DarkModeProvider from "./context/DarkModeContext";
import AppBar from "./components/AppBar";
import { Analytics } from "@vercel/analytics/react"
import UserIdContextProvider from "./context/UserIdContext";
import { EncryptionProvider } from "./context/EncryptionContext";

export const metadata: Metadata = {
  title: "anon-chat",
  description: "Anonymous room chat application",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <DarkModeProvider>
        <UserIdContextProvider>
          <RoomIdContextProvider>
            <EncryptionProvider>
              <body className="bg-white dark:bg-[#0a0a0a] text-gray-900 dark:text-gray-100 transition-colors duration-300 antialiased min-h-screen">
                <AppBar />
                {children}
                <Analytics />
                <Toaster />
              </body>
            </EncryptionProvider>
          </RoomIdContextProvider>
        </UserIdContextProvider>
      </DarkModeProvider>
    </html>
  );
}
