let apiBase = null;
let cachedUser = null;

// Asks our Web App where the Function App lives (the API_BASE setting).
async function getApiBase() {
  if (apiBase) return apiBase;
  const config = await (await fetch("/config")).json();
  apiBase = (config.apiBase || "").replace(/\/+$/, "");
  if (!apiBase) {
    throw new Error("API_BASE is not set in the Web App's environment variables.");
  }
  return apiBase;
}

// Returns { userId, name }. On your laptop there's no login, so it uses a test user.
export async function getUser() {
  if (cachedUser) return cachedUser;
  try {
    const data = await (await fetch("/.auth/me")).json();
    const me = data[0];
    cachedUser = { userId: me.user_id, name: me.user_id };
  } catch {
    cachedUser = { userId: "local-test-user", name: "Local tester" };
  }
  return cachedUser;
}

// Calls our backend. Example: api("/applications")
// or api("/applications/5", { method: "PATCH", body: JSON.stringify({ status: "Applied" }) })
export async function api(path, options = {}) {
  const base = await getApiBase();
  const user = await getUser();
  const headers = { ...(options.headers || {}) };

  // File uploads (FormData) set their own Content-Type.
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  headers["x-user-id"] = user.userId;

  const res = await fetch(base + path, { ...options, headers });
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${await res.text()}`);
  }
  return res.status === 204 ? null : res.json();
}

// Puts the signed-in user's name in any element with id="user-name".
export async function showUserName() {
  const user = await getUser();
  const el = document.getElementById("user-name");
  if (el) el.textContent = user.name;
}
