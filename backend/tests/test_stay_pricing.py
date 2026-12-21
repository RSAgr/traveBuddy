from datetime import datetime, timezone

from services.decision_engine import evaluate, WAIT
from services.price_snapshots import snapshot_for


BASE = {
    "deadline": int(datetime(2030, 1, 10, tzinfo=timezone.utc).timestamp()),
    "start_date": "2030-01-10", "end_date": "2030-01-12", "nights": 2,
    "budget": 25000, "adults": 1, "travelers": 1,
}
TRAIN = {"type": "transport", "mode": "train", "price": 1196,
         "departure_time": "21:05", "arrival_time": "11:20", "duration": "14h 15m"}
FLIGHT = {"type": "transport", "mode": "flight", "price": 1000,
          "departure_time": "08:20", "arrival_time": "12:45"}
HOTEL = {"type": "stay", "mode": "hotel", "price": 2590}


def test_overnight_journey_excludes_transit_night(monkeypatch):
    monkeypatch.setenv("MOCK_TRAVEL_DATA_ENABLED", "true")
    components = [TRAIN, FLIGHT, HOTEL]
    snapshot = snapshot_for("test", BASE, components)
    result = evaluate(BASE, components, [snapshot])
    journey, stay = result["selected_components"]
    assert journey["mode"] == "train"
    assert result["cost"] == snapshot["current_price"] == 3786
    assert stay["nights"] == result["itinerary"]["nights"] == 1
    assert result["itinerary"]["checkout_date"] == BASE["end_date"]
    checkin = next(item for item in result["itinerary"]["timeline"] if item["title"].startswith("Check in"))
    assert checkin["date"] == "2030-01-11"


def test_daytime_travel_prices_every_room_and_night(monkeypatch):
    monkeypatch.setenv("MOCK_TRAVEL_DATA_ENABLED", "true")
    result = evaluate({**BASE, "adults": 3, "travelers": 3}, [FLIGHT, HOTEL], [])
    assert result["cost"] == 3 * 1000 + 2 * 2 * 2590
    assert result["itinerary"]["nights"] == 2


def test_no_silent_extension_past_checkout(monkeypatch):
    monkeypatch.setenv("MOCK_TRAVEL_DATA_ENABLED", "true")
    one_night = {**BASE, "nights": 1, "end_date": "2030-01-11"}
    result = evaluate(one_night, [TRAIN, HOTEL], [])
    assert result["decision"] == WAIT and result["needs_new_dates"]
    assert result["cost"] is None
    result = evaluate(one_night, [TRAIN, FLIGHT, HOTEL], [])
    assert result["selected_components"][0]["mode"] == "flight"
    assert result["itinerary"]["checkout_date"] == one_night["end_date"]
