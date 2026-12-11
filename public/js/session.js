const TOKEN_KEY = "event_ticketing_token";

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setSession(auth) {
  sessionStorage.setItem(TOKEN_KEY, auth.token);
  sessionStorage.setItem("event_ticketing_user", JSON.stringify(auth.user));
}

export function getSessionUser() {
  const stored = sessionStorage.getItem("event_ticketing_user");
  if (!stored) return null;
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem("event_ticketing_user");
}
