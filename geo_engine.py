import csv
import io
import json
import math
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple
from xml.sax.saxutils import escape as xml_escape

EARTH_RADIUS_KM = 6371.0088

# Simplified but geographically faithful outline of Hungary (lat, lon) in clockwise order
HUNGARY_BORDER: List[Tuple[float, float]] = [
    (47.69, 16.59),  # Sopron / Fertőrákos
    (47.82, 16.82),  # Fertő-tó észak
    (47.99, 17.16),  # Rajka (SK-AT-HU)
    (47.80, 17.68),  # Győr észak / Duna
    (47.75, 18.12),  # Komárom
    (47.80, 18.74),  # Esztergom
    (48.07, 19.07),  # Ipoly / Drégelypalánk
    (48.08, 19.30),  # Balassagyarmat
    (48.20, 19.81),  # Salgótarján észak
    (48.32, 20.30),  # Ózd észak
    (48.49, 20.55),  # Aggtelek
    (48.55, 20.90),  # Torna / Hidasnémeti nyugat
    (48.58, 21.42),  # Füzér (legészakibb pont)
    (48.40, 21.66),  # Sátoraljaújhely
    (48.41, 22.18),  # Záhony (HU-SK-UA)
    (48.23, 22.46),  # Beregsurány
    (48.10, 22.89),  # Garbolc (legkeletibb pont)
    (47.86, 22.71),  # Csengersima
    (47.56, 22.14),  # Nyírábrány
    (47.18, 21.76),  # Ártánd / Biharkeresztes
    (46.84, 21.63),  # Méhkerék
    (46.63, 21.30),  # Gyula
    (46.30, 21.15),  # Battonya
    (46.16, 20.73),  # Nagylak / Makó
    (46.12, 20.26),  # Kübekháza (HU-RO-RS)
    (46.14, 19.98),  # Röszke
    (46.08, 19.55),  # Tompa
    (45.92, 18.92),  # Hercegszántó
    (45.74, 18.43),  # Beremend (legdélibb pont)
    (45.78, 18.12),  # Drávaszabolcs
    (45.95, 17.46),  # Barcs
    (46.22, 17.00),  # Gyékényes
    (46.42, 16.71),  # Letenye
    (46.50, 16.51),  # Tornyiszentmiklós (HU-HR-SI)
    (46.78, 16.32),  # Őriszentpéter / Bajánsenye
    (46.87, 16.11),  # Felsőszölnök (legnyugatibb pont)
    (46.97, 16.26),  # Szentgotthárd
    (47.16, 16.46),  # Pornóapáti
    (47.39, 16.51),  # Kőszeg
    (47.58, 16.65),  # Sopronhorpács
]

# Simplified Lake Balaton polygon (lat, lon) for fallback water-barrier awareness
BALATON_POLYGON: List[Tuple[float, float]] = [
    (46.72, 17.25),  # Keszthely
    (46.79, 17.44),  # Szigliget
    (46.81, 17.56),  # Badacsony
    (46.87, 17.75),  # Révfülöp
    (46.92, 17.88),  # Tihany
    (46.96, 17.90),  # Balatonfüred
    (47.04, 18.08),  # Balatonkenese
    (47.00, 18.15),  # Balatonvilágos
    (46.91, 18.05),  # Siófok
    (46.86, 17.90),  # Zamárdi
    (46.80, 17.76),  # Balatonlelle
    (46.74, 17.56),  # Fonyód
    (46.71, 17.37),  # Balatonmáriafürdő
]

