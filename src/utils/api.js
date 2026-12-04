// src/utils/api.js
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";

function getToken() {
  const raw = localStorage.getItem("cw_auth");
  if (!raw) return null;

  try {
    return JSON.parse(raw)?.token;
  } catch {
    return null;
  }
}

async function request(path, { method = "GET", body } = {}) {
  const token = getToken();

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const message =
      data?.message ||
      data?.error ||
      `Request failed with status ${res.status}`;
    throw new Error(message);
  }

  return data;
}

/* -------------------------------------------------------------------------- */
/*                              SHARED SETTINGS                               */
/* -------------------------------------------------------------------------- */

export function getUserSettings() {
  return request("/auth/users/me/settings");
}

export function updateUserSettings(settings) {
  return request("/auth/users/me/settings", {
    method: "PATCH",
    body: settings,
  });
}
