import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { avinnaApi } from '../lib/api-client.ts';
import type { UserProfile } from '../shared/types.ts';

interface AuthContextValue {
  user: UserProfile;
  setUser: (user: UserProfile) => void;
  refreshProfile: () => Promise<void>;
}

const DEFAULT_STUDIO_USER: UserProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'studio@avinna.local',
  displayName: 'AVINNA Studio',
  avatarUrl: null,
  role: 'admin',
  preferences: {
    defaultAspectRatio: '1:1',
    defaultResolution: '1024x1024',
    autoEnhancePrompts: false,
  },
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile>(DEFAULT_STUDIO_USER);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await avinnaApi.me();
      if (res.user) setUser(res.user);
    } catch {
      // Keep default workspace profile if initial profile sync fails
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  return (
    <AuthContext.Provider value={{ user, setUser, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider.');
  return ctx;
}

