# Frontend agent notes

This frontend is a plain React 19 single-page app built with Vite (no Next.js), written in JavaScript/JSX (no TypeScript).

- Entry: `index.html` → `src/main.jsx` → `src/App.jsx` (React Router routes).
- Pages live in `src/pages/`, shared UI in `src/components/`.
- Env vars must be prefixed with `VITE_` and are read via `import.meta.env`.
- There is no frontend server: anything needing secrets (API keys) belongs in the FastAPI backend.
