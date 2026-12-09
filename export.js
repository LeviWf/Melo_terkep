// Clipboard & Client-side Export helpers (GeoJSON, CSV, KML)
// Works on both GitHub Pages (static) and local server

window.ZoneExport = {
  async copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  },

  formatCoord(lat, lon) {
    return `${Number(lat).toFixed(6)}, ${Number(lon).toFixed(6)}`;
  },

  formatAllCoords(zone) {
    const lines = [
      `# ${zone.name} (${zone.vertices.length} sarokpont, ~${zone.radius_km} km)`,
      `Központ: ${this.formatCoord(zone.center.lat, zone.center.lon)}`,
      ...zone.vertices.map(
        (v, i) => `P${i + 1}: ${this.formatCoord(v.lat, v.lon)}`
      ),
    ];
    return lines.join("\n");
  },

  _escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  },

  _csvCell(val) {
    const s = String(val ?? "");
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  },

  _hexToKmlColor(hex, alpha = "66") {
    const h = String(hex || "#2563eb").replace("#", "");
    if (h.length !== 6) return `${alpha}eb6325`;
    const rr = h.slice(0, 2);
    const gg = h.slice(2, 4);
    const bb = h.slice(4, 6);
    return `${alpha}${bb}${gg}${rr}`;
  },

  toGeoJSON(zones) {
    const features = zones.map((z) => {
      const ring = z.vertices.map((v) => [v.lon, v.lat]);
      if (ring.length) ring.push(ring[0]);
      return {
        type: "Feature",
        properties: {
          id: z.id,
          name: z.name,
          address: z.address || "",
          radius_km: z.radius_km,
          vertex_count: z.vertices.length,
          area_km2: z.area_km2 || 0,
          perimeter_km: z.perimeter_km || 0,
          color: z.color || "#2563eb",
          source: z.source || "osrm",
        },
        geometry: {
          type: "Polygon",
          coordinates: [ring],
        },
      };
    });
    return JSON.stringify({ type: "FeatureCollection", features }, null, 2);
  },

  toCSV(zones) {
    const rows = [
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
      ].join(","),
    ];
    for (const z of zones) {
      z.vertices.forEach((v, idx) => {
        rows.push(
          [
            this._csvCell(z.name),
            this._csvCell(z.address || ""),
            Number(z.center.lat).toFixed(6),
            Number(z.center.lon).toFixed(6),
            z.radius_km,
            z.area_km2 || 0,
            idx + 1,
            Number(v.lat).toFixed(6),
            Number(v.lon).toFixed(6),
          ].join(",")
        );
      });
    }
    return "\ufeff" + rows.join("\r\n");
  },

  toKML(zones) {
    const placemarks = zones
      .map((z) => {
        const name = this._escapeXml(z.name);
        const desc = this._escapeXml(
          `${z.address || ""} | ~${z.radius_km} km | ${z.vertices.length} sarokpont | ${z.area_km2 || 0} km²`
        );
        const fillCol = this._hexToKmlColor(z.color, "55");
        const lineCol = this._hexToKmlColor(z.color, "ff");
        const ring = [...z.vertices];
        if (ring.length) ring.push(ring[0]);
        const coords = ring
          .map((v) => `${Number(v.lon).toFixed(6)},${Number(v.lat).toFixed(6)},0`)
          .join(" ");
        return `  <Placemark>
    <name>${name}</name>
    <description>${desc}</description>
    <Style>
      <LineStyle><color>${lineCol}</color><width>3</width></LineStyle>
      <PolyStyle><color>${fillCol}</color></PolyStyle>
    </Style>
    <Polygon>
      <outerBoundaryIs>
        <LinearRing>
          <coordinates>${coords}</coordinates>
        </LinearRing>
      </outerBoundaryIs>
    </Polygon>
  </Placemark>`;
      })
      .join("\n");

    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>Magyarország 30 km-es zónák</name>
${placemarks}
</Document>
</kml>
`;
  },

  downloadZones(format, zones, filenamePrefix = "zonak") {
    if (!zones || !zones.length) return;
    let content = "";
    let mime = "text/plain;charset=utf-8";
    let ext = format;

    if (format === "geojson") {
      content = this.toGeoJSON(zones);
      mime = "application/geo+json;charset=utf-8";
    } else if (format === "csv") {
      content = this.toCSV(zones);
      mime = "text/csv;charset=utf-8";
    } else if (format === "kml") {
      content = this.toKML(zones);
      mime = "application/vnd.google-earth.kml+xml;charset=utf-8";
    } else {
      return;
    }

    const safeName = filenamePrefix
      .toLowerCase()
      .replace(/[^a-z0-9áéíóöőúüű_-]+/gi, "-")
      .replace(/^-+|-+$/g, "") || "zonak";

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
