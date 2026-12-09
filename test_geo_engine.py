import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import db
import geo_engine


class TestGeoEngine(unittest.TestCase):
    def test_hungary_point_in_polygon(self):
        # Budapest, Debrecen, Szeged -> inside
        self.assertTrue(geo_engine.point_in_polygon(47.4979, 19.0402, geo_engine.HUNGARY_BORDER))
        self.assertTrue(geo_engine.point_in_polygon(47.5316, 21.6273, geo_engine.HUNGARY_BORDER))
        self.assertTrue(geo_engine.point_in_polygon(46.2530, 20.1414, geo_engine.HUNGARY_BORDER))
        # Vienna, Bratislava -> outside
        self.assertFalse(geo_engine.point_in_polygon(48.2082, 16.3738, geo_engine.HUNGARY_BORDER))
        self.assertFalse(geo_engine.point_in_polygon(48.1486, 17.1077, geo_engine.HUNGARY_BORDER))

    def test_simplify_to_4_5_6_vertices(self):
        contour = geo_engine.compute_fallback_contour(47.4979, 19.0402, radius_km=30.0)
        self.assertEqual(len(contour), 24)
        for n in (4, 5, 6):
            verts = geo_engine.simplify_to_n_vertices(contour, n)
            self.assertEqual(len(verts), n)
            area, perim = geo_engine.polygon_metrics(verts)
            self.assertGreater(area, 500.0)
            self.assertGreater(perim, 80.0)

    def test_border_clipping_near_szeged(self):
        # Szeged is close to southern border; rays south shouldn't go 30 km into Serbia
        res = geo_engine.compute_zone_polygon(
            46.2530, 20.1414, radius_km=30.0, vertex_count=6, clip_hungary=True, prefer_osrm=False
        )
        for v in res["vertices"]:
            self.assertGreaterEqual(v["lat"], 46.05)

    def test_osrm_interpolation_mocked(self):
        # Mock OSRM returning linear road_distance = 1.25 * straight_line_distance
        def fake_http_get(url: str, timeout: float = 12.0):
            # Extract coords count
            path_part = url.split("/table/v1/driving/")[1].split("?")[0]
            pairs = path_part.split(";")
            lon0, lat0 = map(float, pairs[0].split(","))
            distances = [0.0]
            destinations = [{"location": [lon0, lat0], "distance": 5.0}]
            for p in pairs[1:]:
                lon, lat = map(float, p.split(","))
                d_km = geo_engine.haversine_km(lat0, lon0, lat, lon)
                distances.append(d_km * 1250.0)  # 1.25x road factor
                destinations.append({"location": [lon, lat], "distance": 50.0})
            return {"code": "Ok", "distances": [distances], "destinations": destinations}

        with mock.patch.object(geo_engine, "_http_get_json", side_effect=fake_http_get):
            res = geo_engine.compute_zone_polygon(
                47.4979, 19.0402, radius_km=30.0, vertex_count=5, prefer_osrm=True
            )
            self.assertEqual(res["source"], "osrm")
            self.assertEqual(len(res["vertices"]), 5)
            # With 1.25x road factor, 30 km road distance ~ 24 km straight line
            for v in res["vertices"]:
                d = geo_engine.haversine_km(47.4979, 19.0402, v["lat"], v["lon"])
                self.assertAlmostEqual(d, 24.0, delta=2.0)

    def test_db_crud_and_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "test.db"
            db.init_db(db_path)

            res = geo_engine.compute_zone_polygon(
                47.4979, 19.0402, radius_km=30.0, vertex_count=4, prefer_osrm=False
            )
            created = db.create_zone(
                {
                    "name": "Budapest teszt",
                    "address": "Budapest",
                    "center": res["center"],
                    "radius_km": 30.0,
                    "vertex_count": 4,
                    "color": "#2563eb",
                    "vertices": res["vertices"],
                    "raw_contour": res["raw_contour"],
                    "area_km2": res["area_km2"],
                    "perimeter_km": res["perimeter_km"],
                },
                db_path=db_path,
            )
            self.assertEqual(created["name"], "Budapest teszt")
            self.assertEqual(len(db.list_zones(db_path)), 1)

            updated = db.update_zone(created["id"], {"name": "BP Módosított"}, db_path=db_path)
            self.assertIsNotNone(updated)
            self.assertEqual(updated["name"], "BP Módosított")

            # Test exports
            gj = json.loads(geo_engine.zones_to_geojson([updated]))
            self.assertEqual(gj["type"], "FeatureCollection")
            self.assertEqual(len(gj["features"][0]["geometry"]["coordinates"][0]), 5)  # closed ring

            csv_out = geo_engine.zones_to_csv([updated])
            self.assertIn("BP Módosított", csv_out)
            self.assertEqual(len(csv_out.strip().splitlines()), 5)  # header + 4 vertices

            kml_out = geo_engine.zones_to_kml([updated])
            self.assertIn("<Polygon>", kml_out)
            self.assertIn("BP Módosított", kml_out)

            self.assertTrue(db.delete_zone(created["id"], db_path=db_path))
            self.assertEqual(len(db.list_zones(db_path)), 0)


if __name__ == "__main__":
    unittest.main()
