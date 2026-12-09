#!/usr/bin/env python3
"""
Melós Térkép HU – Full-stack backend server (Python 3 stdlib + SQLite).
Run: python3 server.py
"""

import json
import mimetypes
import os
import sys
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional

import db
import geo_engine

BASE_DIR = Path(__file__).parent.resolve()
STATIC_DIR = BASE_DIR / "static"


class ZoneAppHandler(BaseHTTPRequestHandler):
    server_version = "MelosTerkepHU/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write(
            "%s - - [%s] %s\n"
            % (self.address_string(), self.log_date_time_string(), format % args)
        )

    def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(
        self,
        data: bytes,
        content_type: str,
        status: int = HTTPStatus.OK,
        filename: Optional[str] = None,
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        if filename:
            self.send_header(
                "Content-Disposition", f'attachment; filename="{filename}"'
            )
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_static(self, rel_path: str) -> None:
        if rel_path in ("", "/", "/index.html"):
            target = (BASE_DIR / "index.html").resolve()
            if not target.is_file():
                target = (STATIC_DIR / "index.html").resolve()
        else:
            clean = rel_path.lstrip("/")
            if clean.startswith("static/"):
                clean = clean[len("static/") :]
            target = (STATIC_DIR / clean).resolve()

        allowed_root = target == (BASE_DIR / "index.html").resolve()
        if (not allowed_root and not str(target).startswith(str(STATIC_DIR))) or not target.is_file():
            self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
            return

        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in (
            "application/javascript",
            "application/json",
        ):
            ctype = f"{ctype}; charset=utf-8"

        data = target.read_bytes()
        self._send_bytes(data, ctype)

    # --- HTTP Verbs ---

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json({"status": "ok"})
            return

        if path == "/api/hungary-border":
            self._send_json({"border": geo_engine.HUNGARY_BORDER})
            return

        if path == "/api/zones":
            self._send_json({"zones": db.list_zones()})
            return

        if path == "/api/geocode":
            q = (qs.get("q") or [""])[0]
            try:
                results = geo_engine.geocode_hungary(q)
                self._send_json({"results": results})
            except Exception as exc:
                self._send_json(
                    {"results": [], "error": f"Címkeresési hiba: {exc}"},
                    HTTPStatus.BAD_GATEWAY,
                )
            return

        if path == "/api/reverse-geocode":
            try:
                lat = float((qs.get("lat") or ["0"])[0])
                lon = float((qs.get("lon") or ["0"])[0])
                address = geo_engine.reverse_geocode_hungary(lat, lon)
                self._send_json({"address": address})
            except Exception:
                self._send_json({"address": ""})
            return

        if path.startswith("/api/export/"):
            fmt = path[len("/api/export/") :].strip().lower()
            zone_id = (qs.get("id") or [None])[0]
            zones: List[Dict[str, Any]]
            if zone_id:
                z = db.get_zone(zone_id)
                if not z:
                    self._send_json({"error": "Zóna nem található"}, HTTPStatus.NOT_FOUND)
                    return
                zones = [z]
            else:
                zones = db.list_zones()

            if fmt == "geojson":
                content = geo_engine.zones_to_geojson(zones).encode("utf-8")
                self._send_bytes(
                    content,
                    "application/geo+json; charset=utf-8",
                    filename="zonak.geojson",
                )
            elif fmt == "csv":
                content = ("\ufeff" + geo_engine.zones_to_csv(zones)).encode("utf-8")
                self._send_bytes(
                    content, "text/csv; charset=utf-8", filename="zonak.csv"
                )
            elif fmt == "kml":
                content = geo_engine.zones_to_kml(zones).encode("utf-8")
                self._send_bytes(
                    content,
                    "application/vnd.google-earth.kml+xml; charset=utf-8",
                    filename="zonak.kml",
                )
            else:
                self._send_json(
                    {"error": "Ismeretlen export formátum (geojson, csv, kml)"},
                    HTTPStatus.BAD_REQUEST,
                )
            return

        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except Exception as exc:
            self._send_json(
                {"error": f"Érvénytelen JSON: {exc}"}, HTTPStatus.BAD_REQUEST
            )
            return

        if path == "/api/compute-zone":
            try:
                lat = float(body["lat"])
                lon = float(body["lon"])
                radius_km = float(body.get("radius_km", 30.0))
                vertex_count = int(body.get("vertex_count", 6))
                clip_hungary = bool(body.get("clip_hungary", True))
                prefer_osrm = bool(body.get("prefer_osrm", True))

                # Fast path: re-simplify an already computed contour without hitting OSRM again
                existing_contour = body.get("raw_contour")
                if existing_contour and len(existing_contour) >= 4:
                    vertices = geo_engine.simplify_to_n_vertices(
                        existing_contour, vertex_count
                    )
                    area_km2, perimeter_km = geo_engine.polygon_metrics(vertices)
                    self._send_json(
                        {
                            "center": {"lat": round(lat, 6), "lon": round(lon, 6)},
                            "radius_km": radius_km,
                            "vertex_count": len(vertices),
                            "clip_hungary": clip_hungary,
                            "source": body.get("source", "osrm"),
                            "warning": None,
                            "raw_contour": existing_contour,
                            "vertices": vertices,
                            "area_km2": area_km2,
                            "perimeter_km": perimeter_km,
                        }
                    )
                    return

                result = geo_engine.compute_zone_polygon(
                    lat0=lat,
                    lon0=lon,
                    radius_km=radius_km,
                    vertex_count=vertex_count,
                    clip_hungary=clip_hungary,
                    prefer_osrm=prefer_osrm,
                )
                self._send_json(result)
            except KeyError as exc:
                self._send_json(
                    {"error": f"Hiányzó mező: {exc}"}, HTTPStatus.BAD_REQUEST
                )
            except Exception as exc:
                self._send_json(
                    {"error": f"Számítási hiba: {exc}"},
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                )
            return

        if path == "/api/zones":
            try:
                vertices = body.get("vertices")
                if not vertices or len(vertices) < 3:
                    self._send_json(
                        {"error": "Legalább 3 sarokpont szükséges"},
                        HTTPStatus.BAD_REQUEST,
                    )
                    return
                area_km2, perimeter_km = geo_engine.polygon_metrics(vertices)
                body["area_km2"] = area_km2
                body["perimeter_km"] = perimeter_km
                body["vertex_count"] = len(vertices)
                zone = db.create_zone(body)
                self._send_json({"zone": zone}, HTTPStatus.CREATED)
            except KeyError as exc:
                self._send_json(
                    {"error": f"Hiányzó mező: {exc}"}, HTTPStatus.BAD_REQUEST
                )
            except Exception as exc:
                self._send_json(
                    {"error": f"Mentési hiba: {exc}"},
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                )
            return

        self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/zones/"):
            zone_id = path[len("/api/zones/") :].strip("/")
            try:
                body = self._read_json_body()
            except Exception as exc:
                self._send_json(
                    {"error": f"Érvénytelen JSON: {exc}"}, HTTPStatus.BAD_REQUEST
                )
                return

            if "vertices" in body and body["vertices"]:
                area_km2, perimeter_km = geo_engine.polygon_metrics(body["vertices"])
                body["area_km2"] = area_km2
                body["perimeter_km"] = perimeter_km
                body["vertex_count"] = len(body["vertices"])

            updated = db.update_zone(zone_id, body)
            if not updated:
                self._send_json(
                    {"error": "Zóna nem található"}, HTTPStatus.NOT_FOUND
                )
                return
            self._send_json({"zone": updated})
            return

        self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/zones/"):
            zone_id = path[len("/api/zones/") :].strip("/")
            deleted = db.delete_zone(zone_id)
            if not deleted:
                self._send_json(
                    {"error": "Zóna nem található"}, HTTPStatus.NOT_FOUND
                )
                return
            self._send_json({"deleted": True, "id": zone_id})
            return

        self._send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)


def run_server(host: str = "0.0.0.0", port: int = 8080) -> None:
    db.init_db()
    httpd = ThreadingHTTPServer((host, port), ZoneAppHandler)
    print(f"Melós Térkép HU szerver elindult: http://localhost:{port}")
    print(f"Hálózati elérés (több eszközről): http://{host}:{port}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nSzerver leállítva.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    port_env = int(os.environ.get("PORT", "8080"))
    host_env = os.environ.get("HOST", "0.0.0.0")
    run_server(host=host_env, port=port_env)
