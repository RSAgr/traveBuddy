import asyncio
from services.langgraph_orchestrator import resume_graph
from services.booking_executor import execute_booking
from store.db import DECISION_REPOSITORY, TRIPS, TRIP_REPOSITORY
from dotenv import load_dotenv
from datetime import datetime, timezone
import os
load_dotenv()


_RUNNING_TRIPS = set()


async def run_trip(trip_id):
    # A chat message can restart monitoring; never run two loops for one trip.
    if trip_id in _RUNNING_TRIPS:
        return
    _RUNNING_TRIPS.add(trip_id)
    try:
        first_cycle = True
        # Cap how long a trip is monitored so abandoned demo trips do not poll forever.
        max_minutes = float(os.getenv("TRIP_MONITOR_MAX_MINUTES", "30"))
        started = datetime.now(timezone.utc)
        while True:
            if (datetime.now(timezone.utc) - started).total_seconds() > max_minutes * 60:
                trip = TRIPS[trip_id]
                trip["status"] = "NEEDS_CLARIFICATION"
                trip.setdefault("graph_state", {})["clarification_question"] = (
                    f"I've been watching prices for {max_minutes:.0f} minutes without a good moment to book. "
                    "Reply with any message to keep monitoring, or raise your budget to book sooner."
                )
                TRIP_REPOSITORY.save(trip_id, trip.get("constraints", {}), trip["status"])
                break
            trip = TRIPS[trip_id]
            current_state = trip.get("graph_state", {})
            approved_booking = (
                first_cycle
                and current_state.get("approved")
                and (current_state.get("decision") or {}).get("decision") == "BOOK"
            )
            # A just-approved BOOK decision must be executed, not re-evaluated.
            graph_state = current_state if approved_booking else resume_graph(current_state)
            first_cycle = False
            trip["graph_state"] = graph_state
            trip["constraints"] = graph_state["constraints"]

            if graph_state.get("needs_clarification"):
                trip["status"] = "NEEDS_CLARIFICATION"
                break

            if graph_state.get("requires_human_approval"):
                trip["status"] = "AWAITING_HUMAN_APPROVAL"
                break

            components = graph_state.get("components", [])
            decision = graph_state.get("decision") or {"decision": "WAIT"}
            ml_prediction = graph_state.get("ml_prediction")
            trip["last_decision"] = decision
            trip["last_ml_prediction"] = ml_prediction
            trip["last_checked_at"] = datetime.now(timezone.utc).isoformat()
            TRIP_REPOSITORY.save(trip_id, trip["constraints"], trip["status"])
            DECISION_REPOSITORY.save(trip_id, decision, ml_prediction)

            contract = trip.get("contract") or {}
            failures = decision.get("hard_constraint_failures") or []
            if decision.get("needs_new_dates"):
                graph_state["needs_clarification"] = True
                graph_state["clarification_question"] = decision["reason"]
                trip["status"] = "NEEDS_CLARIFICATION"
                TRIP_REPOSITORY.save(trip_id, trip["constraints"], trip["status"])
                break
            if decision["decision"] != "BOOK" and any("budget" in failure for failure in failures):
                # Waiting will not fix a plan that is over budget; ask the user.
                budget = trip["constraints"].get("budget") or 0
                cost = decision.get("cost") or 0
                suggestion = int(-(-cost * 1.1 // 500) * 500)
                graph_state["needs_clarification"] = True
                graph_state["clarification_question"] = (
                    f"The cheapest complete option I found costs ₹{cost:,.0f} for your group, "
                    f"which is above your ₹{budget:,.0f} budget. Reply with a higher budget "
                    f"(for example \"budget {suggestion}\") and I'll keep monitoring prices."
                )
                trip["status"] = "NEEDS_CLARIFICATION"
                TRIP_REPOSITORY.save(trip_id, trip["constraints"], trip["status"])
                break

            app_id = contract.get("app_id")
            user_address = contract.get("user_address")

            if decision["decision"] == "BOOK":
                if os.getenv("MOCK_TRAVEL_DATA_ENABLED", "true").lower() != "true" and app_id:
                    try:
                        from services.contract_service import call_app

                        call_app(app_id, user_address, [b"approve"])
                    except Exception as exc:
                        print(f"On-chain approval failed for {trip_id}, booking continues: {exc}")
                selected_components = decision.get("selected_components") or components
                execute_booking(trip_id, selected_components)
                trip["status"] = "BOOKED"
                trip["booking"] = {
                    "components": selected_components,
                    "cost": decision.get("cost"),
                    "decision": decision,
                    "ml_prediction": ml_prediction,
                    "executed_at": datetime.now(timezone.utc).isoformat(),
                }
                TRIP_REPOSITORY.save(trip_id, trip["constraints"], "BOOKED", decision.get("itinerary"))
                break

            await asyncio.sleep(5)  # polling interval
    except Exception as exc:
        trip = TRIPS.get(trip_id)
        if trip is not None:
            trip["status"] = "FAILED"
            trip["error"] = str(exc)
            trip["failed_at"] = datetime.now(timezone.utc).isoformat()
            TRIP_REPOSITORY.save(trip_id, trip.get("constraints", {}), "FAILED")
        print(f"Trip monitor failed for {trip_id}: {exc}")
    finally:
        _RUNNING_TRIPS.discard(trip_id)
