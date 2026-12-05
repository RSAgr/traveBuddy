import hashlib
from copy import deepcopy

from services.api_fetcher import build_price_features
from store.db import PRICE_OVERRIDE_REPOSITORY


PURI_TRAVEL_CATALOG = {
    "route": {
        "source": "Ranchi",
        "destination": "Puri",
        "distance_km": 565,
        "best_season": "October to February",
        "notes": "Popular pilgrimage and beach route with higher demand around weekends and Rath Yatra season.",
    },
    "flights": [
        {
            "name": "IndiGo Ranchi to Bhubaneswar Saver",
            "operator": "IndiGo",
            "route": "IXR -> BBI, cab transfer to Puri",
            "boarding_point": "Birsa Munda Airport, Ranchi",
            "drop_point": "Biju Patnaik International Airport, Bhubaneswar",
            "reporting_time": "06:50",
            "transfer": "Prepaid cab from Bhubaneswar airport to Puri hotel, approx 1h 30m",
            "departure_time": "08:20",
            "arrival_time": "12:45",
            "duration": "4h 25m including transfer",
            "stops": 1,
            "base_price": 5200,
            "baggage": "15kg check-in, 7kg cabin",
            "refund_policy": "Partially refundable",
            "comfort_score": 8.1,
            "reliability_score": 8.6,
        },
        {
            "name": "Air India Express Ranchi to Bhubaneswar Flex",
            "operator": "Air India Express",
            "route": "IXR -> BBI, cab transfer to Puri",
            "boarding_point": "Birsa Munda Airport, Ranchi",
            "drop_point": "Biju Patnaik International Airport, Bhubaneswar",
            "reporting_time": "13:40",
            "transfer": "Prepaid cab from Bhubaneswar airport to Puri hotel, approx 1h 30m",
            "departure_time": "15:10",
            "arrival_time": "20:05",
            "duration": "4h 55m including transfer",
            "stops": 1,
            "base_price": 6100,
            "baggage": "15kg check-in, 7kg cabin",
            "refund_policy": "Refundable with fee",
            "comfort_score": 8.4,
            "reliability_score": 8.2,
        },
    ],
    "trains": [
        {
            "name": "Tapaswini Express",
            "operator": "Indian Railways",
            "train_number": "18451",
            "route": "RNC -> PURI",
            "boarding_point": "Ranchi Junction",
            "drop_point": "Puri Railway Station",
            "platform_hint": "Platform announced 30-45 minutes before departure",
            "departure_time": "16:00",
            "arrival_time": "06:10",
            "duration": "14h 10m",
            "class": "3A",
            "base_price": 1450,
            "availability": "GNWL with frequent confirmation",
            "comfort_score": 7.4,
            "reliability_score": 8.0,
        },
        {
            "name": "Puri Garib Rath",
            "operator": "Indian Railways",
            "train_number": "12832",
            "route": "RNC -> PURI",
            "boarding_point": "Ranchi Junction",
            "drop_point": "Puri Railway Station",
            "platform_hint": "Platform announced 30-45 minutes before departure",
            "departure_time": "21:05",
            "arrival_time": "11:20",
            "duration": "14h 15m",
            "class": "3A Economy",
            "base_price": 980,
            "availability": "Limited seats on weekends",
            "comfort_score": 6.9,
            "reliability_score": 7.7,
        },
    ],
    "buses": [
        {
            "name": "Ranchi to Puri AC Sleeper",
            "operator": "Royal Cruiser",
            "route": "Ranchi -> Cuttack -> Puri",
            "boarding_point": "Khadgarha Bus Stand, Ranchi",
            "drop_point": "Puri Bus Stand",
            "reporting_time": "18:00",
            "departure_time": "18:30",
            "arrival_time": "08:30",
            "duration": "14h",
            "seat_type": "AC Sleeper",
            "base_price": 1250,
            "amenities": ["Charging point", "Blanket", "Water bottle"],
            "comfort_score": 6.8,
            "reliability_score": 7.1,
        },
        {
            "name": "Ranchi to Puri Volvo Semi-Sleeper",
            "operator": "Shyamoli Paribahan",
            "route": "Ranchi -> Bhubaneswar -> Puri",
            "boarding_point": "Khadgarha Bus Stand, Ranchi",
            "drop_point": "Puri Bus Stand",
            "reporting_time": "19:30",
            "departure_time": "20:00",
            "arrival_time": "10:15",
            "duration": "14h 15m",
            "seat_type": "AC Semi-Sleeper",
            "base_price": 1550,
            "amenities": ["Wi-Fi", "Charging point", "Reading light"],
            "comfort_score": 7.3,
            "reliability_score": 7.4,
        },
    ],
    "hotels": [
        {
            "name": "Hotel Golden Tree Puri",
            "area": "Sea Beach Road",
            "base_price": 3600,
            "rating": 4.2,
            "amenities": ["Sea view", "Breakfast", "Wi-Fi", "Restaurant"],
            "check_in_time": "13:00",
            "check_out_time": "11:00",
            "room_type": "Deluxe sea-facing room",
            "booking_policy": "Pay at hotel available",
            "distance_to_beach_km": 0.2,
            "distance_to_temple_km": 2.8,
            "cancellation": "Free cancellation until 24h before check-in",
        },
        {
            "name": "Mayfair Heritage Puri",
            "area": "Chakra Tirtha Road",
            "base_price": 7600,
            "rating": 4.6,
            "amenities": ["Pool", "Spa", "Beach access", "Breakfast"],
            "check_in_time": "14:00",
            "check_out_time": "11:00",
            "room_type": "Heritage premium room",
            "booking_policy": "Advance payment required",
            "distance_to_beach_km": 0.1,
            "distance_to_temple_km": 3.4,
            "cancellation": "Partially refundable",
        },
        {
            "name": "Naren Palace Puri",
            "area": "Baliapanda",
            "base_price": 2400,
            "rating": 3.9,
            "amenities": ["Wi-Fi", "Parking", "Family rooms"],
            "check_in_time": "12:00",
            "check_out_time": "10:00",
            "room_type": "Standard AC room",
            "booking_policy": "Instant confirmation",
            "distance_to_beach_km": 0.7,
            "distance_to_temple_km": 2.1,
            "cancellation": "Non-refundable saver rate",
        },
    ],
    "restaurants": [
        {
            "name": "Wildgrass Restaurant",
            "cuisine": "Odia, Seafood, Indian",
            "area": "VIP Road",
            "price_for_two": 900,
            "rating": 4.3,
            "must_try": ["Chingudi malai", "Dalma", "Pakhala"],
            "booking_slot": "Day 1 dinner, 20:00",
            "booking_required": True,
        },
        {
            "name": "Chung Wah",
            "cuisine": "Chinese, Indian",
            "area": "Grand Road",
            "price_for_two": 650,
            "rating": 4.0,
            "must_try": ["Fried rice", "Chilli chicken"],
            "booking_slot": "Day 2 lunch, 13:30",
            "booking_required": False,
        },
        {
            "name": "Honey Bee Bakery and Pizzeria",
            "cuisine": "Bakery, Pizza, Cafe",
            "area": "CT Road",
            "price_for_two": 700,
            "rating": 4.1,
            "must_try": ["Wood-fired pizza", "Brownie"],
            "booking_slot": "Day 2 evening, 18:00",
            "booking_required": False,
        },
    ],
    "activities": [
        {
            "name": "Jagannath Temple",
            "category": "Pilgrimage",
            "estimated_cost": 0,
            "duration": "2h",
            "best_time": "Early morning",
            "booking_option": "Temple darshan guide slot",
            "booking_required": True,
            "public_place": True,
        },
        {
            "name": "Puri Beach",
            "category": "Beach",
            "estimated_cost": 0,
            "duration": "2h",
            "best_time": "Sunrise or evening",
            "booking_option": "Beach activity vendor shortlist",
            "booking_required": False,
            "public_place": True,
        },
        {
            "name": "Konark Sun Temple day trip",
            "category": "Heritage",
            "estimated_cost": 1800,
            "duration": "6h",
            "best_time": "Morning",
            "booking_option": "Private cab plus guide",
            "booking_required": True,
            "public_place": True,
        },
    ],
}


