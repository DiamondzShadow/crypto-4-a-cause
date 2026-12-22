import { useState, useEffect, useCallback, createContext, useContext, ReactNode } from 'react';
import { api, type AppUser } from '@/lib/api';

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  isAdmin: boolean;
  signUp: (email: string, password: string, contactName: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  /** Sign in with a connected wallet (thirdweb), or with link, add it to the signed-in account. */
  walletAuth: (wallet: WalletSigner, link?: boolean) => Promise<{ error: Error | null }>;
}

/** The part of a thirdweb account this needs: its address and a way to sign a message. */
export type WalletSigner = { address: string; signMessage: (a: { message: string }) => Promise<string> };

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Signing out also disconnects the thirdweb wallet (registered by WalletSessionBridge inside the wallet provider), and
// marks the browser so a wallet thirdweb reconnects on its own doesn't sign the visitor back in. Choosing a wallet
// again (or signing in any other way) clears the mark.
let walletDisconnect: (() => unknown) | null = null;
export const registerWalletDisconnect = (f: (() => unknown) | null) => {
  walletDisconnect = f;
  return () => { if (walletDisconnect === f) walletDisconnect = null; };
};
const SIGNED_OUT = "c4c:signed-out";
const store = () => { try { return window.localStorage; } catch { return null; } };
export const walletAutoSignOff = () => store()?.getItem(SIGNED_OUT) === "1";
export const allowWalletAutoSign = () => store()?.removeItem(SIGNED_OUT);

/** Accounts from an older server may lack the newer fields. */
const norm = (u: AppUser | null): AppUser | null => (u ? { ...u, email: u.email ?? null, wallets: u.wallets ?? [], home: u.home ?? null } : null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  // The session is an httpOnly cookie; ask the server who it belongs to.
  useEffect(() => {
    api.me()
      .then(({ user }) => setUser(norm(user)))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const signUp = useCallback(async (email: string, password: string, contactName: string) => {
    try {
      setUser(norm((await api.signUp(email, password, contactName)).user));
      allowWalletAutoSign();
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      setUser(norm((await api.signIn(email, password)).user));
      allowWalletAutoSign();
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }, []);

  const walletAuth = useCallback(async (wallet: WalletSigner, link = false) => {
    try {
      const { nonce, message } = await api.walletMessage(wallet.address);
      const signature = await wallet.signMessage({ message });
      setUser(norm((await api.walletAuth({ address: wallet.address, nonce, signature, link })).user));
      allowWalletAutoSign();
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }, []);

  const signOut = useCallback(async () => {
    store()?.setItem(SIGNED_OUT, "1");
    await Promise.resolve(walletDisconnect?.()).catch(() => undefined);
    await api.signOut().catch(() => undefined);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, isAdmin: !!user?.roles.includes('admin'), signUp, signIn, signOut, walletAuth }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
