from contextlib import asynccontextmanager
from pathlib import Path
import os

from dotenv import load_dotenv

# Load configuration before importing modules that read it at import time.
# backend/.env wins; the repo-root .env fills in anything it does not set.
BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(BACKEND_DIR.parent / ".env")

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from gemini_preview import public_router  # noqa: E402
from routes.trip import router  # noqa: E402
from routes.price_api import router as price_router  # noqa: E402
from routes.places import router as places_router  # noqa: E402
from store.db import DATABASE  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Decide between PostgreSQL and in-memory storage up front so the choice is
    # logged at startup instead of on the first request.
    DATABASE.available()
    yield
    DATABASE.close()


def _allowed_origins():
    configured = os.getenv("CORS_ALLOW_ORIGINS")
    if configured:
        return [origin.strip() for origin in configured.split(",") if origin.strip()]
    return [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


app = FastAPI(title="TraveBuddy API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)
app.include_router(router)
app.include_router(places_router)
app.include_router(public_router)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "storage": DATABASE.mode,
        "storage_note": DATABASE.fallback_reason,
        "mock_travel_data": os.getenv("MOCK_TRAVEL_DATA_ENABLED", "true").lower() == "true",
        "paid_price_api": bool(os.getenv("PRICE_API_URL")),
    }


# Start separately with `uvicorn main:price_api --port 4021`: this makes the
# agent cross an HTTP x402 boundary rather than bypassing it in-process.
price_api = FastAPI(title="TraveBuddy Paid Price API")
price_api.include_router(price_router)
try:
    from services.x402_algorand import configure_price_payment

    configure_price_payment(price_api)
except Exception as exc:  # optional add-on; never block the main API
    print(f"[x402] Paid price API middleware not enabled: {exc}")
