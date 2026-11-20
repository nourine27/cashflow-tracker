const AUTH_KEY = 'cashflow_auth';
const CREDENTIALS_KEY = 'cashflow_credentials';

export interface AuthState {
  isLoggedIn: boolean;
  username: string;
  loginTime: number;
}

export interface Credentials {
  username: string;
  password: string;
}

const DEFAULT_CREDENTIALS: Credentials = {
  username: 'Nourine',
  password: 'cashflow123',
};

export function getCredentials(): Credentials {
  try {
    const stored = localStorage.getItem(CREDENTIALS_KEY);
    if (stored) {
      const creds = JSON.parse(stored);
      if (creds.username && creds.password) {
        return creds;
      }
    }
  } catch (e) {
    console.error('Failed to load credentials:', e);
  }
  const fresh = { ...DEFAULT_CREDENTIALS };
  try { localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(fresh)); } catch {}
  return fresh;
}

export function setCredentials(username: string, password: string): void {
  try {
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify({ username, password }));
  } catch (e) {
    console.error('Failed to save credentials:', e);
  }
}

export function getAuthState(): AuthState {
  try {
    const stored = localStorage.getItem(AUTH_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) {
    console.error('Failed to load auth state:', e);
  }
  return { isLoggedIn: false, username: '', loginTime: 0 };
}

export function setAuthState(state: AuthState): void {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Failed to save auth state:', e);
  }
}

/**
 * Validates credentials directly against the backend API before allowing dashboard entry.
 * Overwrites any stale cached credentials cleanly upon successful authentication.
 */
export async function verifyAndLogin(
  username: string,
  password: string
): Promise<{ success: boolean; error?: string }> {
  const cleanUser = username.trim();
  const cleanPass = password.trim();

  if (!cleanUser || !cleanPass) {
    return { success: false, error: 'Please enter username and password' };
  }

  try {
    // 1. Check dedicated auth endpoint first
    let res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUser, password: cleanPass })
    });

    // 2. Fallback to /api/data if /api/auth returns 404 (e.g. older deployment transition)
    if (res.status === 404) {
      res = await fetch('/api/data?t=' + Date.now(), {
        method: 'GET',
        headers: { 'Authorization': 'Bearer ' + cleanPass }
      });
    }

    if (res.ok) {
      // Overwrite cached credentials with the verified token
      setCredentials(cleanUser, cleanPass);
      setAuthState({ isLoggedIn: true, username: cleanUser, loginTime: Date.now() });
      return { success: true };
    }

    if (res.status === 401) {
      return { success: false, error: 'Invalid username or password' };
    }

    return { success: false, error: `Authentication failed (Server error: ${res.status})` };
  } catch {
    // If browser is offline, check cached credentials
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineCreds = getCredentials();
      if (
        cleanUser.toLowerCase() === offlineCreds.username.toLowerCase() &&
        cleanPass === offlineCreds.password
      ) {
        setAuthState({ isLoggedIn: true, username: cleanUser, loginTime: Date.now() });
        return { success: true };
      }
    }
    return {
      success: false,
      error: 'Cannot connect to server. Please check your internet connection.'
    };
  }
}

export function login(username: string, password: string): boolean {
  const creds = getCredentials();
  if (username.trim().toLowerCase() === creds.username.toLowerCase() && password === creds.password) {
    setAuthState({ isLoggedIn: true, username, loginTime: Date.now() });
    return true;
  }
  return false;
}

export function logout(clearCredentials = false): void {
  setAuthState({ isLoggedIn: false, username: '', loginTime: 0 });
  if (clearCredentials) {
    try {
      localStorage.removeItem(CREDENTIALS_KEY);
    } catch {}
  }
}

export function isAuthenticated(): boolean {
  const state = getAuthState();
  return state.isLoggedIn;
}

export async function changePasswordAsync(
  oldPassword: string,
  newUsername: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const cleanOld = oldPassword.trim();
  const cleanNew = newPassword.trim();
  const cleanUser = newUsername.trim() || 'Nourine';

  const verifyOld = await verifyAndLogin(cleanUser, cleanOld);
  if (!verifyOld.success) {
    return { success: false, error: 'Current password is incorrect' };
  }

  setCredentials(cleanUser, cleanNew);
  setAuthState({ isLoggedIn: true, username: cleanUser, loginTime: Date.now() });
  return { success: true };
}

export function changePassword(oldPassword: string, newUsername: string, newPassword: string): boolean {
  const creds = getCredentials();
  if (oldPassword !== creds.password) return false;
  setCredentials(newUsername, newPassword);
  setAuthState({ isLoggedIn: true, username: newUsername, loginTime: Date.now() });
  return true;
}
