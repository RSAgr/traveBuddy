"""Run the prebuilt voice preview on this computer with the sample catalog."""
import os
from pathlib import Path
import sys
import threading
import webbrowser

root = Path(__file__).resolve().parent
backend = root / "backend"
dist = root / "frontend" / "dist"
os.chdir(backend)
sys.path.insert(0, str(backend))
os.environ.setdefault("GEMINI_VOICE_KEY", os.environ.get("GEMINI_API_KEY", ""))
os.environ.update(
    MOCK_TRAVEL_DATA_ENABLED="true", PRICE_API_URL="", GEMINI_API_KEY="",
    GOOGLE_MAPS_API_KEY="", DATABASE_URL="", DATABASE_REQUIRED="false",
    KAFKA_ENABLED="false", X402_PRICE_API_ENABLED="false", LOKY_MAX_CPU_COUNT="2",
    PYTHON_DOTENV_DISABLED="1", USER_PRIVATE_KEY="", USER_MNEMONIC="", USER_ADDRESS="",
    X402_AGENT_PRIVATE_KEY="", X402_AGENT_MNEMONIC="", ALGOD_TOKEN="",
)
import uvicorn
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from main import app as api, lifespan

preview = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
from gemini_preview import HOST, router
preview.include_router(router)

@preview.get("/voice/config")
async def voice_config():
    return {"gemini": True, "enabled": False}
preview.mount("/api", api)

@preview.get("/travel-planner")
@preview.get("/travel-planner/details")
async def planner():
    return FileResponse(dist / "index.html")

preview.mount("/", StaticFiles(directory=dist, html=True), name="frontend")

if __name__ == "__main__":
    url = "http://" + HOST + "/"
    server = uvicorn.Server(uvicorn.Config(preview, host="127.0.0.1", port=18348, access_log=False, ws_max_size=16384))
    def open_when_ready():
        import time
        for _ in range(120):
            if server.started:
                webbrowser.open(url)
                return
            time.sleep(.1)
    if "--open" in sys.argv:
        threading.Thread(target=open_when_ready, daemon=True).start()
    print("TraveBuddy voice preview at " + url + "   Press Ctrl+C to stop.")
    server.run()
