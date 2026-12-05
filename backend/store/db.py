"""Repositories for durable application records.

PostgreSQL is used when ``DATABASE_URL`` points at a reachable database. When
it is not configured or cannot be reached, the repositories fall back to an
in-process memory store so the app still runs end to end for local demos
(set ``DATABASE_REQUIRED=true`` to make a missing database a hard error).

Live LangGraph state intentionally remains in ``TRIPS``. It contains messages and
intermediate graph values and is not a database concern.
"""
import json
import logging
import os
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from itertools import count
from pathlib import Path


logger = logging.getLogger(__name__)

TRIPS = {}  # Ephemeral workflow state only; do not persist graph state here.

MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "migrations"


class Database:
    def __init__(self):
        self._pool = None
        self._fallback_reason = None
        self._lock = threading.Lock()

    @property
    def mode(self):
        return "postgres" if self._pool is not None else "memory"

    @property
    def fallback_reason(self):
        return self._fallback_reason

    def _use_memory(self, reason):
        if os.getenv("DATABASE_REQUIRED", "false").lower() == "true":
            raise RuntimeError(f"PostgreSQL is required but unavailable: {reason}")
        if self._fallback_reason is None:
            print(f"[storage] Using in-memory storage (data resets on restart): {reason}")
        self._fallback_reason = reason
        return False

    def available(self):
        """Return True when PostgreSQL is usable; otherwise switch to memory once."""
        if self._pool is not None:
            return True
        if self._fallback_reason is not None:
            return False
        with self._lock:
            if self._pool is not None:
                return True
            if self._fallback_reason is not None:
                return False
            url = os.getenv("DATABASE_URL")
            if not url:
                return self._use_memory("DATABASE_URL is not set")
            pool = None
            try:
                from psycopg.rows import dict_row
                from psycopg_pool import ConnectionPool

                pool = ConnectionPool(
                    url,
                    min_size=1,
                    max_size=int(os.getenv("DATABASE_POOL_MAX_SIZE", "5")),
                    kwargs={"row_factory": dict_row},
                    open=False,
                )
                pool.open(wait=True, timeout=float(os.getenv("DATABASE_CONNECT_TIMEOUT", "3")))
                # Migrations are idempotent (CREATE ... IF NOT EXISTS), so applying
                # them on first use saves a manual setup step.
                with pool.connection() as conn, conn.cursor() as cur:
                    for migration in sorted(MIGRATIONS_DIR.glob("*.sql")):
                        cur.execute(migration.read_text(encoding="utf-8"))
                    conn.commit()
            except Exception as exc:
                if pool is not None:
                    try:
                        pool.close()
                    except Exception:
                        pass
                return self._use_memory(f"PostgreSQL unavailable ({exc.__class__.__name__}: {exc})")
            self._pool = pool
            print("[storage] Connected to PostgreSQL.")
            return True

    @contextmanager
    def connection(self):
        if not self.available():
            raise RuntimeError(self._fallback_reason or "PostgreSQL is unavailable")
        with self._pool.connection() as connection:
            yield connection

    def close(self):
        if self._pool:
            self._pool.close()
            self._pool = None


DATABASE = Database()


class _MemoryStore:
    """Process-local stand-in for the PostgreSQL tables."""

    def __init__(self):
        self.lock = threading.Lock()
        self.ids = count(1)
        self.trips = {}
        self.price_snapshots = []
        self.price_overrides = {}
        self.booking_decisions = []
        self.blockchain_deployments = []


MEMORY = _MemoryStore()


def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _json(value):
    return json.dumps(value if value is not None else {}, default=str)


class PriceRepository:
    def save_snapshot(self, snapshot):
        if not DATABASE.available():
            record = json.loads(json.dumps(snapshot, default=str))
            with MEMORY.lock:
                MEMORY.price_snapshots.append(record)
            return snapshot
        features = snapshot.get("features", {})
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("""INSERT INTO price_snapshots (trip_id, route, source, destination, transport_type, current_price, observed_at, days_to_departure, demand_index, seasonality_index, features, components) VALUES (%(trip_id)s, %(route)s, %(source)s, %(destination)s, %(transport_type)s, %(current_price)s, %(observed_at)s, %(days_to_departure)s, %(demand_index)s, %(seasonality_index)s, %(features)s::jsonb, %(components)s::jsonb)""", {**snapshot, "observed_at": snapshot.get("timestamp"), "source": snapshot.get("source"), "demand_index": features.get("demand_index"), "seasonality_index": features.get("seasonality_index"), "features": _json(features), "components": _json(snapshot.get("components", []))})
            conn.commit()
        return snapshot

    def get_history(self, trip_id):
        if not DATABASE.available():
            with MEMORY.lock:
                return [json.loads(json.dumps(s)) for s in MEMORY.price_snapshots if s.get("trip_id") == trip_id]
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("SELECT trip_id, route, source, destination, transport_type, current_price, observed_at, days_to_departure, features, components FROM price_snapshots WHERE trip_id = %s ORDER BY observed_at, id", (trip_id,))
            return [{"timestamp": row["observed_at"].isoformat(), "trip_id": row["trip_id"], "route": row["route"], "source": row["source"], "destination": row["destination"], "transport_type": row["transport_type"], "current_price": float(row["current_price"]), "days_to_departure": row["days_to_departure"], "features": row["features"], "components": row["components"]} for row in cur.fetchall()]

    def all_snapshots(self):
        if not DATABASE.available():
            with MEMORY.lock:
                return [json.loads(json.dumps(s)) for s in MEMORY.price_snapshots]
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("SELECT trip_id, route, transport_type, current_price, days_to_departure, features FROM price_snapshots ORDER BY observed_at")
            return [{"trip_id": r["trip_id"], "route": r["route"], "transport_type": r["transport_type"], "current_price": float(r["current_price"]), "days_to_departure": r["days_to_departure"], "features": r["features"]} for r in cur.fetchall()]


