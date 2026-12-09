from contextlib import contextmanager
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

DB_PATH = Path(__file__).parent / "data" / "zones.db"


@contextmanager
def get_connection(db_path: Path = DB_PATH) -> Iterator[sqlite3.Connection]:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path = DB_PATH) -> None:
    with get_connection(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS zones (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                address TEXT NOT NULL DEFAULT '',
                center_lat REAL NOT NULL,
                center_lon REAL NOT NULL,
                radius_km REAL NOT NULL DEFAULT 30.0,
                vertex_count INTEGER NOT NULL DEFAULT 6,
                color TEXT NOT NULL DEFAULT '#2563eb',
                clip_hungary INTEGER NOT NULL DEFAULT 1,
                source TEXT NOT NULL DEFAULT 'osrm',
                vertices_json TEXT NOT NULL,
                raw_contour_json TEXT NOT NULL DEFAULT '[]',
                area_km2 REAL NOT NULL DEFAULT 0.0,
                perimeter_km REAL NOT NULL DEFAULT 0.0,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _row_to_dict(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "address": row["address"],
        "center": {"lat": row["center_lat"], "lon": row["center_lon"]},
        "radius_km": row["radius_km"],
        "vertex_count": row["vertex_count"],
        "color": row["color"],
        "clip_hungary": bool(row["clip_hungary"]),
        "source": row["source"],
        "vertices": json.loads(row["vertices_json"]),
        "raw_contour": json.loads(row["raw_contour_json"]),
        "area_km2": row["area_km2"],
        "perimeter_km": row["perimeter_km"],
        "notes": row["notes"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_zones(db_path: Path = DB_PATH) -> List[Dict[str, Any]]:
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM zones ORDER BY created_at DESC"
        ).fetchall()
        return [_row_to_dict(r) for r in rows]


def get_zone(zone_id: str, db_path: Path = DB_PATH) -> Optional[Dict[str, Any]]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM zones WHERE id = ?", (zone_id,)
        ).fetchone()
        return _row_to_dict(row) if row else None


def create_zone(data: Dict[str, Any], db_path: Path = DB_PATH) -> Dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    zone_id = data.get("id") or str(uuid.uuid4())
    center = data["center"]
    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO zones (
                id, name, address, center_lat, center_lon, radius_km,
                vertex_count, color, clip_hungary, source,
                vertices_json, raw_contour_json, area_km2, perimeter_km,
                notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                zone_id,
                data.get("name") or "Új zóna",
                data.get("address") or "",
                float(center["lat"]),
                float(center["lon"]),
                float(data.get("radius_km", 30.0)),
                int(data.get("vertex_count", 6)),
                data.get("color") or "#2563eb",
                1 if data.get("clip_hungary", True) else 0,
                data.get("source") or "osrm",
                json.dumps(data["vertices"]),
                json.dumps(data.get("raw_contour", [])),
                float(data.get("area_km2", 0.0)),
                float(data.get("perimeter_km", 0.0)),
                data.get("notes") or "",
                now,
                now,
            ),
        )
        conn.commit()
    return get_zone(zone_id, db_path)  # type: ignore[return-value]


def update_zone(
    zone_id: str, data: Dict[str, Any], db_path: Path = DB_PATH
) -> Optional[Dict[str, Any]]:
    existing = get_zone(zone_id, db_path)
    if not existing:
        return None

    now = datetime.now(timezone.utc).isoformat()
    center = data.get("center", existing["center"])
    vertices = data.get("vertices", existing["vertices"])
    raw_contour = data.get("raw_contour", existing["raw_contour"])

    with get_connection(db_path) as conn:
        conn.execute(
            """
            UPDATE zones SET
                name = ?,
                address = ?,
                center_lat = ?,
                center_lon = ?,
                radius_km = ?,
                vertex_count = ?,
                color = ?,
                clip_hungary = ?,
                source = ?,
                vertices_json = ?,
                raw_contour_json = ?,
                area_km2 = ?,
                perimeter_km = ?,
                notes = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                data.get("name", existing["name"]),
                data.get("address", existing["address"]),
                float(center["lat"]),
                float(center["lon"]),
                float(data.get("radius_km", existing["radius_km"])),
                int(data.get("vertex_count", existing["vertex_count"])),
                data.get("color", existing["color"]),
                1 if data.get("clip_hungary", existing["clip_hungary"]) else 0,
                data.get("source", existing["source"]),
                json.dumps(vertices),
                json.dumps(raw_contour),
                float(data.get("area_km2", existing["area_km2"])),
                float(data.get("perimeter_km", existing["perimeter_km"])),
                data.get("notes", existing["notes"]),
                now,
                zone_id,
            ),
        )
        conn.commit()
    return get_zone(zone_id, db_path)


def delete_zone(zone_id: str, db_path: Path = DB_PATH) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute("DELETE FROM zones WHERE id = ?", (zone_id,))
        conn.commit()
        return cur.rowcount > 0
