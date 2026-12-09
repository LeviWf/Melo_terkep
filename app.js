(() => {
  const PALETTE = [
    "#2563eb", // kék
    "#059669", // smaragd
    "#d97706", // borostyán
    "#dc2626", // piros
    "#7c3aed", // lila
    "#0891b2", // cián
    "#db2777", // pink
    "#4f46e5", // indigó
  ];

  const LOCAL_STORAGE_KEY = "melos_terkep_hu_zones_v1";

  const state = {
    useBackend: false,
    zones: [],
    activeZoneId: null,
    defaultVertexCount: 6,
    defaultRadiusKm: 30,
    clipHungary: true,
    showContour: true,
    showLabels: true,
    isComputing: false,
    layersByZoneId: new Map(),
    hungaryBorderLayer: null,
    toastTimer: null,
    // Autocomplete state
    acTimer: null,
    acAbort: null,
    acItems: [],
    acHighlight: -1,
  };

  // --- DOM refs ---
  const el = {
    storageBadge: document.getElementById("storageBadge"),
    addressInput: document.getElementById("addressInput"),
    searchBtn: document.getElementById("searchBtn"),
    searchResults: document.getElementById("searchResults"),
    vertexCountGroup: document.getElementById("vertexCountGroup"),
    radiusSlider: document.getElementById("radiusSlider"),
    radiusValue: document.getElementById("radiusValue"),
    clipHungaryChk: document.getElementById("clipHungaryChk"),
    showContourChk: document.getElementById("showContourChk"),
    showLabelsChk: document.getElementById("showLabelsChk"),
    activeZonePanel: document.getElementById("activeZonePanel"),
    activeSourceBadge: document.getElementById("activeSourceBadge"),
    zoneNameInput: document.getElementById("zoneNameInput"),
    saveNameBtn: document.getElementById("saveNameBtn"),
    colorSwatches: document.getElementById("colorSwatches"),
    zoneStats: document.getElementById("zoneStats"),
    coordsList: document.getElementById("coordsList"),
    copyAllCoordsBtn: document.getElementById("copyAllCoordsBtn"),
    recomputeBtn: document.getElementById("recomputeBtn"),
    deleteActiveBtn: document.getElementById("deleteActiveBtn"),
    zonesList: document.getElementById("zonesList"),
    zonesCount: document.getElementById("zonesCount"),
    mapStatusText: document.getElementById("mapStatusText"),
    loadingSpinner: document.getElementById("loadingSpinner"),
    basemapSwitcher: document.getElementById("basemapSwitcher"),
    toast: document.getElementById("toast"),
  };

  // --- Map setup (Hungary-focused) ---
  const map = L.map("map", {
    center: [47.1625, 19.5033],
    zoom: 8,
    minZoom: 6,
    maxZoom: 18,
    maxBounds: [
      [44.5, 14.5],
      [49.8, 24.5],
    ],
  });

  const baseLayers = {
    osm: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap közreműködők",
      maxZoom: 19,
    }),
    light: L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
      {
        attribution: "&copy; OpenStreetMap &copy; CARTO",
        maxZoom: 19,
      }
    ),
    sat: L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri",
        maxZoom: 18,
      }
    ),
  };

  let currentBaseLayer = baseLayers.osm.addTo(map);

  // Draw Hungary border outline immediately (no network required)
  state.hungaryBorderLayer = L.polygon(window.ZoneGeo.HUNGARY_BORDER, {
    color: "#475569",
    weight: 1.5,
    dashArray: "6 6",
    fill: false,
    interactive: false,
    opacity: 0.65,
  }).addTo(map);

  // --- Utilities ---
  function showToast(msg, duration = 2600) {
    el.toast.textContent = msg;
    el.toast.classList.remove("hidden");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.classList.add("hidden");
    }, duration);
  }

  function setLoading(loading, text = null) {
    state.isComputing = loading;
    el.loadingSpinner.classList.toggle("hidden", !loading);
    if (text) {
      el.mapStatusText.textContent = text;
    } else if (!loading) {
      el.mapStatusText.textContent =
        "Kattints bárhová a térképen új ~" +
        state.defaultRadiusKm +
        " km-es zóna kijelöléséhez";
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function nextColor() {
    return PALETTE[state.zones.length % PALETTE.length];
  }

  function getActiveZone() {
    return state.zones.find((z) => z.id === state.activeZoneId) || null;
  }

  function generateId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "z-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
  }

  // --- Hybrid Storage (SQLite backend if available, else localStorage for GitHub Pages) ---
  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function saveZonesToLocalStorage() {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state.zones));
    } catch (err) {
      console.warn("localStorage mentési hiba:", err);
    }
  }

  function loadZonesFromLocalStorage() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  const Store = {
    async detectBackend() {
      if (
        location.protocol === "file:" ||
        location.hostname.endsWith("github.io")
      ) {
        state.useBackend = false;
        el.storageBadge.textContent = "Böngésző";
        el.storageBadge.title = "Zónák helyben, a böngészőben mentve (GitHub Pages mód)";
        return;
      }
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 1200);
        const res = await fetch("./api/health", { signal: controller.signal });
        clearTimeout(t);
        if (res.ok) {
          state.useBackend = true;
          el.storageBadge.textContent = "SQLite";
          el.storageBadge.title = "Zónák a helyi SQLite adatbázisban mentve";
          return;
        }
      } catch (_) {
        // fallback to localStorage
      }
      state.useBackend = false;
      el.storageBadge.textContent = "Böngésző";
    },

    async list() {
      if (state.useBackend) {
        const data = await api("./api/zones");
        return data.zones || [];
      }
      return loadZonesFromLocalStorage();
    },

    async create(zonePayload) {
      const metrics = window.ZoneGeo.polygonMetrics(zonePayload.vertices);
      const enriched = {
        ...zonePayload,
        id: zonePayload.id || generateId(),
        vertex_count: zonePayload.vertices.length,
        area_km2: metrics.area_km2,
        perimeter_km: metrics.perimeter_km,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      if (state.useBackend) {
        const res = await api("./api/zones", {
          method: "POST",
          body: JSON.stringify(enriched),
        });
        return res.zone;
      }
      return enriched;
    },

    async update(zoneId, patch) {
      const existing = state.zones.find((z) => z.id === zoneId);
      if (!existing) return null;
      const merged = {
        ...existing,
        ...patch,
        updated_at: new Date().toISOString(),
      };
      if (patch.vertices) {
        const metrics = window.ZoneGeo.polygonMetrics(patch.vertices);
        merged.area_km2 = metrics.area_km2;
        merged.perimeter_km = metrics.perimeter_km;
        merged.vertex_count = patch.vertices.length;
      }
      if (state.useBackend) {
        const res = await api(`./api/zones/${zoneId}`, {
          method: "PUT",
          body: JSON.stringify(patch),
        });
        return res.zone;
      }
      return merged;
    },

    async remove(zoneId) {
      if (state.useBackend) {
        await api(`./api/zones/${zoneId}`, { method: "DELETE" });
      }
    },
  };

  // --- Map Rendering ---
  function clearZoneLayers(zoneId) {
    const bundle = state.layersByZoneId.get(zoneId);
    if (!bundle) return;
    if (bundle.polygon) map.removeLayer(bundle.polygon);
    if (bundle.contour) map.removeLayer(bundle.contour);
    if (bundle.centerMarker) map.removeLayer(bundle.centerMarker);
    bundle.vertexMarkers.forEach((m) => map.removeLayer(m));
    state.layersByZoneId.delete(zoneId);
  }

  function renderZoneOnMap(zone) {
    clearZoneLayers(zone.id);

    const isActive = zone.id === state.activeZoneId;
    const latlngs = zone.vertices.map((v) => [v.lat, v.lon]);

    let contourLayer = null;
    if (state.showContour && zone.raw_contour && zone.raw_contour.length >= 4) {
      contourLayer = L.polygon(
        zone.raw_contour.map((p) => [p.lat, p.lon]),
        {
          color: zone.color,
          weight: 1.5,
          dashArray: "4 6",
          fill: false,
          opacity: isActive ? 0.65 : 0.25,
          interactive: false,
        }
      ).addTo(map);
    }

    const polygon = L.polygon(latlngs, {
      color: zone.color,
      weight: isActive ? 3.5 : 2,
      fillColor: zone.color,
      fillOpacity: isActive ? 0.22 : 0.12,
    }).addTo(map);

    polygon.on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      selectZone(zone.id, false);
    });

    const centerIcon = L.divIcon({
      className: "",
      html: `<div class="center-marker" style="border-color:${zone.color}"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
    const centerMarker = L.marker([zone.center.lat, zone.center.lon], {
      icon: centerIcon,
    }).addTo(map);
    centerMarker.bindTooltip(
      `<strong>${escapeHtml(zone.name)}</strong><br>${zone.center.lat.toFixed(5)}, ${zone.center.lon.toFixed(5)}`,
      { direction: "top", offset: [0, -8] }
    );
    centerMarker.on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      selectZone(zone.id, false);
    });

    const vertexMarkers = [];
    if (isActive) {
      zone.vertices.forEach((v, idx) => {
        const icon = L.divIcon({
          className: "",
          html: `<div class="vertex-marker" style="background:${zone.color}">P${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        const marker = L.marker([v.lat, v.lon], {
          icon,
          draggable: true,
          zIndexOffset: 500,
        }).addTo(map);

        if (state.showLabels) {
          marker.bindTooltip(
            `P${idx + 1}: ${v.lat.toFixed(5)}, ${v.lon.toFixed(5)}`,
            {
              permanent: true,
              direction: "top",
              offset: [0, -13],
              className: "vertex-tooltip",
            }
          );
        }

        marker.on("drag", (ev) => {
          const pos = ev.target.getLatLng();
          zone.vertices[idx] = {
            lat: Number(pos.lat.toFixed(6)),
            lon: Number(pos.lng.toFixed(6)),
          };
          polygon.setLatLngs(zone.vertices.map((pt) => [pt.lat, pt.lon]));
          if (marker.getTooltip()) {
            marker.setTooltipContent(
              `P${idx + 1}: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`
            );
          }
          renderCoordsList(zone);
        });

        marker.on("dragend", async () => {
          try {
            const updated = await Store.update(zone.id, {
              vertices: zone.vertices,
            });
            replaceZoneInState(updated);
            if (!state.useBackend) saveZonesToLocalStorage();
            renderActiveZonePanel();
            renderZonesList();
            showToast("Sarokpont elmentve");
          } catch (err) {
            showToast("Mentési hiba: " + err.message);
          }
        });

        vertexMarkers.push(marker);
      });
    }

    state.layersByZoneId.set(zone.id, {
      polygon,
      contour: contourLayer,
      centerMarker,
      vertexMarkers,
    });
  }

  function renderAllZonesOnMap() {
    for (const id of Array.from(state.layersByZoneId.keys())) {
      clearZoneLayers(id);
    }
    state.zones.forEach((z) => renderZoneOnMap(z));
  }

  // --- Sidebar Rendering ---
  function renderCoordsList(zone) {
    el.coordsList.innerHTML = "";
    zone.vertices.forEach((v, idx) => {
      const dist = window.ZoneGeo.haversineKm(
        zone.center.lat,
        zone.center.lon,
        v.lat,
        v.lon
      );
      const coordText = window.ZoneExport.formatCoord(v.lat, v.lon);
      const row = document.createElement("div");
      row.className = "coord-row";
      row.innerHTML = `
        <div class="coord-left">
          <span class="coord-idx" style="background:${zone.color}">P${idx + 1}</span>
          <div>
            <div class="coord-val">${coordText}</div>
            <div class="coord-dist">Légvonalban: ${dist.toFixed(1)} km</div>
          </div>
        </div>
        <button type="button" class="copy-mini" title="Koordináta másolása">Másol</button>
      `;
      row.querySelector(".copy-mini").addEventListener("click", async () => {
        await window.ZoneExport.copyText(coordText);
        showToast(`P${idx + 1} koordináta másolva!`);
      });
      el.coordsList.appendChild(row);
    });
  }

  function renderColorSwatches(activeColor) {
    el.colorSwatches.innerHTML = "";
    PALETTE.forEach((hex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch" + (hex === activeColor ? " active" : "");
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener("click", async () => {
        const zone = getActiveZone();
        if (!zone) return;
        zone.color = hex;
        renderColorSwatches(hex);
        renderZoneOnMap(zone);
        renderCoordsList(zone);
        renderZonesList();
        try {
          const updated = await Store.update(zone.id, { color: hex });
          replaceZoneInState(updated);
          if (!state.useBackend) saveZonesToLocalStorage();
        } catch (_) {
          showToast("Szín mentése sikertelen");
        }
      });
      el.colorSwatches.appendChild(btn);
    });
  }

  function renderActiveZonePanel() {
    const zone = getActiveZone();
    if (!zone) {
      el.activeZonePanel.classList.add("hidden");
      return;
    }
    el.activeZonePanel.classList.remove("hidden");
    el.zoneNameInput.value = zone.name;

    const isFallback = zone.source !== "osrm";
    el.activeSourceBadge.textContent = isFallback
      ? "Helyi becslés"
      : "OSRM közúti";
    el.activeSourceBadge.classList.toggle("fallback", isFallback);

    renderColorSwatches(zone.color);

    const avgRadius =
      zone.vertices.reduce(
        (acc, v) =>
          acc +
          window.ZoneGeo.haversineKm(
            zone.center.lat,
            zone.center.lon,
            v.lat,
            v.lon
          ),
        0
      ) / Math.max(1, zone.vertices.length);

    el.zoneStats.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Terület</div>
        <div class="stat-val">${Number(zone.area_km2).toFixed(0)} km²</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Kerület</div>
        <div class="stat-val">${Number(zone.perimeter_km).toFixed(1)} km</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Átl. sugár</div>
        <div class="stat-val">${avgRadius.toFixed(1)} km</div>
      </div>
    `;

    document.querySelectorAll("[data-resimplify]").forEach((btn) => {
      const n = Number(btn.getAttribute("data-resimplify"));
      btn.classList.toggle("active", n === zone.vertices.length);
    });

    renderCoordsList(zone);
  }

  function renderZonesList() {
    el.zonesCount.textContent = String(state.zones.length);
    if (!state.zones.length) {
      el.zonesList.innerHTML = `
        <div class="empty-state">
          Kattints a térképre Magyarországon belül, vagy keress egy címet fent!
        </div>
      `;
      return;
    }

    el.zonesList.innerHTML = "";
    state.zones.forEach((z) => {
      const card = document.createElement("div");
      card.className = "zone-card" + (z.id === state.activeZoneId ? " active" : "");
      card.innerHTML = `
        <div class="zone-card-top">
          <div class="zone-card-title">
            <span class="zone-dot" style="background:${z.color}"></span>
            <span>${escapeHtml(z.name)}</span>
          </div>
          <div class="zone-card-actions">
            <button type="button" class="rename-icon-btn" title="Zóna átnevezése">✏️</button>
            <span class="value-pill">${z.vertices.length} szög</span>
          </div>
        </div>
        <div class="zone-card-sub">
          <span>~${z.radius_km} km • ${Number(z.area_km2).toFixed(0)} km²</span>
          <span>${z.source === "osrm" ? "OSRM" : "Becslés"}</span>
        </div>
      `;

      card.querySelector(".rename-icon-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        selectZone(z.id, false);
        el.zoneNameInput.focus();
        el.zoneNameInput.select();
        el.activeZonePanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });

      card.addEventListener("click", () => selectZone(z.id, true));
      el.zonesList.appendChild(card);
    });
  }

  function replaceZoneInState(updated) {
    if (!updated) return;
    const idx = state.zones.findIndex((z) => z.id === updated.id);
    if (idx >= 0) {
      state.zones[idx] = updated;
    } else {
      state.zones.unshift(updated);
    }
  }

  function selectZone(zoneId, panTo = false) {
    state.activeZoneId = zoneId;
    renderAllZonesOnMap();
    renderActiveZonePanel();
    renderZonesList();

    if (panTo) {
      const bundle = state.layersByZoneId.get(zoneId);
      if (bundle && bundle.polygon) {
        map.fitBounds(bundle.polygon.getBounds(), { padding: [45, 45] });
      }
    }
  }

  // --- Core Actions ---
  async function saveActiveZoneName(showFeedback = true) {
    const zone = getActiveZone();
    if (!zone) return;
    const newName = el.zoneNameInput.value.trim() || "Névtelen zóna";
    if (newName === zone.name && !showFeedback) return;
    zone.name = newName;
    el.zoneNameInput.value = newName;
    renderZonesList();
    renderZoneOnMap(zone);
    try {
      const updated = await Store.update(zone.id, { name: newName });
      replaceZoneInState(updated);
      if (!state.useBackend) saveZonesToLocalStorage();
      if (showFeedback) showToast(`Zóna átnevezve: "${newName}"`);
    } catch (err) {
      showToast("Átnevezési hiba: " + err.message);
    }
  }

  async function createZoneAt(lat, lon, knownName = "", knownAddress = "") {
    const radiusKm = state.defaultRadiusKm;
    const vertexCount = state.defaultVertexCount;
    const clipHungary = state.clipHungary;

    // 1) INSTANT (< 10ms): compute local Hungary+Balaton polygon and render immediately!
    const instant = window.ZoneGeo.computeInstantZonePolygon({
      lat,
      lon,
      radius_km: radiusKm,
      vertex_count: vertexCount,
      clip_hungary: clipHungary,
    });

    const instantName =
      knownName ||
      (window.HuPlaces ? window.HuPlaces.nearestPlace(lat, lon) : "") ||
      `Zóna #${state.zones.length + 1}`;

    let saved;
    try {
      saved = await Store.create({
        name: instantName,
        address: knownAddress || instantName,
        center: instant.center,
        radius_km: instant.radius_km,
        vertex_count: instant.vertex_count,
        color: nextColor(),
        clip_hungary: instant.clip_hungary,
        source: "fallback",
        vertices: instant.vertices,
        raw_contour: instant.raw_contour,
      });
    } catch (err) {
      showToast("Hiba a zóna létrehozásakor: " + err.message, 3500);
      return;
    }

    const zoneId = saved.id;
    state.zones.unshift(saved);
    if (!state.useBackend) saveZonesToLocalStorage();
    selectZone(zoneId, true);

    // 2) BACKGROUND REFINEMENT: fast 25-point OSRM (~0.4s) + reverse geocode (non-blocking)
    setLoading(true, "Közúti finomítás (OSRM)...");

    const osrmPromise = window.ZoneGeo.computeZonePolygon({
      lat,
      lon,
      radius_km: radiusKm,
      vertex_count: vertexCount,
      clip_hungary: clipHungary,
      prefer_osrm: true,
    })
      .then(async (computed) => {
        const current = state.zones.find((z) => z.id === zoneId);
        if (!current || computed.source !== "osrm") return;
        const updated = await Store.update(zoneId, {
          vertices: computed.vertices,
          raw_contour: computed.raw_contour,
          source: "osrm",
        });
        replaceZoneInState(updated);
        if (!state.useBackend) saveZonesToLocalStorage();
        renderZoneOnMap(updated);
        if (state.activeZoneId === zoneId) renderActiveZonePanel();
        renderZonesList();
      })
      .catch(() => {
        // Keep instant local polygon silently
      });

    const revPromise = knownName
      ? Promise.resolve()
      : window.ZoneGeo.reverseGeocodeHungary(lat, lon)
          .then(async (revName) => {
            if (!revName) return;
            const current = state.zones.find((z) => z.id === zoneId);
            // Only overwrite if user hasn't manually renamed it yet
            if (!current || current.name !== instantName) return;
            const updated = await Store.update(zoneId, {
              name: revName,
              address: revName,
            });
            replaceZoneInState(updated);
            if (!state.useBackend) saveZonesToLocalStorage();
            renderZoneOnMap(updated);
            if (state.activeZoneId === zoneId) renderActiveZonePanel();
            renderZonesList();
          })
          .catch(() => {});

    Promise.allSettled([osrmPromise, revPromise]).finally(() => {
      setLoading(false);
    });
  }

  async function resimplifyActiveZone(newVertexCount) {
    const zone = getActiveZone();
    if (!zone || state.isComputing) return;

    setLoading(true, `Átalakítás ${newVertexCount}-szögre...`);
    try {
      const computed = await window.ZoneGeo.computeZonePolygon({
        lat: zone.center.lat,
        lon: zone.center.lon,
        radius_km: zone.radius_km,
        vertex_count: newVertexCount,
        clip_hungary: zone.clip_hungary,
        source: zone.source,
        raw_contour:
          zone.raw_contour && zone.raw_contour.length >= 4
            ? zone.raw_contour
            : null,
      });

      const updated = await Store.update(zone.id, {
        vertices: computed.vertices,
        vertex_count: computed.vertex_count,
        raw_contour: computed.raw_contour,
        source: computed.source,
      });
      replaceZoneInState(updated);
      if (!state.useBackend) saveZonesToLocalStorage();
      renderZoneOnMap(updated);
      renderActiveZonePanel();
      renderZonesList();
      showToast(`Átállítva ${newVertexCount} sarokpontra`);
    } catch (err) {
      showToast("Hiba: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function recomputeActiveZone() {
    const zone = getActiveZone();
    if (!zone || state.isComputing) return;

    setLoading(true, "Újraszámolás OSRM közúti hálózattal...");
    try {
      const computed = await window.ZoneGeo.computeZonePolygon({
        lat: zone.center.lat,
        lon: zone.center.lon,
        radius_km: state.defaultRadiusKm,
        vertex_count: zone.vertices.length,
        clip_hungary: state.clipHungary,
        prefer_osrm: true,
      });

      const updated = await Store.update(zone.id, {
        radius_km: computed.radius_km,
        clip_hungary: computed.clip_hungary,
        source: computed.source,
        vertices: computed.vertices,
        raw_contour: computed.raw_contour,
      });
      replaceZoneInState(updated);
      if (!state.useBackend) saveZonesToLocalStorage();
      renderZoneOnMap(updated);
      renderActiveZonePanel();
      renderZonesList();
      showToast("Zóna újraszámolva");
    } catch (err) {
      showToast("Újraszámolási hiba: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  async function deleteActiveZone() {
    const zone = getActiveZone();
    if (!zone) return;
    try {
      await Store.remove(zone.id);
      clearZoneLayers(zone.id);
      state.zones = state.zones.filter((z) => z.id !== zone.id);
      if (!state.useBackend) saveZonesToLocalStorage();
      state.activeZoneId = state.zones.length ? state.zones[0].id : null;
      renderAllZonesOnMap();
      renderActiveZonePanel();
      renderZonesList();
      showToast("Zóna törölve");
    } catch (err) {
      showToast("Törlési hiba: " + err.message);
    }
  }

  // --- Live Autocomplete & Search (város - utca - házszám) ---
  function hideAutocomplete() {
    el.searchResults.classList.add("hidden");
    state.acItems = [];
    state.acHighlight = -1;
  }

  function pickSearchItem(item) {
    hideAutocomplete();
    el.addressInput.value = item.short_name || item.title;
    map.setView([item.lat, item.lon], 11);
    createZoneAt(item.lat, item.lon, item.short_name || item.title, item.display_name);
  }

  function renderAutocomplete(items, emptyMessage = null) {
    state.acItems = items;
    state.acHighlight = -1;
    el.searchResults.innerHTML = "";

    if (!items.length) {
      if (emptyMessage) {
        el.searchResults.innerHTML = `<li class="sr-empty">${escapeHtml(emptyMessage)}</li>`;
        el.searchResults.classList.remove("hidden");
      } else {
        el.searchResults.classList.add("hidden");
      }
      return;
    }

    items.forEach((item, idx) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.innerHTML = `
        <div class="sr-title">${escapeHtml(item.title)}</div>
        ${item.subtitle ? `<div class="sr-sub">${escapeHtml(item.subtitle)}</div>` : ""}
      `;
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        pickSearchItem(item);
      });
      li.addEventListener("mouseenter", () => {
        state.acHighlight = idx;
        updateHighlight();
      });
      el.searchResults.appendChild(li);
    });
    el.searchResults.classList.remove("hidden");
  }

  function updateHighlight() {
    const lis = el.searchResults.querySelectorAll("li");
    lis.forEach((li, i) => {
      li.classList.toggle("highlighted", i === state.acHighlight);
    });
  }

  function triggerLiveAutocomplete() {
    const q = el.addressInput.value.trim();
    clearTimeout(state.acTimer);
    if (state.acAbort) {
      state.acAbort.abort();
      state.acAbort = null;
    }
    if (q.length < 2) {
      hideAutocomplete();
      return;
    }

    // 1) INSTANT (0ms): show local Hungarian cities/districts/Balaton matches immediately
    const localItems = window.HuPlaces ? window.HuPlaces.searchLocal(q, 5) : [];
    if (localItems.length > 0) {
      renderAutocomplete(localItems);
    }

    // 2) FAST ONLINE MERGE (~150-400ms): fetch villages, streets & house numbers
    state.acTimer = setTimeout(async () => {
      const controller = new AbortController();
      state.acAbort = controller;
      try {
        const onlineItems = await window.ZoneGeo.autocompleteHungary(
          q,
          controller.signal
        );
        if (el.addressInput.value.trim() !== q) return;

        // If query looks like street/house number, prioritize online results first;
        // otherwise keep instant local matches on top and append extra villages/streets.
        const hasStreetOrNumber = /[\s,\d]/.test(q);
        const ordered = hasStreetOrNumber
          ? [onlineItems, localItems]
          : [localItems, onlineItems];

        const seen = new Set();
        const merged = [];
        for (const list of ordered) {
          for (const item of list) {
            const key = `${item.title.toLowerCase()}|${item.lat.toFixed(2)},${item.lon.toFixed(2)}`;
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(item);
              if (merged.length >= 8) break;
            }
          }
          if (merged.length >= 8) break;
        }

        if (merged.length > 0) {
          renderAutocomplete(merged);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          console.warn("Autocomplete hiba:", err);
        }
      }
    }, 180);
  }

  async function runExplicitSearch() {
    const q = el.addressInput.value.trim();
    if (!q) {
      hideAutocomplete();
      return;
    }
    if (state.acHighlight >= 0 && state.acItems[state.acHighlight]) {
      pickSearchItem(state.acItems[state.acHighlight]);
      return;
    }
    el.searchBtn.disabled = true;
    try {
      const items = await window.ZoneGeo.searchHungary(q);
      renderAutocomplete(items, "Nincs találat Magyarországon.");
    } catch (err) {
      showToast("Címkeresési hiba: " + err.message, 3500);
    } finally {
      el.searchBtn.disabled = false;
    }
  }

  // --- Event Listeners ---
  map.on("click", (e) => {
    createZoneAt(e.latlng.lat, e.latlng.lng);
  });

  el.addressInput.addEventListener("input", triggerLiveAutocomplete);
  el.searchBtn.addEventListener("click", runExplicitSearch);
  el.addressInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && state.acItems.length) {
      e.preventDefault();
      state.acHighlight = (state.acHighlight + 1) % state.acItems.length;
      updateHighlight();
    } else if (e.key === "ArrowUp" && state.acItems.length) {
      e.preventDefault();
      state.acHighlight =
        (state.acHighlight - 1 + state.acItems.length) % state.acItems.length;
      updateHighlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      runExplicitSearch();
    } else if (e.key === "Escape") {
      hideAutocomplete();
    }
  });

  document.addEventListener("click", (e) => {
    if (
      !el.searchResults.contains(e.target) &&
      e.target !== el.addressInput &&
      e.target !== el.searchBtn
    ) {
      hideAutocomplete();
    }
  });

  el.vertexCountGroup.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    state.defaultVertexCount = Number(btn.dataset.vertices);
    el.vertexCountGroup.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
  });

  el.radiusSlider.addEventListener("input", () => {
    state.defaultRadiusKm = Number(el.radiusSlider.value);
    el.radiusValue.textContent = `${state.defaultRadiusKm} km`;
    if (!state.isComputing) setLoading(false);
  });

  el.clipHungaryChk.addEventListener("change", () => {
    state.clipHungary = el.clipHungaryChk.checked;
  });

  el.showContourChk.addEventListener("change", () => {
    state.showContour = el.showContourChk.checked;
    renderAllZonesOnMap();
  });

  el.showLabelsChk.addEventListener("change", () => {
    state.showLabels = el.showLabelsChk.checked;
    renderAllZonesOnMap();
  });

  // Rename controls
  el.saveNameBtn.addEventListener("click", () => saveActiveZoneName(true));
  el.zoneNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveActiveZoneName(true);
      el.zoneNameInput.blur();
    }
  });
  el.zoneNameInput.addEventListener("blur", () => saveActiveZoneName(false));

  document.querySelectorAll("[data-resimplify]").forEach((btn) => {
    btn.addEventListener("click", () => {
      resimplifyActiveZone(Number(btn.dataset.resimplify));
    });
  });

  el.recomputeBtn.addEventListener("click", recomputeActiveZone);
  el.deleteActiveBtn.addEventListener("click", deleteActiveZone);

  el.copyAllCoordsBtn.addEventListener("click", async () => {
    const zone = getActiveZone();
    if (!zone) return;
    await window.ZoneExport.copyText(window.ZoneExport.formatAllCoords(zone));
    showToast("Összes sarokpont koordinátája vágólapra másolva!");
  });

  document.querySelectorAll("[data-export-active]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const zone = getActiveZone();
      if (!zone) return;
      window.ZoneExport.downloadZones(
        btn.dataset.exportActive,
        [zone],
        zone.name || "zona"
      );
    });
  });

  document.querySelectorAll("[data-export-all]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.zones.length) {
        showToast("Nincs mentett zóna az exportáláshoz");
        return;
      }
      window.ZoneExport.downloadZones(
        btn.dataset.exportAll,
        state.zones,
        "osszes-zona"
      );
    });
  });

  el.basemapSwitcher.addEventListener("click", (e) => {
    const btn = e.target.closest(".bm-btn");
    if (!btn) return;
    const key = btn.dataset.layer;
    if (!baseLayers[key]) return;
    map.removeLayer(currentBaseLayer);
    currentBaseLayer = baseLayers[key].addTo(map);
    el.basemapSwitcher.querySelectorAll(".bm-btn").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
  });

  // --- Initial Load ---
  async function init() {
    await Store.detectBackend();
    try {
      state.zones = await Store.list();
      if (state.zones.length) {
        state.activeZoneId = state.zones[0].id;
      }
      renderAllZonesOnMap();
      renderActiveZonePanel();
      renderZonesList();
    } catch (err) {
      showToast("Zónák betöltése sikertelen: " + err.message, 4000);
    }
  }

  init();
})();
