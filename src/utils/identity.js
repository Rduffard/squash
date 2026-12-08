const legacy = import.meta.env.VITE_API_BASE_URL || "http://localhost:3001";
export const replacement = import.meta.env.VITE_CROSSWORLD_IDENTITY_AUTHORITY === "replacement";
export const identityOrigin = replacement ? "https://account.crossworldcreative.com" : legacy;
export const sessionStorageKey = replacement ? "cw_auth_replacement" : "cw_auth";
