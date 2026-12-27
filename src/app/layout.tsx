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
      <body>
        <DarkModeProvider>
          <UserIdContextProvider>
            <RoomIdContextProvider>
              <EncryptionProvider>
                <AppBar />
                {children}
                <Analytics />
                <Toaster />
              </EncryptionProvider>
            </RoomIdContextProvider>
          </UserIdContextProvider>
        </DarkModeProvider>
      </body>
    </html>
  );
}
