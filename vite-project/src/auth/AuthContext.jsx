import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import * as api from "../lib/api.js";
import { AuthContext } from "./AuthContext.js";

const TOKEN_KEY = "event_ticketing_token";

function clearStoredSession() {
  sessionStorage.removeItem(TOKEN_KEY);
}

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [status, setStatus] = useState(
    sessionStorage.getItem(TOKEN_KEY) ? "loading" : "signed-out",
  );
  const [authError, setAuthError] = useState(null);

  const refresh = useCallback(async () => {
    if (!sessionStorage.getItem(TOKEN_KEY)) {
      setProfile(null);
      setAuthError(null);
      setStatus("signed-out");
      return null;
    }

    setStatus("loading");
    try {
      const currentProfile = await api.getCurrentUser();
      setProfile(currentProfile);
      setAuthError(null);
      setStatus("signed-in");
      return currentProfile;
    } catch (error) {
      if (error.status === 401) {
        clearStoredSession();
        setProfile(null);
        setAuthError(null);
        setStatus("signed-out");
      } else {
        setAuthError(error.message);
        setStatus("error");
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!sessionStorage.getItem(TOKEN_KEY)) return undefined;
    api.getCurrentUser().then(
      (currentProfile) => {
        if (!active) return;
        setProfile(currentProfile);
        setAuthError(null);
        setStatus("signed-in");
      },
      (error) => {
        if (!active) return;
        if (error.status === 401) {
          clearStoredSession();
          setProfile(null);
          setAuthError(null);
          setStatus("signed-out");
          return;
        }
        setAuthError(error.message);
        setStatus("error");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const establishSession = useCallback(async (result) => {
    sessionStorage.setItem(TOKEN_KEY, result.token);
    try {
      return await refresh();
    } catch (error) {
      clearStoredSession();
      setProfile(null);
      setAuthError(error.message);
      setStatus("signed-out");
      throw error;
    }
  }, [refresh]);

  const signUp = useCallback(async (input) => {
    const result = await api.signup(input);
    return establishSession(result);
  }, [establishSession]);

  const signIn = useCallback(async (input) => {
    const result = await api.login(input);
    return establishSession(result);
  }, [establishSession]);

  const signOut = useCallback(async () => {
    try {
      if (sessionStorage.getItem(TOKEN_KEY)) await api.logout();
    } finally {
      clearStoredSession();
      setProfile(null);
      setAuthError(null);
      setStatus("signed-out");
    }
  }, []);

  const switchContext = useCallback(async (context) => {
    await api.changeActiveContext(context);
    return refresh();
  }, [refresh]);

  const acceptInvitation = useCallback(async (token) => {
    const invitation = await api.acceptInvite(token);
    await refresh();
    return invitation;
  }, [refresh]);

  const value = useMemo(() => ({
    user: profile?.user ?? null,
    session: profile?.session ?? null,
    workspaces: profile?.workspaces ?? [],
    status,
    error: authError,
    refresh,
    signUp,
    signIn,
    signOut,
    switchContext,
    acceptInvitation,
  }), [
    profile,
    status,
    authError,
    refresh,
    signUp,
    signIn,
    signOut,
    switchContext,
    acceptInvitation,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
