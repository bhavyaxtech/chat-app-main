"use client";

import { createContext, useContext, useState, ReactNode, useCallback } from "react";

interface EncryptionContextType {
  roomKey: Uint8Array | null;
  setRoomKey: (key: Uint8Array | null) => void;
  generateKey: () => Uint8Array;
  keyToBase64: (key: Uint8Array) => string;
  base64ToKey: (b64: string) => Uint8Array;
  deriveKeyFromPassword: (password: string) => Promise<Uint8Array>;
}

const EncryptionContext = createContext<EncryptionContextType | null>(null);

export function EncryptionProvider({ children }: { children: ReactNode }) {
  const [roomKey, setRoomKey] = useState<Uint8Array | null>(null);

  const generateKey = useCallback((): Uint8Array => {
    const key = new Uint8Array(32);
    crypto.getRandomValues(key);
    return key;
  }, []);

  const keyToBase64 = useCallback((key: Uint8Array): string => {
    let binary = "";
    for (let i = 0; i < key.length; i++) {
      binary += String.fromCharCode(key[i]);
    }
    return btoa(binary);
  }, []);

  const base64ToKey = useCallback((b64: string): Uint8Array => {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }, []);

  const deriveKeyFromPassword = useCallback(async (password: string): Promise<Uint8Array> => {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return new Uint8Array(hashBuffer);
  }, []);

  return (
    <EncryptionContext.Provider
      value={{ roomKey, setRoomKey, generateKey, keyToBase64, base64ToKey, deriveKeyFromPassword }}
    >
      {children}
    </EncryptionContext.Provider>
  );
}

export function useEncryption() {
  const context = useContext(EncryptionContext);
  if (!context) {
    throw new Error("useEncryption must be used within EncryptionProvider");
  }
  return context;
}
