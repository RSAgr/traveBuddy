# TraveBuddy frontend

Plain React 19 single-page app written in JavaScript (JSX), built with Vite and styled with Tailwind CSS v4.

## Run

```bash
npm install
npm run dev        # http://127.0.0.1:3000
```

The FastAPI backend must be running at `http://127.0.0.1:8000`
(override with `VITE_BACKEND_URL` in `.env.local`, see `.env.local.example`).

Other scripts: `npm run build` (production build into `dist/`),
`npm run preview` (serve the build), `npm run lint`.

## Layout

| Path | Purpose |
| --- | --- |
| `index.html` | HTML shell; Vite injects the app into `#root` |
| `src/main.jsx` | Entry point: mounts React with the router |
| `src/App.jsx` | Routes (`/travel-planner`, `/travel-planner/details`) |
| `src/pages/` | One component per screen |
| `src/components/travel-planner/` | Wizard, result sections, shared state and types |
| `src/lib/config.js` | Backend URL |
| `src/index.css` | Tailwind import and global theme |
| `vite.config.js` | Dev server (port 3000), React + Tailwind plugins, `@/` alias |
| `jsconfig.json` | Lets VS Code understand the `@/` import alias |