class PriceOverrideRepository:
    def list_overrides(self, active_only=False):
        if not DATABASE.available():
            with MEMORY.lock:
                rows = [dict(row) for row in MEMORY.price_overrides.values() if row["active"] or not active_only]
            return sorted(rows, key=lambda r: (r["route"], r.get("component_type") or "", r.get("mode") or "", r["component_name"]))
        query = "SELECT id, route, component_name, component_type, mode, price, price_multiplier, active, reason, updated_at FROM price_overrides"
        params = ()
        if active_only:
            query += " WHERE active = true"
        query += " ORDER BY route, component_type, mode, component_name"
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute(query, params)
            return [
                {
                    **row,
                    "price": float(row["price"]) if row["price"] is not None else None,
                    "price_multiplier": float(row["price_multiplier"]) if row["price_multiplier"] is not None else None,
                    "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
                }
                for row in cur.fetchall()
            ]

    def active_for_route(self, route):
        if not DATABASE.available():
            route_key = (route or "Puri").lower()
            with MEMORY.lock:
                return {
                    row["component_name"]: dict(row)
                    for row in MEMORY.price_overrides.values()
                    if row["active"] and row["route"].lower() == route_key
                }
        route_key = route or "Puri"
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT route, component_name, component_type, mode, price, price_multiplier, reason
                FROM price_overrides
                WHERE active = true AND lower(route) = lower(%s)
                """,
                (route_key,),
            )
            return {
                row["component_name"]: {
                    "route": row["route"],
                    "component_name": row["component_name"],
                    "component_type": row["component_type"],
                    "mode": row["mode"],
                    "price": float(row["price"]) if row["price"] is not None else None,
                    "price_multiplier": float(row["price_multiplier"]) if row["price_multiplier"] is not None else None,
                    "reason": row["reason"],
                }
                for row in cur.fetchall()
            }

    def upsert(self, data):
        if not data.get("component_name"):
            raise ValueError("component_name is required")
        if data.get("price") is None and data.get("price_multiplier") is None:
            raise ValueError("price or price_multiplier is required")
        route = data.get("route") or "Puri"
        active = data.get("active", True)
        if not DATABASE.available():
            with MEMORY.lock:
                existing = MEMORY.price_overrides.get((route.lower(), data["component_name"]))
                row = {
                    "id": existing["id"] if existing else next(MEMORY.ids),
                    "route": route,
                    "component_name": data["component_name"],
                    "component_type": data.get("component_type"),
                    "mode": data.get("mode"),
                    "price": float(data["price"]) if data.get("price") is not None else None,
                    "price_multiplier": float(data["price_multiplier"]) if data.get("price_multiplier") is not None else None,
                    "active": bool(active),
                    "reason": data.get("reason"),
                    "updated_at": _now_iso(),
                }
                MEMORY.price_overrides[(route.lower(), data["component_name"])] = row
                return dict(row)
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO price_overrides
                    (route, component_name, component_type, mode, price, price_multiplier, active, reason)
                VALUES
                    (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (route, component_name)
                DO UPDATE SET
                    component_type = EXCLUDED.component_type,
                    mode = EXCLUDED.mode,
                    price = EXCLUDED.price,
                    price_multiplier = EXCLUDED.price_multiplier,
                    active = EXCLUDED.active,
                    reason = EXCLUDED.reason,
                    updated_at = now()
                RETURNING id, route, component_name, component_type, mode, price, price_multiplier, active, reason, updated_at
                """,
                (
                    route,
                    data["component_name"],
                    data.get("component_type"),
                    data.get("mode"),
                    data.get("price"),
                    data.get("price_multiplier"),
                    active,
                    data.get("reason"),
                ),
            )
            row = cur.fetchone()
            conn.commit()
            return {
                **row,
                "price": float(row["price"]) if row["price"] is not None else None,
                "price_multiplier": float(row["price_multiplier"]) if row["price_multiplier"] is not None else None,
                "updated_at": row["updated_at"].isoformat() if row["updated_at"] else None,
            }

    def clear(self, route=None):
        if not DATABASE.available():
            updated = 0
            with MEMORY.lock:
                for row in MEMORY.price_overrides.values():
                    if route is None or row["route"].lower() == route.lower():
                        row["active"] = False
                        row["updated_at"] = _now_iso()
                        updated += 1
            return updated
        with DATABASE.connection() as conn, conn.cursor() as cur:
            if route:
                cur.execute("UPDATE price_overrides SET active = false, updated_at = now() WHERE lower(route) = lower(%s)", (route,))
            else:
                cur.execute("UPDATE price_overrides SET active = false, updated_at = now()")
            count = cur.rowcount
            conn.commit()
            return count


