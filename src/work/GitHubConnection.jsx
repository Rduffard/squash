import React, { useState } from "react";

export default function GitHubConnection({ api, onChanged, disabled = false }) {
  const [device, setDevice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const endpoint = "/squash/github";

  async function run(action) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <div className="wm-actions">
      <button type="button" disabled={disabled || busy || !!device} onClick={() => run(async () => {
        setDevice(await api(endpoint + "/device", { method: "POST" }));
      })}>Connect GitHub</button>
      <button type="button" disabled={disabled || busy} onClick={() => run(async () => {
        await api(endpoint + "/connection", { method: "DELETE" });
        setDevice(null);
        await onChanged(false);
      })}>Disconnect GitHub</button>
    </div>
    {device && <div>
      <p>Enter <strong>{device.code}</strong> at <a href={device.verificationUrl} target="_blank" rel="noreferrer">GitHub device authorization</a>.</p>
      <button type="button" disabled={disabled || busy} onClick={() => run(async () => {
        try {
          const result = await api(endpoint + "/device/poll", { method: "POST" });
          if (result.status === "pending") {
            setMessage("GitHub is waiting for authorization. Try again in a few seconds.");
            return;
          }
        } catch (failure) {
          if ([403, 404, 409].includes(failure.status)) setDevice(null);
          throw failure;
        }
        setDevice(null);
        await onChanged(true);
      })}>Check authorization</button>
    </div>}
    {error && <p className="wm-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
