// Client-side Geo Engine for Melós Térkép HU
// Works 100% in-browser (GitHub Pages & local) using OSRM + Photon + Nominatim

window.ZoneGeo = (() => {
  const EARTH_RADIUS_KM = 6371.0088;

  const HUNGARY_BORDER = [
    [47.69, 16.59],
    [47.82, 16.82],
    [47.99, 17.16],
    [47.80, 17.68],
    [47.75, 18.12],
    [47.80, 18.74],
    [48.07, 19.07],
    [48.08, 19.30],
    [48.20, 19.81],
    [48.32, 20.30],
    [48.49, 20.55],
    [48.55, 20.90],
    [48.58, 21.42],
    [48.40, 21.66],
    [48.41, 22.18],
    [48.23, 22.46],
    [48.10, 22.89],
    [47.86, 22.71],
    [47.56, 22.14],
    [47.18, 21.76],
    [46.84, 21.63],
    [46.63, 21.30],
    [46.30, 21.15],
    [46.16, 20.73],
    [46.12, 20.26],
    [46.14, 19.98],
    [46.08, 19.55],
    [45.92, 18.92],
    [45.74, 18.43],
    [45.78, 18.12],
    [45.95, 17.46],
    [46.22, 17.00],
    [46.42, 16.71],
    [46.50, 16.51],
    [46.78, 16.32],
    [46.87, 16.11],
    [46.97, 16.26],
    [47.16, 16.46],
    [47.39, 16.51],
    [47.58, 16.65],
  ];

  const BALATON_POLYGON = [
    [46.72, 17.25],
    [46.79, 17.44],
    [46.81, 17.56],
    [46.87, 17.75],
    [46.92, 17.88],
    [46.96, 17.90],
    [47.04, 18.08],
    [47.00, 18.15],
    [46.91, 18.05],
    [46.86, 17.90],
    [46.80, 17.76],
    [46.74, 17.56],
    [46.71, 17.37],
  ];

  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;

  function haversineKm(lat1, lon1, lat2, lon2) {
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function destinationPoint(lat, lon, bearingDeg, distanceKm) {
    const ang = distanceKm / EARTH_RADIUS_KM;
    const b = toRad(bearingDeg);
    const lat1 = toRad(lat);
    const lon1 = toRad(lon);
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(ang) +
        Math.cos(lat1) * Math.sin(ang) * Math.cos(b)
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(b) * Math.sin(ang) * Math.cos(lat1),
        Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2)
      );
    return [toDeg(lat2), toDeg(lon2)];
  }

  function bearingDegrees(lat1, lon1, lat2, lon2) {
    const p1 = toRad(lat1);
    const p2 = toRad(lat2);
    const dLon = toRad(lon2 - lon1);
    const y = Math.sin(dLon) * Math.cos(p2);
    const x =
      Math.cos(p1) * Math.sin(p2) -
      Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function angularDiffDeg(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }

  function pointInPolygon(lat, lon, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [yi, xi] = polygon[i];
      const [yj, xj] = polygon[j];
      if (
        yi > lat !== yj > lat &&
        lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi
      ) {
        inside = !inside;
      }
    }
    return inside;
  }

  function toLocalKm(lat, lon, refLat, refLon) {
    const cosLat = Math.cos(toRad(refLat));
    return [(lon - refLon) * 111.32 * cosLat, (lat - refLat) * 110.574];
  }

  function raySegmentIntersectionT(dx, dy, x1, y1, x2, y2) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-12) return null;
    const t = (x1 * sy - y1 * sx) / denom;
    const u = (x1 * dy - y1 * dx) / denom;
    if (t >= 0 && u >= 0 && u <= 1) return t;
    return null;
  }

  function rayPolygonFirstIntersectionKm(lat0, lon0, bearingDeg, polygon, maxKm) {
    const rad = toRad(bearingDeg);
    const dx = Math.sin(rad);
    const dy = Math.cos(rad);
    const localPts = polygon.map((p) => toLocalKm(p[0], p[1], lat0, lon0));
    let best = null;
    for (let i = 0; i < localPts.length; i++) {
      const [x1, y1] = localPts[i];
      const [x2, y2] = localPts[(i + 1) % localPts.length];
      const t = raySegmentIntersectionT(dx, dy, x1, y1, x2, y2);
      if (t !== null && t > 0.05 && t <= maxKm) {
        if (best === null || t < best) best = t;
      }
    }
    return best;
  }

  function polygonMetrics(vertices) {
    const n = vertices.length;
    if (n < 3) return { area_km2: 0, perimeter_km: 0 };
    const refLat = vertices.reduce((s, v) => s + v.lat, 0) / n;
    const refLon = vertices.reduce((s, v) => s + v.lon, 0) / n;
    const pts = vertices.map((v) => toLocalKm(v.lat, v.lon, refLat, refLon));
    let area2 = 0;
    let perim = 0;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % n];
      area2 += x1 * y2 - x2 * y1;
      const v1 = vertices[i];
      const v2 = vertices[(i + 1) % n];
      perim += haversineKm(v1.lat, v1.lon, v2.lat, v2.lon);
    }
    return {
      area_km2: Number((Math.abs(area2) * 0.5).toFixed(2)),
      perimeter_km: Number(perim.toFixed(2)),
    };
  }

  function simplifyToNVertices(contour, targetN) {
    const n = Math.max(4, Math.min(6, Number(targetN) || 6));
    if (contour.length <= n) {
      return contour.map((p) => ({
        lat: Number(p.lat.toFixed(6)),
        lon: Number(p.lon.toFixed(6)),
      }));
    }
    const refLat = contour.reduce((s, p) => s + p.lat, 0) / contour.length;
    const refLon = contour.reduce((s, p) => s + p.lon, 0) / contour.length;
    const ring = contour.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      xy: toLocalKm(p.lat, p.lon, refLat, refLon),
    }));

    const triArea = (a, b, c) =>
      Math.abs(
        (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])) *
          0.5
      );

    while (ring.length > n) {
      const m = ring.length;
      let minIdx = 0;
      let minArea = Infinity;
      for (let i = 0; i < m; i++) {
        const a = ring[(i - 1 + m) % m].xy;
        const b = ring[i].xy;
        const c = ring[(i + 1) % m].xy;
        const area = triArea(a, b, c);
        if (area < minArea) {
          minArea = area;
          minIdx = i;
        }
      }
      ring.splice(minIdx, 1);
    }

    return ring.map((p) => ({
      lat: Number(p.lat.toFixed(6)),
      lon: Number(p.lon.toFixed(6)),
    }));
  }

  function computeRayMaxKm(lat0, lon0, bearingDeg, radiusKm, clipHungary) {
    let maxKm = radiusKm;
    if (clipHungary && pointInPolygon(lat0, lon0, HUNGARY_BORDER)) {
      const hit = rayPolygonFirstIntersectionKm(
        lat0,
        lon0,
        bearingDeg,
        HUNGARY_BORDER,
        radiusKm * 1.05
      );
      if (hit !== null) {
        maxKm = Math.min(maxKm, Math.max(1.0, hit * 0.985));
      }
    }
    return maxKm;
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 2800, externalSignal = null) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Aborted", "AbortError");
      }
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  async function computeOsrmContour(lat0, lon0, radiusKm = 30, clipHungary = true, numRays = 12) {
    // 12 rays x 2 radial steps + 1 source = 25 coords (4x faster than 97 coords!)
    const fractions = [0.62, 0.92];
    const bearings = Array.from({ length: numRays }, (_, i) => i * (360 / numRays));
    const coords = [[lat0, lon0]];
    const raySamples = [];
    const rayMaxKms = [];

    for (const b of bearings) {
      const maxKm = computeRayMaxKm(lat0, lon0, b, radiusKm, clipHungary);
      rayMaxKms.push(maxKm);
      const samples = [];
      for (const f of fractions) {
        const dKm = Math.max(0.8, maxKm * f);
        const pt = destinationPoint(lat0, lon0, b, dKm);
        const idx = coords.length;
        coords.push(pt);
        samples.push([idx, dKm]);
      }
      raySamples.push(samples);
    }

    const coordStr = coords
      .map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`)
      .join(";");
    const url = `https://router.project-osrm.org/table/v1/driving/${coordStr}?sources=0&annotations=distance`;

    const data = await fetchJsonWithTimeout(url, 3800);

    if (data.code !== "Ok" || !data.distances || !data.distances[0]) {
      throw new Error(`OSRM hiba: ${data.code || "ismeretlen"}`);
    }

    const rowDist = data.distances[0];
    const destinations = data.destinations || [];
    const targetM = radiusKm * 1000;
    const contour = [];

    for (let rIdx = 0; rIdx < bearings.length; rIdx++) {
      const b = bearings[rIdx];
      const maxKm = rayMaxKms[rIdx];
      const valid = [];

      for (const [coordIdx, dKm] of raySamples[rIdx]) {
        const roadM = rowDist[coordIdx];
        if (roadM === null || roadM === undefined) continue;
        if (coordIdx < destinations.length) {
          const dInfo = destinations[coordIdx];
          if ((dInfo.distance || 0) > 4500) continue;
          if (dInfo.location && dInfo.location.length === 2) {
            const [sLon, sLat] = dInfo.location;
            if (haversineKm(lat0, lon0, sLat, sLon) > 1.5) {
              const sBearing = bearingDegrees(lat0, lon0, sLat, sLon);
              if (angularDiffDeg(b, sBearing) > 30) continue;
            }
          }
        }
        valid.push([dKm, Number(roadM)]);
      }

      let chosenKm;
      if (!valid.length) {
        chosenKm = Math.min(maxKm, Math.max(1.5, radiusKm * 0.25));
      } else {
        const under = valid.filter((p) => p[1] <= targetM);
        const over = valid.filter((p) => p[1] > targetM);
        if (under.length && over.length) {
          const [dU, rU] = under[under.length - 1];
          const overAfter = over.filter((p) => p[0] >= dU);
          if (overAfter.length) {
            const [dO, rO] = overAfter[0];
            const t = Math.max(0, Math.min(1, (targetM - rU) / Math.max(1, rO - rU)));
            chosenKm = dU + t * (dO - dU);
          } else {
            chosenKm = dU;
          }
        } else if (under.length && !over.length) {
          const [dU, rU] = under[under.length - 1];
          chosenKm = rU > 100 ? Math.min(maxKm, dU * (targetM / rU)) : Math.min(maxKm, dU);
        } else {
          const [dO, rO] = over[0];
          chosenKm = Math.max(1.5, Math.min(dO, dO * (targetM / Math.max(1, rO))));
        }
      }

      chosenKm = Math.max(1.0, Math.min(maxKm, chosenKm));
      const [pLat, pLon] = destinationPoint(lat0, lon0, b, chosenKm);
      contour.push({
        lat: Number(pLat.toFixed(6)),
        lon: Number(pLon.toFixed(6)),
      });
    }

    return contour;
  }

  function computeFallbackContour(lat0, lon0, radiusKm = 30, clipHungary = true, numRays = 24) {
    const bearings = Array.from({ length: numRays }, (_, i) => i * (360 / numRays));
    const insideBalaton = pointInPolygon(lat0, lon0, BALATON_POLYGON);
    return bearings.map((b) => {
      const maxKm = computeRayMaxKm(lat0, lon0, b, radiusKm, clipHungary);
      const tortuosity = 0.82 + 0.04 * Math.sin(toRad(b * 3 + lat0 * 10));
      let dKm = Math.min(maxKm, radiusKm * tortuosity);
      if (!insideBalaton) {
        const hit = rayPolygonFirstIntersectionKm(lat0, lon0, b, BALATON_POLYGON, dKm);
        if (hit !== null) dKm = Math.max(1.0, hit * 0.96);
      }
      const [pLat, pLon] = destinationPoint(lat0, lon0, b, dKm);
      return {
        lat: Number(pLat.toFixed(6)),
        lon: Number(pLon.toFixed(6)),
      };
    });
  }

  function computeInstantZonePolygon({
    lat,
    lon,
    radius_km = 30,
    vertex_count = 6,
    clip_hungary = true,
  }) {
    const targetN = Math.max(4, Math.min(6, Number(vertex_count) || 6));
    const radKm = Math.max(3, Math.min(150, Number(radius_km) || 30));
    const contour = computeFallbackContour(lat, lon, radKm, clip_hungary, 24);
    const vertices = simplifyToNVertices(contour, targetN);
    const metrics = polygonMetrics(vertices);
    return {
      center: { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) },
      radius_km: radKm,
      vertex_count: vertices.length,
      clip_hungary,
      source: "fallback",
      warning: null,
      raw_contour: contour,
      vertices,
      ...metrics,
    };
  }

  async function computeZonePolygon({
    lat,
    lon,
    radius_km = 30,
    vertex_count = 6,
    clip_hungary = true,
    prefer_osrm = true,
    raw_contour = null,
    source = "osrm",
  }) {
    const targetN = Math.max(4, Math.min(6, Number(vertex_count) || 6));
    const radKm = Math.max(3, Math.min(150, Number(radius_km) || 30));

    if (raw_contour && raw_contour.length >= 4) {
      const vertices = simplifyToNVertices(raw_contour, targetN);
      const metrics = polygonMetrics(vertices);
      return {
        center: { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) },
        radius_km: radKm,
        vertex_count: vertices.length,
        clip_hungary,
        source,
        warning: null,
        raw_contour,
        vertices,
        ...metrics,
      };
    }

    let contour;
    let usedSource = "osrm";
    let warning = null;
    if (prefer_osrm) {
      try {
        contour = await computeOsrmContour(lat, lon, radKm, clip_hungary, 12);
      } catch (err) {
        usedSource = "fallback";
        warning = `OSRM közúti szerver lassú/nem elérhető (${err.message}), helyi földrajzi becslés használva.`;
        contour = computeFallbackContour(lat, lon, radKm, clip_hungary, 24);
      }
    } else {
      usedSource = "fallback";
      contour = computeFallbackContour(lat, lon, radKm, clip_hungary, 24);
    }

    const vertices = simplifyToNVertices(contour, targetN);
    const metrics = polygonMetrics(vertices);
    return {
      center: { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) },
      radius_km: radKm,
      vertex_count: vertices.length,
      clip_hungary,
      source: usedSource,
      warning,
      raw_contour: contour,
      vertices,
      ...metrics,
    };
  }

  // --- Fast Hungarian Geocoding & Autocomplete (Local + Open-Meteo + Nominatim + Photon) ---

  const searchCache = new Map();

  function formatPhotonFeature(f) {
    const p = f.properties || {};
    const [lon, lat] = f.geometry.coordinates;

    const city = p.city || p.town || p.village || p.municipality || p.locality || "";
    const street = p.street || "";
    const house = p.housenumber || "";
    const name = p.name || "";
    const postcode = p.postcode || "";
    const district = p.district || "";
    const county = p.county || p.state || "";

    let streetPart = "";
    if (street && house) {
      streetPart = `${street} ${house}.`;
    } else if (street) {
      streetPart = street;
    } else if (name && name !== city) {
      streetPart = house ? `${name} ${house}.` : name;
    }

    let title = "";
    if (city && streetPart) {
      title = `${city}, ${streetPart}`;
    } else if (city) {
      title = city;
    } else if (streetPart) {
      title = streetPart;
    } else {
      title = name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }

    const subParts = [];
    if (postcode) subParts.push(postcode);
    if (district && district !== city) subParts.push(district);
    if (county && county !== city) subParts.push(county);
    const subtitle = subParts.join(" • ");

    return {
      title,
      subtitle,
      display_name: subtitle ? `${title} (${subtitle})` : title,
      short_name: title,
      lat: Number(lat),
      lon: Number(lon),
    };
  }

  async function searchOpenMeteoHungary(query, signal = null) {
    // Blazing fast Cloudflare-backed geocoder for all ~3,155 Hungarian settlements (~100-200ms)
    const params = new URLSearchParams({
      name: query,
      count: "6",
      language: "hu",
      countryCode: "HU",
    });
    const url = `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
    const data = await fetchJsonWithTimeout(url, 2200, signal);
    return (data.results || []).map((r) => {
      const subParts = [r.admin1, r.admin2].filter(
        (v) => v && v !== r.name
      );
      const subtitle = subParts.join(" • ");
      return {
        title: r.name,
        subtitle,
        display_name: subtitle ? `${r.name} (${subtitle})` : r.name,
        short_name: r.name,
        lat: Number(r.latitude),
        lon: Number(r.longitude),
      };
    });
  }

  async function searchPhotonHungary(query, signal = null) {
    const params = new URLSearchParams({
      q: query,
      bbox: "16.08,45.70,22.95,48.62",
      limit: "8",
    });
    const url = `https://photon.komoot.io/api/?${params.toString()}`;
    const data = await fetchJsonWithTimeout(url, 2500, signal);
    const features = (data.features || []).filter((f) => {
      const cc = (f.properties && f.properties.countrycode) || "";
      if (cc) return cc.toUpperCase() === "HU";
      const [lon, lat] = f.geometry.coordinates;
      return lat >= 45.7 && lat <= 48.62 && lon >= 16.08 && lon <= 22.95;
    });
    return features.map(formatPhotonFeature);
  }

  async function searchNominatimHungary(query, signal = null) {
    const params = new URLSearchParams({
      q: query,
      format: "jsonv2",
      countrycodes: "hu",
      addressdetails: "1",
      "accept-language": "hu",
      limit: "6",
    });
    const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
    const items = await fetchJsonWithTimeout(url, 2800, signal);
    return items.map((it) => {
      const a = it.address || {};
      const city =
        a.city || a.town || a.village || a.municipality || a.suburb || "";
      const road = a.road || a.pedestrian || a.footway || "";
      const house = a.house_number || "";
      const streetPart = road ? (house ? `${road} ${house}.` : road) : "";
      const title =
        city && streetPart
          ? `${city}, ${streetPart}`
          : city || streetPart || it.display_name.split(",")[0];
      const subParts = [a.postcode, a.suburb !== city ? a.suburb : "", a.county || a.state].filter(Boolean);
      const subtitle = subParts.join(" • ");
      return {
        title,
        subtitle,
        display_name: subtitle ? `${title} (${subtitle})` : title,
        short_name: title,
        lat: Number(it.lat),
        lon: Number(it.lon),
      };
    });
  }

  function dedupeResults(lists, limit = 8) {
    const seen = new Set();
    const out = [];
    for (const list of lists) {
      for (const item of list) {
        const key = `${item.title.toLowerCase()}|${item.lat.toFixed(3)},${item.lon.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
          if (out.length >= limit) return out;
        }
      }
    }
    return out;
  }

  async function autocompleteHungary(query, signal = null) {
    const q = (query || "").trim();
    if (q.length < 2) return [];

    const cacheKey = q.toLowerCase();
    if (searchCache.has(cacheKey)) {
      return searchCache.get(cacheKey);
    }

    const hasStreetOrNumber = /[\s,\d]/.test(q);
    let results = [];

    if (!hasStreetOrNumber) {
      // Single-word settlement query: race Open-Meteo (super fast!) and Nominatim
      const [omRes, nomRes] = await Promise.allSettled([
        searchOpenMeteoHungary(q, signal),
        searchNominatimHungary(q, signal),
      ]);
      const om = omRes.status === "fulfilled" ? omRes.value : [];
      const nom = nomRes.status === "fulfilled" ? nomRes.value : [];
      results = dedupeResults([om, nom], 8);
    } else {
      // Multi-word or street + house number: race Nominatim + Photon with strict 2.5s timeout
      const [nomRes, phoRes] = await Promise.allSettled([
        searchNominatimHungary(q, signal),
        searchPhotonHungary(q, signal),
      ]);
      const nom = nomRes.status === "fulfilled" ? nomRes.value : [];
      const pho = phoRes.status === "fulfilled" ? phoRes.value : [];
      results = dedupeResults([nom, pho], 8);
    }

    if (results.length > 0) {
      if (searchCache.size > 100) searchCache.clear();
      searchCache.set(cacheKey, results);
    }
    return results;
  }

  async function searchHungary(query) {
    const local = window.HuPlaces ? window.HuPlaces.searchLocal(query, 4) : [];
    const online = await autocompleteHungary(query).catch(() => []);
    return dedupeResults([online, local], 8);
  }

  async function reverseGeocodeHungary(lat, lon) {
    try {
      const params = new URLSearchParams({
        lat: lat.toFixed(6),
        lon: lon.toFixed(6),
        format: "jsonv2",
        "accept-language": "hu",
        zoom: "14",
      });
      const data = await fetchJsonWithTimeout(
        `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
        2500
      );
      const a = data.address || {};
      const city =
        a.city || a.town || a.village || a.municipality || a.county || "";
      const road = a.road || "";
      if (city && road) return `${city}, ${road}`;
      if (city) return city;
    } catch (_) {
      // ignore timeout
    }
    return "";
  }

  return {
    HUNGARY_BORDER,
    BALATON_POLYGON,
    haversineKm,
    polygonMetrics,
    simplifyToNVertices,
    computeInstantZonePolygon,
    computeZonePolygon,
    autocompleteHungary,
    searchHungary,
    reverseGeocodeHungary,
  };
})();