class TripRepository:
    def save(self, trip_id, constraints, status, itinerary=None):
        try:
            deadline = int(constraints.get("deadline"))
        except (TypeError, ValueError):
            deadline = None
        departure = deadline if deadline and deadline > 10_000_000 else None
        if not DATABASE.available():
            with MEMORY.lock:
                previous = MEMORY.trips.get(trip_id) or {}
                MEMORY.trips[trip_id] = {
                    "trip_id": trip_id,
                    "constraints": json.loads(_json(constraints)),
                    "itinerary": json.loads(_json(itinerary)) if itinerary else previous.get("itinerary"),
                    "status": status,
                }
            return
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("""INSERT INTO trips (id, user_id, source, destination, departure_at, budget, preferences, itinerary, status) VALUES (%s, %s, %s, %s, to_timestamp(%s), %s, %s::jsonb, %s::jsonb, %s) ON CONFLICT (id) DO UPDATE SET source=EXCLUDED.source, destination=EXCLUDED.destination, departure_at=EXCLUDED.departure_at, budget=EXCLUDED.budget, preferences=EXCLUDED.preferences, itinerary=COALESCE(EXCLUDED.itinerary, trips.itinerary), status=EXCLUDED.status, updated_at=now()""", (trip_id, constraints.get("user_id"), constraints.get("source"), constraints.get("destination"), departure, constraints.get("budget"), _json(constraints), _json(itinerary) if itinerary else None, status))
            conn.commit()

    def get(self, trip_id):
        if not DATABASE.available():
            with MEMORY.lock:
                row = MEMORY.trips.get(trip_id)
                return json.loads(json.dumps(row)) if row else None
        """Return the durable portion of a trip after a worker restart."""
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id, preferences, itinerary, status FROM trips WHERE id = %s",
                (trip_id,),
            )
            row = cur.fetchone()
            if not row:
                return None
            return {
                "trip_id": row["id"],
                "constraints": row["preferences"] or {},
                "itinerary": row["itinerary"],
                "status": row["status"],
            }


class DecisionRepository:
    def save(self, trip_id, decision, prediction=None):
        if not DATABASE.available():
            with MEMORY.lock:
                MEMORY.booking_decisions.append({
                    "id": next(MEMORY.ids), "trip_id": trip_id, "predicted_price": prediction,
                    "metadata": json.loads(_json(decision)), "decided_at": _now_iso(),
                })
            return
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("INSERT INTO booking_decisions (trip_id, predicted_price, decision, confidence, trend, reasoning, metadata) VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb)", (trip_id, prediction, decision.get("decision"), decision.get("confidence"), decision.get("trend"), decision.get("reason"), _json(decision)))
            conn.commit()

    def latest(self, trip_id):
        if not DATABASE.available():
            with MEMORY.lock:
                rows = [r for r in MEMORY.booking_decisions if r["trip_id"] == trip_id]
            if not rows:
                return None, None
            return rows[-1]["metadata"], rows[-1]["predicted_price"]
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT metadata, predicted_price FROM booking_decisions "
                "WHERE trip_id = %s ORDER BY id DESC LIMIT 1",
                (trip_id,),
            )
            row = cur.fetchone()
            if not row:
                return None, None
            return row["metadata"] or {}, float(row["predicted_price"]) if row["predicted_price"] is not None else None


class BlockchainRepository:
    def save(self, trip_id, app_id=None, transaction_id=None, status="CREATED", metadata=None):
        if not DATABASE.available():
            with MEMORY.lock:
                MEMORY.blockchain_deployments.append({
                    "id": next(MEMORY.ids), "trip_id": trip_id,
                    "algorand_app_id": str(app_id) if app_id is not None else None,
                    "transaction_id": transaction_id, "status": status,
                    "metadata": json.loads(_json(metadata)), "created_at": _now_iso(),
                })
            return
        with DATABASE.connection() as conn, conn.cursor() as cur:
            cur.execute("INSERT INTO blockchain_deployments (trip_id, algorand_app_id, transaction_id, status, metadata) VALUES (%s, %s, %s, %s, %s::jsonb)", (trip_id, str(app_id) if app_id is not None else None, transaction_id, status, _json(metadata)))
            conn.commit()


PRICE_REPOSITORY = PriceRepository()
PRICE_OVERRIDE_REPOSITORY = PriceOverrideRepository()
TRIP_REPOSITORY = TripRepository()
DECISION_REPOSITORY = DecisionRepository()
BLOCKCHAIN_REPOSITORY = BlockchainRepository()
