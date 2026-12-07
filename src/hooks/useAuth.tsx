import { useState, useEffect, useCallback, createContext, useContext, ReactNode } from 'react';
import { api, type AppUser } from '@/lib/api';

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  isAdmin: boolean;
  signUp: (email: string, password: string, contactName: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  // The session is an httpOnly cookie; ask the server who it belongs to.
  useEffect(() => {
    api.me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const signUp = useCallback(async (email: string, password: string, contactName: string) => {
    try {
      setUser((await api.signUp(email, password, contactName)).user);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      setUser((await api.signIn(email, password)).user);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.signOut().catch(() => undefined);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, isAdmin: !!user?.roles.includes('admin'), signUp, signIn, signOut }}>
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
