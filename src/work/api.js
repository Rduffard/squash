export function workApi(base, token) {
  return async (path, { method = "GET", body, signal, download = false, operationId } = {}) => {
    const multipart = body instanceof FormData;
    if (operationId) {
      const timeout = AbortSignal.timeout(30000);
      signal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    }
    const response = await fetch(base + path, {
      method,
      signal,
      credentials: "omit",
      cache: "no-store",
      headers: {
        ...(operationId ? { "Idempotency-Key": operationId } : {}),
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
