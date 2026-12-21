import re
from datetime import datetime, timedelta, timezone


def _date_from_deadline(constraints):
    deadline = constraints.get("deadline")
    try:
        deadline_timestamp = int(deadline)
    except (TypeError, ValueError):
        return datetime.now(timezone.utc).date()

    if deadline_timestamp > 10_000_000:
        return datetime.fromtimestamp(deadline_timestamp, timezone.utc).date()

    return (datetime.now(timezone.utc) + timedelta(days=deadline_timestamp)).date()


_TIME_WORDS = {"early morning": 6 * 60, "sunrise": 6 * 60, "morning": 9 * 60, "afternoon": 14 * 60, "evening": 18 * 60, "night": 21 * 60}


def _sort_minutes(value):
    """Order timeline entries by clock time, accepting '20:00' or 'Morning'."""
    text = str(value or "").lower()
    match = re.search(r"(\d{1,2}):(\d{2})", text)
    if match:
        return int(match.group(1)) * 60 + int(match.group(2))
    for word, minutes in _TIME_WORDS.items():
        if word in text:
            return minutes
    return 12 * 60


def _after_arrival(day, time_text, arrival_date, arrival_minutes, checkout_date):
    """Never schedule a plan on arrival day before the traveller has arrived."""
    if day == arrival_date and _sort_minutes(time_text) <= arrival_minutes + 60:
        day = min(day + timedelta(days=1), checkout_date)
    return day.isoformat()


def _component_label(component):
    return component.get("name") or component.get("operator") or component.get("mode", "Option")


def stay_dates(constraints, transport):
    """Use the same arrival and checkout dates for pricing and the timeline."""
    start = _date_from_deadline(constraints)
    nights = int(constraints.get("nights") or max(1, int(constraints.get("trip_days", 2)) - 1))
    arrival = start
    if transport and transport.get("departure_time"):
        departure = _sort_minutes(transport["departure_time"])
        duration = re.match(r"(\d+)\s*h(?:\s*(\d+)\s*m)?", transport.get("duration") or "")
        if duration:
            minutes = int(duration[1]) * 60 + int(duration[2] or 0)
            arrival += timedelta(days=(departure + minutes) // 1440)
        elif transport.get("arrival_time") and _sort_minutes(transport["arrival_time"]) < departure:
            arrival += timedelta(days=1)
    # The wizard sets nights to the span between the two travel dates.
    # Without a fixed end date, a requested stay starts on arrival.
    checkout = (start if constraints.get("end_date") else arrival) + timedelta(days=nights)
    return arrival, checkout


def build_booking_itinerary(constraints, selected_components, all_components):
    transport = next((component for component in selected_components if component["type"] == "transport"), None)
    hotel = next((component for component in selected_components if component["type"] == "stay"), None)
    restaurants = [component for component in all_components if component["type"] == "restaurant"][:2]
    activities = [component for component in all_components if component["type"] == "activity"][:3]
    start_date = _date_from_deadline(constraints)
    arrival_date, checkout_date = stay_dates(constraints, transport)
    stay_days = (checkout_date - arrival_date).days
    arrival_minutes = _sort_minutes(transport.get("arrival_time")) if transport else 0

    timeline = []
    if transport:
        timeline.append({
            "title": f"Board {transport['mode']}: {_component_label(transport)}",
            "date": start_date.isoformat(),
            "time": transport.get("reporting_time") or transport.get("departure_time"),
            "details": [
                f"Boarding point: {transport.get('boarding_point', 'Ranchi')}",
                f"Departure: {transport.get('departure_time', 'TBD')}",
                f"Arrival: {transport.get('arrival_time', 'TBD')}",
                f"Drop point: {transport.get('drop_point', 'Puri')}",
                f"Duration: {transport.get('duration', 'TBD')}",
            ],
            "booking_required": True,
        })
        timeline.append({
            "title": f"Arrive: {transport.get('drop_point', constraints.get('destination', 'destination'))}",
            "date": arrival_date.isoformat(),
            "time": transport.get("arrival_time", "TBD"),
            "details": [transport.get("transfer") or "Head to your hotel"],
            "booking_required": False,
        })

    if hotel:
        check_in = hotel.get("check_in_time", "12:00")
        if transport and _sort_minutes(transport.get("arrival_time")) > _sort_minutes(check_in):
            check_in = transport.get("arrival_time")  # can't check in before arriving
        timeline.append({
            "title": f"Check in: {_component_label(hotel)}",
            "date": arrival_date.isoformat(),
            "time": check_in,
            "details": [
                f"Room: {hotel.get('room_type', 'Standard room')}",
                f"Area: {hotel.get('area', 'Puri')}",
                f"Check-out: {checkout_date.isoformat()} at {hotel.get('check_out_time', '11:00')}",
                f"Policy: {hotel.get('booking_policy', hotel.get('cancellation', 'Standard policy'))}",
            ],
            "booking_required": True,
        })

    for index, activity in enumerate(activities):
        timeline.append({
            "title": f"Public place: {activity['name']}",
            "date": _after_arrival(arrival_date + timedelta(days=min(index + 1, stay_days - 1) if stay_days > 1 else 0), activity.get("best_time"), arrival_date, arrival_minutes, checkout_date),
            "time": activity.get("best_time", "TBD"),
            "details": [
                f"Category: {activity.get('category', 'Sightseeing')}",
                f"Duration: {activity.get('duration', 'TBD')}",
                f"Booking option: {activity.get('booking_option', 'Walk-in')}",
            ],
            "booking_required": activity.get("booking_required", False),
        })

    for index, restaurant in enumerate(restaurants):
        timeline.append({
            "title": f"Meal reservation: {restaurant['name']}",
            "date": _after_arrival(arrival_date + timedelta(days=min(index, stay_days - 1)), restaurant.get("booking_slot"), arrival_date, arrival_minutes, checkout_date),
            "time": restaurant.get("booking_slot", "Flexible"),
            "details": [
                f"Cuisine: {restaurant.get('cuisine', 'Local')}",
                f"Area: {restaurant.get('area', 'Puri')}",
                f"Must try: {', '.join(restaurant.get('must_try', []))}",
            ],
            "booking_required": restaurant.get("booking_required", False),
        })

    if hotel:
        timeline.append({
            "title": f"Check out: {_component_label(hotel)}",
            "date": checkout_date.isoformat(),
            "time": hotel.get("check_out_time", "11:00"),
            "details": ["Settle any incidentals and head home"],
            "booking_required": False,
        })

    timeline.sort(key=lambda item: (item["date"], _sort_minutes(item.get("time"))))

    return {
        "route": f"{constraints.get('source', 'Ranchi')} to {constraints.get('destination', 'Puri')}",
        "start_date": start_date.isoformat(),
        "checkout_date": checkout_date.isoformat(),
        "nights": stay_days,
        "travelers": constraints.get("travelers") or constraints.get("adults") or "as requested",
        "timeline": timeline,
        "bookable_public_places": [
            activity
            for activity in activities
            if activity.get("booking_required")
        ],
        "estimated_total": sum(component.get("line_total", component["price"]) for component in selected_components),
    }
