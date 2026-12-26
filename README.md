# Kilometer Markers PWA (אבני ק"מ)

Files: `index.html`, `style.css`, `app.js`, `manifest.json`, `service-worker.js`, plus four icons. Keep them all in one folder.

`KM_LAYER_URL` is preset to GovMap's WMS layer `govmap:layer_mile_post`.

## 1. The layer URL

- **WMS (preset):** markers are drawn as server images. Tapping uses `GetFeatureInfo`; search uses `WFS`. Either can be refused by the server, and then only the images show.
- **To get a new URL:** on https://www.govmap.gov.il press F12 → **Network**, filter `mile_post`, turn the layer on, and copy a `GetMap` request URL into `KM_LAYER_URL` as is.
- **Test search support:** open
  `https://www.govmap.gov.il/api/geoserver/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=govmap:layer_mile_post&count=1&outputFormat=application/json`
  JSON with road and km fields means the server offers WFS.
- **Terms:** this is GovMap's own site API, not a documented public one. It can change or block outside sites, so check GovMap's terms before sharing the app.
- **ArcGIS:** a `.../MapServer/<n>` or `.../FeatureServer/<n>` URL also works.

## Fallback: a local GeoJSON file

Use this if you find no URL, or the server blocks your site (CORS).

1. Search data.gov.il for `mile_post` (אבני ק"מ, Ministry of Transport) and download the SHP.
2. Open https://mapshaper.org and drop in the ZIP (it must contain `.shp`, `.shx`, `.dbf`, `.prj`).
3. If Hebrew text is garbled, open the console and import with `-i encoding=utf8` (or `encoding=win1255`).
4. In the console run `-proj wgs84`, then `-o km.geojson format=geojson`.
5. Put `km.geojson` next to `index.html` and set `const KM_LAYER_URL = 'km.geojson';`

This is a snapshot, so it can be older than the live layer. Check the dataset's update date.

## 2. Host it with HTTPS

**GitHub Pages**
1. Create a public repository and upload all the files to its root.
2. Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)` → Save.
3. Open `https://<user>.github.io/<repo>/`.

**Netlify**: go to https://app.netlify.com/drop and drag the folder in. Sign in to keep the site.

To test on your computer: `python3 -m http.server 8000`, then open `http://localhost:8000`. A phone opening your computer's IP over plain HTTP will not get GPS.

## 3. Add to the home screen

- **Android (Chrome):** open the site → ⋮ → *Add to Home screen* / *Install app* → Install.
- **iPhone (Safari):** open the site → Share → *Add to Home Screen* → Add.

Allow location when asked. On iPhone also check Settings → Privacy & Security → Location Services, and keep *Precise Location* on.

## Good to know
- A PWA cannot track location with the screen off or while in the background.
- Screen wake lock in an installed iPhone app needs a recent iOS (18.4 or later is the safe choice).
- Offline, the app shell opens but map tiles and live layer queries do not load.
- OpenStreetMap's public tiles are for light use. For wide distribution, switch to a tile provider.
- When you change the icons or the file list, bump `CACHE` in `service-worker.js`.
