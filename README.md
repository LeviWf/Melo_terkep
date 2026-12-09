# Melós Térkép HU – ~30 km-es közúti zónatervező

Magyarországra specializált interaktív térképes webalkalmazás, amellyel élő címkereséssel (város – utca – házszám) vagy térképre kattintással ~30 km-es közúti elérhetőségi zónákat tudsz kijelölni **4, 5 vagy 6 sarokpontú** sokszögként.

Működik **100% statikusan GitHub Pages-en** (egyetlen linkkel bárhonnan elérhető, telefonról is!), és opcionálisan helyben Python + SQLite backenddel is.

## Főbb funkciók

- **OpenStreetMap + Leaflet térkép** (API kulcs nélkül, 3 háttértérképpel: OSM, Világos, Műhold)
- **Élő címkereső és automatikus kiegészítés** (város – utca – házszám szinten, Magyarországra szűrve)
- **Valós közúti elérhetőség (OSRM)**: 24 irányban méri fel a ~30 km-es közúti távolságot, figyelembe véve az utakat, hidakat, tavakat és az országhatárt, majd optimális **4-, 5- vagy 6-szögre** egyszerűsíti.
- **Több zóna, átnevezés és kézi finomítás**: minden zóna átnevezhető (az oldalsávban vagy a mentett listán a `✏️` ikonnal), színezhető, csúcsszáma bármikor váltható (4/5/6), a sarokpontok pedig egérrel áthúzhatók.
- **Koordináták és export**: tizedes fokos koordináták (`lat, lon`) egykattintásos másolással, valamint **GeoJSON, CSV és KML** export.

## Közzététel GitHub Pages-en (egyetlen link bárhonnan)

1. Hozz létre egy új **Public** repository-t a [GitHub](https://github.com/new) oldalon (pl. `melos-terkep`).
2. Töltsd fel ennek a mappának a fájljait (`index.html`, `static/`, `README.md`, stb.) – akár a GitHub webes felületén (`uploading an existing file`), akár Terminálból `git push`-sal.
3. A repository-ban kattints a **Settings** → **Pages** menüpontra.
4. A **Build and deployment / Branch** résznél válaszd ki: `main` és `/ (root)`, majd kattints a **Save** gombra.
5. 1–2 perc múlva megjelenik a saját állandó linked:
   `https://<felhasznaloneved>.github.io/<repo-neve>/`

## Helyi indítás (opcionális, SQLite adatbázissal)

```bash
python3 server.py
```

Ezután nyisd meg a böngészőben: `http://localhost:8080`
