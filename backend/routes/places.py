"""Google Places autocomplete proxy.

Moved here from the old Next.js API route so the Google API key stays on the
server. The React app calls POST /places/autocomplete with {"input": "..."}.
"""

import asyncio
import json
import logging
import os
import re
import time
import urllib.parse
import urllib.request

from dotenv import load_dotenv
from fastapi import APIRouter
from pydantic import BaseModel

load_dotenv()

logger = logging.getLogger(__name__)
router = APIRouter()

GOOGLE_AUTOCOMPLETE_URL = "https://maps.googleapis.com/maps/api/place/autocomplete/json"
CACHE_TTL_SECONDS = 60 * 60

LOCAL_PLACE_SUGGESTIONS = [
    "Ranchi, Jharkhand, India",
    "Puri, Odisha, India",
    "Bhubaneswar, Odisha, India",
    "Cuttack, Odisha, India",
    "Kolkata, West Bengal, India",
    "Jamshedpur, Jharkhand, India",
    "Patna, Bihar, India",
    "Varanasi, Uttar Pradesh, India",
    "New Delhi, Delhi, India",
    "Mumbai, Maharashtra, India",
    "Bengaluru, Karnataka, India",
    "Hyderabad, Telangana, India",
]

# Small in-process cache: input -> (expires_at, payload)
_cache: dict[str, tuple[float, dict]] = {}


class AutocompleteRequest(BaseModel):
    input: str | None = None


def _local_predictions(text: str) -> list[dict]:
    needle = text.strip().lower()
    matches = [p for p in LOCAL_PLACE_SUGGESTIONS if needle in p.lower()][:6]
    return [
        {
            "description": place,
            "place_id": f"local-{re.sub(r'[^a-z0-9]+', '-', place.lower())}-{i}",
        }
        for i, place in enumerate(matches)
    ]


def _cache_get(key: str) -> dict | None:
    hit = _cache.get(key)
    if not hit:
        return None
    expires_at, payload = hit
    if expires_at < time.time():
        _cache.pop(key, None)
        return None
    return payload


def _cache_set(key: str, payload: dict) -> None:
    _cache[key] = (time.time() + CACHE_TTL_SECONDS, payload)


def _fetch_google(text: str, api_key: str) -> dict:
    query = urllib.parse.urlencode({"input": text, "key": api_key})
    with urllib.request.urlopen(f"{GOOGLE_AUTOCOMPLETE_URL}?{query}", timeout=10) as res:
        return json.loads(res.read().decode("utf-8"))


@router.post("/places/autocomplete")
async def places_autocomplete(body: AutocompleteRequest):
    text = (body.input or "").strip()
    if len(text) < 2:
        return {"predictions": []}

    cache_key = text.lower()
    cached = _cache_get(cache_key)
    if cached:
        return cached

    api_key = os.getenv("GOOGLE_MAPS_API_KEY")
    if not api_key:
        payload = {"predictions": _local_predictions(text)}
        _cache_set(cache_key, payload)
        return {**payload, "source": "local"}

    try:
        data = await asyncio.to_thread(_fetch_google, text, api_key)
    except Exception as e:  # network error, timeout, bad JSON
        logger.error("[Places Autocomplete] Fetch failed: %s", e)
        return {
            "predictions": _local_predictions(text),
            "source": "local",
            "warning": f"Google Places fetch failed: {e}",
        }

    if data.get("status") not in ("OK", "ZERO_RESULTS"):
        logger.error("[Places Autocomplete] Google API error: %s", data)
        return {
            "predictions": _local_predictions(text),
            "source": "local",
            "warning": f"Google Places unavailable: {data.get('status')}",
        }

    payload = {
        "predictions": [
            {"description": p["description"], "place_id": p["place_id"]}
            for p in data.get("predictions", [])
        ]
    }
    _cache_set(cache_key, payload)
    return payload
