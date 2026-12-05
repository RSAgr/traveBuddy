// FastAPI is started on IPv4 loopback. Using the explicit address avoids
// Windows resolving `localhost` to IPv6 and dropping the request.
export const backendUrl = import.meta.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8000";