MODE_TO_CATALOG_KEY = {
    "flight": "flights",
    "train": "trains",
    "bus": "buses",
}


def _is_puri_route(constraints):
    destination = str(constraints.get("destination", "")).lower()
    source = str(constraints.get("origin") or constraints.get("source") or "ranchi").lower()
    return "puri" in destination and ("ranchi" in source or not source)


def _price_with_features(option, constraints, mode, poll_cycle):
    features = build_price_features(constraints, mode, poll_cycle=poll_cycle)
    price = int(round(option["base_price"] * features["demand_index"] * features["seasonality_index"]))
    return price, features


def _transport_component(option, constraints, mode, poll_cycle):
    price, features = _price_with_features(option, constraints, mode, poll_cycle)
    component = deepcopy(option)
    component.update({
        "type": "transport",
        "mode": mode,
        "price": price,
        "provider": "mock_puri_catalog",
        "features": features,
    })
    return component


def _hotel_component(option, constraints, poll_cycle):
    price, features = _price_with_features(option, constraints, "hotel", poll_cycle)
    component = deepcopy(option)
    component.update({
        "type": "stay",
        "mode": "hotel",
        "price": price,
        "provider": "mock_puri_catalog",
        "features": features,
    })
    return component


def _restaurant_component(option):
    component = deepcopy(option)
    component.update({
        "type": "restaurant",
        "mode": "restaurant",
        "price": option["price_for_two"],
        "provider": "mock_puri_catalog",
    })
    return component


