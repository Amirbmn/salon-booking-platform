import { useEffect, useState } from "react";
import type { Session, User } from "./types";
import { TOKEN_KEY } from "./api/client";

const REGISTERED_USERS_KEY = "salon.registered_users";
const listeners = new Set<() => void>();

export interface StoredCredentialUser {
  username: string;
  password: string;
  user: User;
}

export function readSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  if (typeof window !== "undefined") {
    if (s) localStorage.setItem(TOKEN_KEY, JSON.stringify(s));
    else localStorage.removeItem(TOKEN_KEY);
  }
  listeners.forEach((l) => l());
}

export function readRegisteredUsers(): StoredCredentialUser[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(REGISTERED_USERS_KEY);
    return raw ? (JSON.parse(raw) as StoredCredentialUser[]) : [];
  } catch {
    return [];
  }
}

export function saveRegisteredUser(entry: StoredCredentialUser) {
  if (typeof window === "undefined") return;
  const list = readRegisteredUsers();
  const next = list.filter((u) => u.username.toLowerCase() !== entry.username.toLowerCase());
  next.push(entry);
  localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(next));
}

/** Session is read after hydration only; `ready` is false during SSR and first paint. */
export function useSession() {
  const [state, setState] = useState<{ ready: boolean; session: Session | null }>({
    ready: false,
    session: null,
  });
  useEffect(() => {
    const sync = () => setState({ ready: true, session: readSession() });
    sync();
    listeners.add(sync);
    return () => void listeners.delete(sync);
  }, []);
  return state;
}
