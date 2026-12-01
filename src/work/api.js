export function workApi(base, token) {
  return async (path, { method = "GET", body, signal, download = false } = {}) => {
    const multipart = body instanceof FormData;
    const response = await fetch(base + path, {
      method,
      signal,
      credentials: "omit",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
      },
      body: body && !multipart ? JSON.stringify(body) : body,
    });
    if (response.ok && download) return response.blob();
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw Object.assign(new Error(result?.message || "Request failed (" + response.status + ")"), {
        status: response.status,
      });
    }
    return result;
  };
}