def _activity_component(option):
    component = deepcopy(option)
    component.update({
        "type": "activity",
        "mode": "activity",
        "price": option["estimated_cost"],
        "provider": "mock_puri_catalog",
    })
    return component


def _city(value, fallback):
    name = str(value or "").split(",")[0].strip()
    return name.title() if name and name.islower() else (name or fallback)


def _clock(minutes):
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def _span(minutes):
    return f"{minutes // 60}h {minutes % 60:02d}m"


def _generic_catalog(constraints):
    """Build a believable, deterministic catalog for any city pair.

    The hand-curated Ranchi -> Puri catalog is richer; this keeps the demo
    working for whatever route a user types in.
    """
    source = _city(constraints.get("origin") or constraints.get("source"), "Ranchi")
    destination = _city(constraints.get("destination"), "Puri")
    seed = int(hashlib.sha256(f"{source.lower()}|{destination.lower()}".encode()).hexdigest()[:8], 16)
    distance = 300 + seed % 1500  # km
    src_code, dst_code = source[:3].upper(), destination[:3].upper()

    def flight(name, operator, depart, base, comfort, reliability, refund):
        air = 60 + distance // 9
        total = air + 60
        return {
            "name": name, "operator": operator,
            "route": f"{src_code} -> {dst_code}, airport transfer to hotel",
            "boarding_point": f"{source} Airport", "drop_point": f"{destination} Airport",
            "reporting_time": _clock(depart - 90), "departure_time": _clock(depart),
            "arrival_time": _clock(depart + total), "duration": f"{_span(total)} including transfer",
            "stops": 0, "base_price": base, "baggage": "15kg check-in, 7kg cabin",
            "refund_policy": refund, "comfort_score": comfort, "reliability_score": reliability,
        }

    def train(name, number, depart, base, travel_class, comfort, availability):
        minutes = int(distance / 55 * 60)
        return {
            "name": name, "operator": "Indian Railways", "train_number": number,
            "route": f"{src_code} -> {dst_code}", "boarding_point": f"{source} Junction",
            "drop_point": f"{destination} Railway Station",
            "platform_hint": "Platform announced 30-45 minutes before departure",
            "departure_time": _clock(depart), "arrival_time": _clock(depart + minutes),
            "duration": _span(minutes), "class": travel_class, "base_price": base,
            "availability": availability, "comfort_score": comfort, "reliability_score": 7.8,
        }

    def bus(name, operator, depart, base, seat_type, amenities, comfort):
        minutes = int(distance / 45 * 60)
        return {
            "name": name, "operator": operator, "route": f"{source} -> {destination}",
            "boarding_point": f"{source} Central Bus Stand", "drop_point": f"{destination} Bus Stand",
            "reporting_time": _clock(depart - 30), "departure_time": _clock(depart),
            "arrival_time": _clock(depart + minutes), "duration": _span(minutes),
            "seat_type": seat_type, "base_price": base, "amenities": amenities,
            "comfort_score": comfort, "reliability_score": 7.0,
        }

    def hotel(name, area, base, rating, amenities, room, policy, cancellation, check_in="13:00"):
        return {
            "name": name, "area": area, "base_price": base, "rating": rating,
            "amenities": amenities, "check_in_time": check_in, "check_out_time": "11:00",
            "room_type": room, "booking_policy": policy, "cancellation": cancellation,
        }

    flight_base = 3200 + int(distance * 2.1)
    train_base = 350 + int(distance * 0.95)
    bus_base = 250 + int(distance * 1.25)
    hotel_base = 1800 + seed % 1400

    return {
        "flights": [
            flight(f"IndiGo {source} to {destination} Saver", "IndiGo", 7 * 60 + 15, flight_base, 8.0, 8.6, "Partially refundable"),
            flight(f"Air India {source} to {destination} Flex", "Air India", 16 * 60 + 40, int(flight_base * 1.18), 8.5, 8.3, "Refundable with fee"),
        ],
        "trains": [
            train(f"{destination} Express", str(12000 + seed % 7000), 6 * 60 + 5, train_base, "3A", 7.3, "Available"),
            train(f"{source} {destination} Superfast", str(22000 + seed % 900), 21 * 60 + 10, int(train_base * 1.45), "2A", 7.9, "Limited seats on weekends"),
        ],
        "buses": [
            bus(f"{source} to {destination} AC Sleeper", "IntrCity SmartBus", 20 * 60 + 30, bus_base, "AC Sleeper", ["Charging point", "Blanket", "Water bottle"], 7.0),
            bus(f"{source} to {destination} Volvo Semi-Sleeper", "State Transport Volvo", 22 * 60, int(bus_base * 0.85), "AC Semi-Sleeper", ["Charging point", "Reading light"], 6.6),
        ],
        "hotels": [
            hotel(f"The {destination} Residency", "City Centre", hotel_base, 4.2, ["Breakfast", "Wi-Fi", "Restaurant"], "Deluxe double room", "Pay at hotel available", "Free cancellation until 24h before check-in"),
            hotel(f"{destination} Heritage Grand", "Old Town", int(hotel_base * 2.3), 4.6, ["Pool", "Spa", "Breakfast", "Airport shuttle"], "Heritage premium room", "Advance payment required", "Partially refundable", "14:00"),
            hotel(f"Budget Nest {destination}", "Near railway station", int(hotel_base * 0.62), 3.8, ["Wi-Fi", "24h front desk"], "Standard AC room", "Instant confirmation", "Non-refundable saver rate", "12:00"),
        ],
        "restaurants": [
            {"name": "Spice Route Kitchen", "cuisine": "Regional, North Indian", "area": "City Centre", "price_for_two": 900, "rating": 4.3, "must_try": ["Local thali", "Seasonal curry"], "booking_slot": "Day 1 dinner, 20:00", "booking_required": True},
            {"name": "The Courtyard Cafe", "cuisine": "Cafe, Continental", "area": "Old Town", "price_for_two": 700, "rating": 4.1, "must_try": ["Cold coffee", "Grilled sandwich"], "booking_slot": "Day 2 lunch, 13:30", "booking_required": False},
            {"name": f"{destination} Street Food Trail", "cuisine": "Street food", "area": "Main Market", "price_for_two": 400, "rating": 4.4, "must_try": ["Chaat", "Local sweets"], "booking_slot": "Day 2 evening, 18:30", "booking_required": False},
        ],
        "activities": [
            {"name": f"{destination} Heritage Walk", "category": "Heritage", "estimated_cost": 600, "duration": "3h", "best_time": "Morning", "booking_option": "Guided walking tour slot", "booking_required": True, "public_place": True},
            {"name": f"{destination} City Museum", "category": "Culture", "estimated_cost": 150, "duration": "2h", "best_time": "Afternoon", "booking_option": "Timed entry ticket", "booking_required": True, "public_place": True},
            {"name": f"{destination} Main Market", "category": "Shopping", "estimated_cost": 0, "duration": "2h", "best_time": "Evening", "booking_option": "Walk-in", "booking_required": False, "public_place": True},
        ],
    }


