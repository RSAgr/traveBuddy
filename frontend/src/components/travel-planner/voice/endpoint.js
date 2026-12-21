// The standalone launcher serves voice at the root. Hosted builds use the planner API.
export const voiceBase = !import.meta.env || import.meta.env.VITE_LOCAL_VOICE === "true"
    ? "" : (import.meta.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

export function voiceSocketUrl(base = voiceBase, page = location) {
    const url = new URL(base + "/voice/gemini", page.protocol + "//" + page.host);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.href;
}