HUNGARY_BBOX = {
    "min_lat": 45.70,
    "max_lat": 48.62,
    "min_lon": 16.08,
    "max_lon": 22.95,
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def destination_point(
    lat: float, lon: float, bearing_deg: float, distance_km: float
) -> Tuple[float, float]:
    """Return (lat, lon) moving distance_km from (lat, lon) at bearing_deg (0=N, 90=E)."""
    ang_dist = distance_km / EARTH_RADIUS_KM
    bearing = math.radians(bearing_deg)
    lat1 = math.radians(lat)
    lon1 = math.radians(lon)

    lat2 = math.asin(
        math.sin(lat1) * math.cos(ang_dist)
        + math.cos(lat1) * math.sin(ang_dist) * math.cos(bearing)
    )
    lon2 = lon1 + math.atan2(
        math.sin(bearing) * math.sin(ang_dist) * math.cos(lat1),
        math.cos(ang_dist) - math.sin(lat1) * math.sin(lat2),
    )
    return (math.degrees(lat2), math.degrees(lon2))


def bearing_degrees(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dlam = math.radians(lon2 - lon1)
    y = math.sin(dlam) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(dlam)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def angular_diff_deg(a: float, b: float) -> float:
    d = abs(a - b) % 360.0
    return 360.0 - d if d > 180.0 else d


def point_in_polygon(
    lat: float, lon: float, polygon: List[Tuple[float, float]]
) -> bool:
    inside = False
    n = len(polygon)
    j = n - 1
    for i in range(n):
        yi, xi = polygon[i]
        yj, xj = polygon[j]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi
        ):
            inside = not inside
        j = i
    return inside


def _to_local_km(
    lat: float, lon: float, ref_lat: float, ref_lon: float
) -> Tuple[float, float]:
    cos_lat = math.cos(math.radians(ref_lat))
    x = (lon - ref_lon) * 111.320 * cos_lat
    y = (lat - ref_lat) * 110.574
    return (x, y)


def _ray_segment_intersection_t(
    dx: float, dy: float, x1: float, y1: float, x2: float, y2: float
) -> Optional[float]:
    """Ray from (0,0) in unit direction (dx, dy) vs segment (x1,y1)-(x2,y2). Returns t >= 0."""
    sx, sy = x2 - x1, y2 - y1
    denom = dx * sy - dy * sx
    if abs(denom) < 1e-12:
        return None
    t = (x1 * sy - y1 * sx) / denom
    u = (x1 * dy - y1 * dx) / denom
    if t >= 0.0 and 0.0 <= u <= 1.0:
        return t
    return None


def ray_polygon_first_intersection_km(
    lat0: float,
    lon0: float,
    bearing_deg: float,
    polygon: List[Tuple[float, float]],
    max_km: float,
) -> Optional[float]:
    """Distance in km along bearing_deg from (lat0, lon0) to nearest edge of polygon <= max_km."""
    rad = math.radians(bearing_deg)
    dx = math.sin(rad)
    dy = math.cos(rad)
    local_pts = [_to_local_km(p[0], p[1], lat0, lon0) for p in polygon]
    best: Optional[float] = None
    n = len(local_pts)
    for i in range(n):
        x1, y1 = local_pts[i]
        x2, y2 = local_pts[(i + 1) % n]
        t = _ray_segment_intersection_t(dx, dy, x1, y1, x2, y2)
        if t is not None and 0.05 < t <= max_km:
            if best is None or t < best:
                best = t
    return best


def polygon_metrics(vertices: List[Dict[str, float]]) -> Tuple[float, float]:
    """Return (area_km2, perimeter_km) for a list of {'lat': ..., 'lon': ...} vertices."""
    n = len(vertices)
    if n < 3:
        return (0.0, 0.0)

    ref_lat = sum(v["lat"] for v in vertices) / n
    ref_lon = sum(v["lon"] for v in vertices) / n
    pts = [_to_local_km(v["lat"], v["lon"], ref_lat, ref_lon) for v in vertices]

    area2 = 0.0
    perim = 0.0
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        area2 += x1 * y2 - x2 * y1
        v1 = vertices[i]
        v2 = vertices[(i + 1) % n]
        perim += haversine_km(v1["lat"], v1["lon"], v2["lat"], v2["lon"])

    return (round(abs(area2) * 0.5, 2), round(perim, 2))


def simplify_to_n_vertices(
    contour: List[Dict[str, float]], target_n: int
) -> List[Dict[str, float]]:
    """
    Simplify a closed polygon contour to exactly target_n vertices (4, 5, or 6)
    using Visvalingam-Whyatt iterative minimum-triangle-area elimination on a closed ring.
    Guarantees a non-self-intersecting polygon preserving the sharpest directional features.
    """
    target_n = max(4, min(6, int(target_n)))
    if len(contour) <= target_n:
        return [
            {"lat": round(p["lat"], 6), "lon": round(p["lon"], 6)}
            for p in contour
        ]

    ref_lat = sum(p["lat"] for p in contour) / len(contour)
    ref_lon = sum(p["lon"] for p in contour) / len(contour)

    ring = [
        {
            "lat": p["lat"],
            "lon": p["lon"],
            "xy": _to_local_km(p["lat"], p["lon"], ref_lat, ref_lon),
        }
        for p in contour
    ]

    def tri_area(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
        return abs(
            (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
            * 0.5
        )

    while len(ring) > target_n:
        m = len(ring)
        min_idx = 0
        min_area = float("inf")
        for i in range(m):
            a = ring[(i - 1) % m]["xy"]
            b = ring[i]["xy"]
            c = ring[(i + 1) % m]["xy"]
            area = tri_area(a, b, c)
            if area < min_area:
                min_area = area
                min_idx = i
        ring.pop(min_idx)

    return [
        {"lat": round(p["lat"], 6), "lon": round(p["lon"], 6)} for p in ring
    ]


def _ssl_context() -> ssl.SSLContext:
    for ca_path in (
        os.environ.get("SSL_CERT_FILE"),
        "/etc/ssl/cert.pem",
        "/etc/ssl/certs/ca-certificates.crt",
    ):
        if ca_path and os.path.isfile(ca_path):
            return ssl.create_default_context(cafile=ca_path)
    try:
        import certifi  # type: ignore

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def _http_get_json(url: str, timeout: float = 12.0) -> Any:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "MelosTerkepHU/1.0 (Hungary 30km Zone Planner)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw)


def _compute_ray_max_km(
    lat0: float, lon0: float, bearing_deg: float, radius_km: float, clip_hungary: bool
) -> float:
    max_km = radius_km
    if clip_hungary and point_in_polygon(lat0, lon0, HUNGARY_BORDER):
        border_hit = ray_polygon_first_intersection_km(
            lat0, lon0, bearing_deg, HUNGARY_BORDER, radius_km * 1.05
        )
        if border_hit is not None:
            max_km = min(max_km, max(1.0, border_hit * 0.985))
    return max_km


def compute_osrm_contour(
    lat0: float,
    lon0: float,
    radius_km: float = 30.0,
    clip_hungary: bool = True,
    num_rays: int = 24,
    osrm_base_url: str = "https://router.project-osrm.org",
    timeout: float = 12.0,
) -> List[Dict[str, float]]:
    """
    Compute a realistic road-distance reachability contour (~radius_km driving distance)
    using a single OSRM /table/v1/driving/ batch request (24 rays x 4 radial steps = 96 targets).
    """
    fractions = (0.32, 0.56, 0.78, 0.96)
    bearings = [i * (360.0 / num_rays) for i in range(num_rays)]

    coords: List[Tuple[float, float]] = [(lat0, lon0)]  # index 0 = source
    ray_samples: List[List[Tuple[int, float]]] = []  # per ray: [(coord_idx, straight_km), ...]
    ray_max_kms: List[float] = []

    for b in bearings:
        max_km = _compute_ray_max_km(lat0, lon0, b, radius_km, clip_hungary)
        ray_max_kms.append(max_km)
        samples: List[Tuple[int, float]] = []
        for f in fractions:
            d_km = max(0.8, max_km * f)
            p_lat, p_lon = destination_point(lat0, lon0, b, d_km)
            idx = len(coords)
            coords.append((p_lat, p_lon))
            samples.append((idx, d_km))
        ray_samples.append(samples)

    coord_str = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in coords)
    url = f"{osrm_base_url.rstrip('/')}/table/v1/driving/{coord_str}?sources=0&annotations=distance"

    data = _http_get_json(url, timeout=timeout)
    if data.get("code") != "Ok" or not data.get("distances"):
        raise RuntimeError(f"OSRM returned error: {data.get('code')}")

    row_distances = data["distances"][0]
    destinations = data.get("destinations", [])
    target_m = radius_km * 1000.0

    contour: List[Dict[str, float]] = []

    for r_idx, b in enumerate(bearings):
        max_km = ray_max_kms[r_idx]
        valid: List[Tuple[float, float]] = []  # (straight_km, road_m)

        for coord_idx, d_km in ray_samples[r_idx]:
            road_m = row_distances[coord_idx]
            if road_m is None:
                continue
            # Check snap quality (avoid points snapped across Balaton/rivers far from target)
            if coord_idx < len(destinations):
                dest_info = destinations[coord_idx]
                snap_dist_m = dest_info.get("distance", 0.0)
                if snap_dist_m > 4500.0:
                    continue
                loc = dest_info.get("location")
                if loc and len(loc) == 2:
                    s_lon, s_lat = loc[0], loc[1]
                    if haversine_km(lat0, lon0, s_lat, s_lon) > 1.5:
                        s_bearing = bearing_degrees(lat0, lon0, s_lat, s_lon)
                        if angular_diff_deg(b, s_bearing) > 28.0:
                            continue
            valid.append((d_km, float(road_m)))

        chosen_km: float
        if not valid:
            # Unreachable ray (e.g. water/border right next to center)
            chosen_km = min(max_km, max(1.5, radius_km * 0.25))
        else:
            # Find last point <= target_m and first point > target_m
            under = [p for p in valid if p[1] <= target_m]
            over = [p for p in valid if p[1] > target_m]

            if under and over:
                d_u, r_u = under[-1]
                # Find the closest over-point after d_u
                over_after = [p for p in over if p[0] >= d_u]
                if over_after:
                    d_o, r_o = over_after[0]
                    denom = max(1.0, r_o - r_u)
                    t = max(0.0, min(1.0, (target_m - r_u) / denom))
                    chosen_km = d_u + t * (d_o - d_u)
                else:
                    chosen_km = d_u
            elif under and not over:
                # Even the furthest sample was within target_m road distance
                d_u, r_u = under[-1]
                if r_u > 100.0:
                    extrap = d_u * (target_m / r_u)
                    chosen_km = min(max_km, extrap)
                else:
                    chosen_km = min(max_km, d_u)
            else:
                # Even the nearest sample exceeded target_m road distance
                d_o, r_o = over[0]
                ratio = target_m / max(1.0, r_o)
                chosen_km = max(1.5, min(d_o, d_o * ratio))

        chosen_km = max(1.0, min(max_km, chosen_km))
        p_lat, p_lon = destination_point(lat0, lon0, b, chosen_km)
        contour.append({"lat": round(p_lat, 6), "lon": round(p_lon, 6)})

    return contour


def compute_fallback_contour(
    lat0: float,
    lon0: float,
    radius_km: float = 30.0,
    clip_hungary: bool = True,
    num_rays: int = 24,
) -> List[Dict[str, float]]:
    """
    Offline/fallback contour when OSRM is unavailable:
    Applies realistic road-tortuosity (~0.82x), clips to Hungary's border,
    and stops at Lake Balaton's shoreline if a ray crosses the lake.
    """
    bearings = [i * (360.0 / num_rays) for i in range(num_rays)]
    contour: List[Dict[str, float]] = []
    inside_balaton = point_in_polygon(lat0, lon0, BALATON_POLYGON)

    for b in bearings:
        max_km = _compute_ray_max_km(lat0, lon0, b, radius_km, clip_hungary)
        # Road tortuosity factor (~0.78 - 0.86 depending on direction)
        tortuosity = 0.82 + 0.04 * math.sin(math.radians(b * 3.0 + lat0 * 10.0))
        d_km = min(max_km, radius_km * tortuosity)

        if not inside_balaton:
            lake_hit = ray_polygon_first_intersection_km(
                lat0, lon0, b, BALATON_POLYGON, d_km
            )
            if lake_hit is not None:
                d_km = max(1.0, lake_hit * 0.96)

        p_lat, p_lon = destination_point(lat0, lon0, b, d_km)
        contour.append({"lat": round(p_lat, 6), "lon": round(p_lon, 6)})

    return contour


def compute_zone_polygon(
    lat0: float,
    lon0: float,
    radius_km: float = 30.0,
    vertex_count: int = 6,
    clip_hungary: bool = True,
    prefer_osrm: bool = True,
) -> Dict[str, Any]:
    """
    High-level entry point: computes the raw ~radius_km road reachability contour
    and simplifies it to an optimal 4, 5, or 6-vertex polygon.
    """
    vertex_count = max(4, min(6, int(vertex_count)))
    radius_km = max(3.0, min(150.0, float(radius_km)))

    source = "osrm"
    warning: Optional[str] = None
    if prefer_osrm:
        try:
            raw_contour = compute_osrm_contour(
                lat0, lon0, radius_km=radius_km, clip_hungary=clip_hungary
            )
        except Exception as exc:
            source = "fallback"
            warning = f"OSRM közúti szerver nem elérhető ({exc}), helyi földrajzi becslés használva."
            raw_contour = compute_fallback_contour(
                lat0, lon0, radius_km=radius_km, clip_hungary=clip_hungary
            )
    else:
        source = "fallback"
        raw_contour = compute_fallback_contour(
            lat0, lon0, radius_km=radius_km, clip_hungary=clip_hungary
        )

    vertices = simplify_to_n_vertices(raw_contour, vertex_count)
    area_km2, perimeter_km = polygon_metrics(vertices)

    return {
        "center": {"lat": round(lat0, 6), "lon": round(lon0, 6)},
        "radius_km": radius_km,
        "vertex_count": len(vertices),
        "clip_hungary": clip_hungary,
        "source": source,
        "warning": warning,
        "raw_contour": raw_contour,
        "vertices": vertices,
        "area_km2": area_km2,
        "perimeter_km": perimeter_km,
    }


def geocode_hungary(query: str, limit: int = 6) -> List[Dict[str, Any]]:
    """Search addresses in Hungary via OpenStreetMap Nominatim."""
    q = query.strip()
    if not q:
        return []
    params = urllib.parse.urlencode(
        {
            "q": q,
            "format": "jsonv2",
            "countrycodes": "hu",
            "addressdetails": "1",
            "accept-language": "hu",
            "limit": str(limit),
        }
    )
    url = f"https://nominatim.openstreetmap.org/search?{params}"
    items = _http_get_json(url, timeout=8.0)
    results = []
    for it in items:
        results.append(
            {
                "display_name": it.get("display_name", ""),
                "lat": float(it["lat"]),
                "lon": float(it["lon"]),
                "type": it.get("type", ""),
            }
        )
    return results


def reverse_geocode_hungary(lat: float, lon: float) -> str:
    """Resolve a human-readable Hungarian place name for (lat, lon)."""
    params = urllib.parse.urlencode(
        {
            "lat": f"{lat:.6f}",
            "lon": f"{lon:.6f}",
            "format": "jsonv2",
            "accept-language": "hu",
            "zoom": "12",
        }
    )
    url = f"https://nominatim.openstreetmap.org/reverse?{params}"
    data = _http_get_json(url, timeout=6.0)
    addr = data.get("address", {})
    place = (
        addr.get("city")
        or addr.get("town")
        or addr.get("village")
        or addr.get("municipality")
        or addr.get("county")
        or data.get("display_name", "")
    )
    road = addr.get("road")
    if road and place and road not in place:
        return f"{place}, {road}"
    return place or f"{lat:.5f}, {lon:.5f}"


# --- Export Helpers ---


def zones_to_geojson(zones: List[Dict[str, Any]]) -> str:
    features = []
    for z in zones:
        ring = [[v["lon"], v["lat"]] for v in z["vertices"]]
        if ring and ring[0] != ring[-1]:
            ring.append(ring[0])
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": z["id"],
                    "name": z["name"],
                    "address": z.get("address", ""),
                    "radius_km": z["radius_km"],
                    "vertex_count": len(z["vertices"]),
                    "area_km2": z.get("area_km2", 0),
                    "perimeter_km": z.get("perimeter_km", 0),
                    "color": z.get("color", "#2563eb"),
                    "source": z.get("source", "osrm"),
                    "notes": z.get("notes", ""),
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [ring],
                },
            }
        )
    return json.dumps(
        {"type": "FeatureCollection", "features": features},
        ensure_ascii=False,
        indent=2,
    )