def _route_key(constraints):
    return constraints.get("destination") or PURI_TRAVEL_CATALOG["route"]["destination"]


def _apply_price_overrides(components, constraints):
    try:
        overrides = PRICE_OVERRIDE_REPOSITORY.active_for_route(_route_key(constraints))
    except Exception as exc:
        print(f"Price overrides unavailable, using catalog prices: {exc}")
        return components

    for component in components:
        override = overrides.get(component.get("name"))
        if not override:
            continue
        original_price = component["price"]
        if override.get("price") is not None:
            component["price"] = int(round(override["price"]))
        elif override.get("price_multiplier") is not None:
            component["price"] = int(round(component["price"] * override["price_multiplier"]))
        component.setdefault("features", {})
        component["features"].update({
            "manual_price_override": True,
            "original_price": original_price,
            "override_reason": override.get("reason"),
        })
    return components


def fetch_puri_mock_prices(constraints, poll_cycle=0):
    if _is_puri_route(constraints):
        catalog, provider = PURI_TRAVEL_CATALOG, "mock_puri_catalog"
    else:
        catalog, provider = _generic_catalog(constraints), "mock_route_catalog"

    components = []
    requested_modes = constraints.get("transport_modes", ["flight", "train", "bus"])

    for mode in requested_modes:
        catalog_key = MODE_TO_CATALOG_KEY.get(mode)
        if catalog_key:
            components.extend(
                _transport_component(option, constraints, mode, poll_cycle)
                for option in catalog[catalog_key]
            )

    components.extend(
        _hotel_component(option, constraints, poll_cycle)
        for option in catalog["hotels"]
    )
    components.extend(
        _restaurant_component(option)
        for option in catalog["restaurants"]
    )
    components.extend(
        _activity_component(option)
        for option in catalog["activities"]
    )
    for component in components:
        component["provider"] = provider
    return _apply_price_overrides(components, constraints)
