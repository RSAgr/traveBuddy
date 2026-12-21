# Planning trips with Gemini Live

## Hosted demo

Set `GEMINI_VOICE_KEY` on the **API service** in Render and redeploy that service. Leave it unset to disable hosted voice. Keep keys out of frontend variables and Git. The existing text planner uses separate configuration. The public endpoint only advertises voice when this dedicated key is set.

The default allowed browser origin is `https://travebuddy-34rq.onrender.com`. For a different HTTPS frontend, set `TRAVEBUDDY_VOICE_ORIGIN` and include it in `CORS_ALLOW_ORIGINS`. The frontend uses the planner API base for both the configuration request and the secure WebSocket. The Docker build proxies both through `/api`.

This is a public sample app. Anyone can consume the configured provider quota. Set spending and usage limits with the provider before enabling voice. The single API worker allows one connection at a time, eight starts per minute and thirty per hour. A conversation and its result playback count separately. Restarting the worker resets these limits. Origin checks do not authenticate users. Add authentication and shared per-user limits before scaling beyond a demo.

## Local setup on Windows

Install Python 3.12 and Node.js 22. From the repository root, run the following in PowerShell.

```powershell
python -m venv backend/venv
backend/venv/Scripts/python.exe -m pip install -r backend/requirements-core.txt
Set-Location frontend
npm install
$env:VITE_BACKEND_URL = "/api"
$env:VITE_LOCAL_VOICE = "true"
npm run build
Set-Location ..
```

Set `GEMINI_API_KEY` in the private `backend/.env`, then run **Start Conversation.cmd** or `backend/venv/Scripts/python.exe local_conversation.py --open`. Open [the local planner](http://127.0.0.1:18348/) in Chrome. Keep this tab active while speaking.

1. Choose **Start hands-free with Gemini Live** and allow microphone access. The input meter shows when the microphone picks up sound.
2. Say “From Ranchi to Puri tomorrow for two days”. After each question try “one adult”, “twenty-five thousand rupees”, then “flight only”.
3. After the readback, say “change budget to twenty thousand” to correct it. Say “plan my trip” to run the sample search. Hands-free trips use **Book early**.
4. The conversation closes and the dashboard shows **Mic off**. You can switch tabs while the planner searches. Keep the preview tab open and audio enabled to hear the result. **Mute result** silences the announcement. **Play result** reads it again with the mic off.
5. Try a budget of 500 on a fresh trip. After the over-budget reply, type “budget 25000” or select **Resume voice**, say “budget twenty-five thousand”, then “apply budget” when asked. The mic switches off again.

Say “stop” during a listening turn to close the call. **End conversation**, Escape or switching tabs while the mic is active will also stop the call. During a search, **Dismiss** cancels the voice notification and leaves the search running. Closing or reloading the page ends voice notifications. No tickets or payments are involved.

You can also use the trip form and type follow-up messages without a microphone or Gemini key.

## Gemini Live

Choose **Start hands-free with Gemini Live** to start a streaming voice session. The browser requests the microphone only after the provider accepts the connection. Speak naturally, pause for the reply, and interrupt to make corrections. Use the exact phrase “plan my trip” after reviewing the draft. For a revised budget, say “apply budget” after checking the new amount.

The launcher checks the preview’s backend/.env and then its root .env for GEMINI_API_KEY. You can also set TRAVEBUDDY_ENV_FILE to the path of a private environment file before launching. The server reads it on every connection. When Google flags a key as leaked, [replace the key in Google AI Studio](https://aistudio.google.com/api-keys), update the private environment file and start a new call. No frontend rebuild is needed. Keep credentials out of chat, tracked files and client-side variables.

The default model is gemini-live-1. Set TRAVEBUDDY_GEMINI_MODEL before launch to select a compatible BidiGenerateContent audio model if the default is unavailable for your project. The free tier has usage limits. Usage can be billable on a paid project. Google receives audio, trip details and relevant sample results. Use fictional information. This preview limits streaming to one call at a time and ends the connection after three minutes. If authorization fails or the quota runs out, close the call and use the trip form.

## Architecture

```mermaid
flowchart TD
    UI[React conversation] <-->|AudioWorklet and WebSocket| S[FastAPI voice bridge]
    S <-->|Secure WebSocket| G[Gemini Live]
    UI <-->|Draft fields and confirmations| D[Trip validation]
    D -->|Confirmed search or budget| P[Existing planner and chat]
    P <-->|Create, status and message| API[FastAPI and LangGraph]
    P -->|Sample itinerary| UI
```

The browser sends 16 kHz mono PCM to the bridge and plays the 24 kHz response. Interruptions discard queued audio. When the trip is submitted, the app stops the microphone tracks and closes the live connection. Once a result is ready, a new playback-only connection sends the result text to Gemini and plays its response. The microphone stays off. The Gemini key stays on the backend. The model has a single draft-editing tool. The app handles spoken confirmations, and the existing planner supplies sample prices. The app saves submitted session text in browser storage and does not save audio.

## Developer checks

From frontend run npm run lint and node --test tests/*.test.js. From backend run python -m pytest. Use the local build settings above only for the standalone launcher.

[Gemini Live API](https://aistudio.google.com/docs/live-api) · [API key management](https://aistudio.google.com/docs/api-key) · [Pricing](https://aistudio.google.com/docs/pricing#gemini-live-1)