def zones_to_csv(zones: List[Dict[str, Any]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "zona_nev",
            "cim",
            "kozpont_lat",
            "kozpont_lon",
            "sugar_km",
            "terulet_km2",
            "sarokpont_sorszam",
            "lat",
            "lon",
        ]
    )
    for z in zones:
        c = z["center"]
        for idx, v in enumerate(z["vertices"], start=1):
            writer.writerow(
                [
                    z["name"],
                    z.get("address", ""),
                    f"{c['lat']:.6f}",
                    f"{c['lon']:.6f}",
                    z["radius_km"],
                    z.get("area_km2", 0),
                    idx,
                    f"{v['lat']:.6f}",
                    f"{v['lon']:.6f}",
                ]
            )
    return buf.getvalue()


def _hex_to_kml_color(hex_color: str, alpha_hex: str = "66") -> str:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        h = "2563eb"
    rr, gg, bb = h[0:2], h[2:4], h[4:6]
    return f"{alpha_hex}{bb}{gg}{rr}"


def zones_to_kml(zones: List[Dict[str, Any]]) -> str:
    placemarks = []
    for z in zones:
        name = xml_escape(z["name"])
        desc = xml_escape(
            f"{z.get('address', '')} | ~{z['radius_km']} km | {len(z['vertices'])} sarokpont | {z.get('area_km2', 0)} km²"
        )
        fill_col = _hex_to_kml_color(z.get("color", "#2563eb"), "55")
        line_col = _hex_to_kml_color(z.get("color", "#2563eb"), "ff")

        ring = list(z["vertices"])
        if ring:
            ring.append(ring[0])
        coord_text = " ".join(f"{v['lon']:.6f},{v['lat']:.6f},0" for v in ring)

        placemarks.append(
            f"""  <Placemark>
    <name>{name}</name>
    <description>{desc}</description>
    <Style>
      <LineStyle><color>{line_col}</color><width>3</width></LineStyle>
      <PolyStyle><color>{fill_col}</color></PolyStyle>
    </Style>
    <Polygon>
      <outerBoundaryIs>
        <LinearRing>
          <coordinates>{coord_text}</coordinates>
        </LinearRing>
      </outerBoundaryIs>
    </Polygon>
  </Placemark>"""
        )

    body = "\n".join(placemarks)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>Magyarország 30 km-es zónák</name>
{body}
</Document>
</kml>
"""
