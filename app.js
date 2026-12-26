/* ================= הגדרות ================= */

// כתובת השכבה. אפשרויות:
// 1. בקשת WMS שהועתקה מ-DevTools, כמו שהיא (GovMap / GeoServer)
// 2. שירות ArcGIS REST כולל מספר השכבה:  'https://.../MapServer/12'
// 3. קובץ GeoJSON (WGS84) ליד index.html:  'km.geojson'
const KM_LAYER_URL = 'https://www.govmap.gov.il/api/geoserver/ows?service=WMS&version=1.3.0&request=GetMap&layers=govmap%3Alayer_mile_post&styles=govmap%3Alayer_mile_post_2&featureversion=27';

const MIN_ZOOM = 13;        // מתחת לזום הזה לא טוענים אבנים
const LABEL_ZOOM = 15;      // מהזום הזה מוצגות תוויות, מתחתיו נקודות
const MAX_FEATURES = 1500;  // תקרת אבנים בתצוגה אחת
const TIMEOUT_MS = 15000;

// שמות שדות אפשריים (לא תלוי באותיות גדולות/קטנות)
const ROAD_FIELDS = ['ROAD', 'ROADNUM', 'ROAD_NUM', 'ROAD_NUMBER', 'KVISH'];
const KM_FIELDS = ['KM', 'KILOMETER', 'KM_VALUE', 'MILEPOST'];
const HIDDEN_FIELDS = /^(objectid|fid|shape.*|globalid|x|y)$/i;
const LABELS = { ROAD_TYPE: 'סוג דרך', TYPE_ROAD: 'סוג דרך' };

/* ================= כלים ================= */

const $ = (id) => document.getElementById(id);
let toastTimer;
function toast(text, ms = 5000) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}
function note(text) {
  $('layerNote').textContent = text || '';
  $('layerNote').hidden = !text;
}
function setStatus(text, cls = '') {
  $('status').textContent = text;
  $('status').className = cls;
}
function findKey(obj, candidates) {
  const keys = Object.keys(obj);
  for (const c of candidates) {
    const hit = keys.find((k) => k.toUpperCase() === c);
    if (hit) return hit;
  }
  return null;
}
const fmtKm = (v) => (v === null || v === '' || isNaN(v) ? '?' : String(Math.round(Number(v) * 1000) / 1000));

/* ================= מפה ================= */

if (!window.L) {
  setStatus('טעינת המפה נכשלה. בדקו חיבור לאינטרנט', 'bad');
  throw new Error('Leaflet not loaded');
}

const map = L.map('map', { zoomControl: false, touchZoom: 'center', scrollWheelZoom: 'center' })
  .setView([31.8, 35.0], 8);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
map.attributionControl.setPosition('bottomleft');

const renderer = L.canvas({ tolerance: 12 });
const kmGroup = L.layerGroup().addTo(map);

/* ================= מיקום ================= */

let following = true;
let position = null;
let watchId = null;
let meMarker, accuracyCircle;
let firstFix = true;

function setFollowing(on) {
  following = on;
  // בזמן מעקב, זום בצביטה נשאר ממורכז על המשתמש
  map.options.touchZoom = map.options.scrollWheelZoom = on ? 'center' : true;
  $('locateBtn').setAttribute('aria-pressed', String(on));
}

function centerOnMe() {
  if (!position) return;
  if (firstFix || map.getZoom() < 13) {
    map.setView(position, 16);
    firstFix = false;
  } else {
    map.panTo(position);
  }
}

function onPosition(pos) {
  const { latitude, longitude, accuracy } = pos.coords;
  position = L.latLng(latitude, longitude);

  if (!meMarker) {
    accuracyCircle = L.circle(position, {
      radius: accuracy, color: '#1a73e8', weight: 1, opacity: 0.4, fillOpacity: 0.12, interactive: false,
    }).addTo(map);
    meMarker = L.marker(position, {
      icon: L.divIcon({ className: 'me', html: '<i></i><b></b>', iconSize: [20, 20] }),
      interactive: false, keyboard: false, zIndexOffset: 1000,
    }).addTo(map);
  } else {
    meMarker.setLatLng(position);
    accuracyCircle.setLatLng(position).setRadius(accuracy);
  }

  setStatus(`דיוק: ${Math.round(accuracy)} מ'`, accuracy <= 30 ? 'ok' : '');
  if (following) centerOnMe();
}

function onPositionError(err) {
  if (err.code === err.PERMISSION_DENIED) {
    setStatus('אין הרשאת מיקום', 'bad');
    toast('הגישה למיקום נחסמה. אשרו מיקום לאתר בהגדרות הדפדפן או הטלפון, ואז לחצו על כפתור המיקום.', 9000);
    stopWatch();
  } else if (err.code === err.POSITION_UNAVAILABLE) {
    setStatus('GPS לא זמין', 'bad');
  } else {
    setStatus('מחפש GPS...');
  }
}

function stopWatch() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function startWatch() {
  if (!window.isSecureContext) return setStatus('נדרש HTTPS לצורך GPS', 'bad');
  if (!('geolocation' in navigator)) return setStatus('המכשיר לא תומך במיקום', 'bad');
  stopWatch();
  if (!position) setStatus('מחפש GPS...');
  watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
    enableHighAccuracy: true, maximumAge: 2000, timeout: 20000,
  });
}

map.on('dragstart', () => setFollowing(false));
$('locateBtn').addEventListener('click', () => {
  setFollowing(true);
  if (watchId === null) startWatch();
  if (position) centerOnMe();
  else toast('עדיין אין מיקום. המפה תתמרכז כשיתקבל.');
});

/* ================= מסך דולק ================= */

let wakeLock = null;
let wakeWanted = false;

async function acquireWake() {
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
    return true;
  } catch {
    return false;
  }
}

$('wakeBtn').addEventListener('click', async () => {
  if (!('wakeLock' in navigator)) {
    return toast('הדפדפן לא תומך בהשארת המסך דולק. אפשר להאריך את זמן כיבוי המסך בהגדרות הטלפון.', 7000);
  }
  wakeWanted = !wakeWanted;
  if (wakeWanted && !(await acquireWake())) {
    wakeWanted = false;
    toast('לא ניתן להשאיר את המסך דולק כרגע (ייתכן שמצב חיסכון בסוללה פעיל).');
  } else if (!wakeWanted && wakeLock) {
    await wakeLock.release();
  }
  $('wakeBtn').setAttribute('aria-pressed', String(wakeWanted));
  if (wakeWanted) toast('המסך יישאר דולק', 2000);
});

// iOS ואנדרואיד משחררים את הנעילה ועלולים להשהות GPS ברקע
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wakeWanted && !wakeLock) acquireWake();
  if (watchId !== null) startWatch();
});

/* ================= מקור הנתונים ================= */

class LayerError extends Error {}

function describeError(err) {
  if (err instanceof LayerError) return err.message;
  if (err.name === 'AbortError') return 'השרת לא הגיב בזמן.';
  if (!navigator.onLine) return 'אין חיבור לאינטרנט.';
  // fetch שנכשל ברשת או בגלל CORS זורק TypeError, והדפדפן לא מבדיל ביניהם
  if (err instanceof TypeError) return 'לא ניתן להגיע לשרת השכבה (תקלת רשת או חסימת CORS).';
  return 'שגיאה בטעינת השכבה.';
}

async function fetchJson(url, signal) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => ctrl.abort());
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new LayerError(`שרת השכבה החזיר שגיאה ${res.status}.`);
    let data;
    try {
      data = await res.json();
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new LayerError('התשובה אינה JSON. בדקו את KM_LAYER_URL.');
    }
    // ArcGIS מחזיר שגיאות עם קוד HTTP 200
    if (data.error) {
      const needsToken = [498, 499].includes(data.error.code);
      throw new LayerError(needsToken ? 'השכבה דורשת הרשאה (token).' : `שגיאת ArcGIS: ${data.error.message}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const isFile = /\.(geo)?json$/i.test(KM_LAYER_URL);
const baseUrl = KM_LAYER_URL.trim().replace(/\/query\/?(\?.*)?$/i, '').replace(/\?.*$/, '').replace(/\/$/, '');

function makeFeature(lat, lng, props) {
  const roadKey = findKey(props, ROAD_FIELDS);
  const kmKey = findKey(props, KM_FIELDS);
  return {
    lat, lng, props, roadKey, kmKey,
    road: roadKey ? String(props[roadKey] ?? '').trim() : '',
    km: kmKey ? props[kmKey] : null,
  };
}

/* --- קובץ GeoJSON --- */
let filePromise = null;
function loadFile() {
  filePromise ??= fetchJson(KM_LAYER_URL).then((data) => {
    if (!Array.isArray(data.features)) throw new LayerError('הקובץ אינו GeoJSON תקין.');
    const list = data.features
      .filter((f) => f.geometry?.type === 'Point')
      .map((f) => makeFeature(f.geometry.coordinates[1], f.geometry.coordinates[0], f.properties || {}));
    if (list.length && (Math.abs(list[0].lat) > 90 || Math.abs(list[0].lng) > 180)) {
      throw new LayerError('הקובץ אינו ב-WGS84. יש להמיר אותו מרשת ישראל.');
    }
    return list;
  }).catch((err) => { filePromise = null; throw err; });
  return filePromise;
}

/* --- ArcGIS REST --- */
let metaPromise = null;
function loadMeta() {
  metaPromise ??= fetchJson(`${baseUrl}?f=json`).then((meta) => {
    if (!Array.isArray(meta.fields)) {
      throw new LayerError('הכתובת אינה של שכבה. ודאו שהיא מסתיימת במספר, למשל ‎/MapServer/3');
    }
    const names = Object.fromEntries(meta.fields.map((f) => [f.name, f]));
    return {
      fields: names,
      roadKey: findKey(names, ROAD_FIELDS),
      kmKey: findKey(names, KM_FIELDS),
      pageSize: Math.min(meta.maxRecordCount || 1000, 1000),
      paging: meta.advancedQueryCapabilities?.supportsPagination !== false,
    };
  }).catch((err) => { metaPromise = null; throw err; });
  return metaPromise;
}

async function queryRest(params, limit, signal) {
  const meta = await loadMeta();
  const out = [];
  let truncated = false;
  for (let offset = 0; ; ) {
    const q = new URLSearchParams({
      f: 'json', where: '1=1', outFields: '*', returnGeometry: 'true', outSR: '4326', ...params,
    });
    if (meta.paging) {
      q.set('resultOffset', offset);
      q.set('resultRecordCount', Math.min(meta.pageSize, limit - out.length));
    }
    const data = await fetchJson(`${baseUrl}/query?${q}`, signal);
    const batch = data.features || [];
    for (const f of batch) {
      if (f.geometry) out.push(makeFeature(f.geometry.y, f.geometry.x, f.attributes));
    }
    offset += batch.length;
    truncated = Boolean(data.exceededTransferLimit);
    if (!truncated || !batch.length || !meta.paging || out.length >= limit) break;
  }
  return { list: out, truncated };
}

async function featuresInBounds(bounds, signal) {
  if (isFile) {
    const all = (await loadFile()).filter((f) => bounds.contains([f.lat, f.lng]));
    return { list: all.slice(0, MAX_FEATURES), truncated: all.length > MAX_FEATURES };
  }
  return queryRest({
    geometry: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
  }, MAX_FEATURES, signal);
}

/* --- GeoServer: WMS לתצוגה, GetFeatureInfo ללחיצה, WFS לחיפוש --- */
const isWms = /[?&]service=wms/i.test(KM_LAYER_URL);
const wms = (() => {
  if (!isWms) return null;
  const url = new URL(KM_LAYER_URL);
  const params = Object.fromEntries([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
  return { base: url.origin + url.pathname, layers: params.layers, styles: params.styles || '', version: params.featureversion };
})();

let wmsLayer = null;
if (wms) {
  wmsLayer = L.tileLayer.wms(wms.base, {
    layers: wms.layers, styles: wms.styles, format: 'image/png', transparent: true, version: '1.3.0',
    minZoom: MIN_ZOOM, maxZoom: 19, ...(wms.version && { featureversion: wms.version }),
  });
  wmsLayer.on('tileerror', () => note('שרת השכבה לא החזיר תמונה. ייתכן שהגישה מאתר חיצוני חסומה.'));
  wmsLayer.addTo(map);
}

function fromGeoJson(data, click) {
  return (data.features || []).map((f) => {
    let ll = click;
    if (f.geometry?.type === 'Point') {
      const [x, y] = f.geometry.coordinates;
      // ערכים גדולים הם מטרים (EPSG:3857), אחרת מעלות
      ll = Math.abs(x) > 180 ? L.CRS.EPSG3857.unproject(L.point(x, y)) : L.latLng(y, x);
    }
    return ll && makeFeature(ll.lat, ll.lng, f.properties || {});
  }).filter(Boolean);
}

let infoCtrl = null;
async function identify(latlng) {
  infoCtrl?.abort();
  const ctrl = (infoCtrl = new AbortController());
  const b = map.getBounds();
  const sw = L.CRS.EPSG3857.project(b.getSouthWest());
  const ne = L.CRS.EPSG3857.project(b.getNorthEast());
  const size = map.getSize();
  const pt = map.latLngToContainerPoint(latlng);
  const q = new URLSearchParams({
    service: 'WMS', version: '1.3.0', request: 'GetFeatureInfo',
    layers: wms.layers, query_layers: wms.layers, styles: wms.styles,
    crs: 'EPSG:3857', bbox: [sw.x, sw.y, ne.x, ne.y].join(','),
    width: Math.round(size.x), height: Math.round(size.y), i: Math.round(pt.x), j: Math.round(pt.y),
    info_format: 'application/json', feature_count: '5', buffer: '20',
  });
  try {
    const data = await fetchJson(`${wms.base}?${q}`, ctrl.signal);
    if (ctrl.signal.aborted || !$('layerToggle').checked) return;
    const found = fromGeoJson(data, latlng);
    found.sort((a, c) => latlng.distanceTo([a.lat, a.lng]) - latlng.distanceTo([c.lat, c.lng]));
    if (found.length) openSheet(found[0]);
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.error(err);
    toast(`לא ניתן לקבל פרטים. ${describeError(err)}`);
  }
}

function wfsUrl(extra) {
  return `${wms.base}?${new URLSearchParams({
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: wms.layers,
    outputFormat: 'application/json', srsName: 'EPSG:4326', ...extra,
  })}`;
}

async function searchWfs(road, km) {
  // דגימה של אבן אחת כדי לגלות את שמות השדות וסוגיהם
  const sample = (await fetchJson(wfsUrl({ count: '1' }))).features?.[0]?.properties;
  const roadKey = sample && findKey(sample, ROAD_FIELDS);
  const kmKey = sample && findKey(sample, KM_FIELDS);
  if (!roadKey || !kmKey) throw new LayerError('לא זוהו שדות כביש וק"מ בשכבה.');
  const isText = typeof sample[roadKey] === 'string';
  if (!isText && !/^\d+$/.test(road)) return [];
  const filter = `${roadKey} = ${isText ? `'${road}'` : road} AND ${kmKey} BETWEEN ${km - TOLERANCE} AND ${km + TOLERANCE}`;
  return fromGeoJson(await fetchJson(wfsUrl({ count: '500', CQL_FILTER: filter })));
}

/* ================= תצוגת האבנים ================= */

let loadedBounds = null;
let loadedFeatures = [];
let loadedTruncated = false;
let loadCtrl = null;
let loadTimer;

function clearRequest() {
  clearTimeout(loadTimer);
  loadCtrl?.abort();
  loadCtrl = null;
}

function render() {
  kmGroup.clearLayers();
  const z = map.getZoom();
  if (!$('layerToggle').checked || z < MIN_ZOOM) return;
  const view = map.getBounds().pad(0.2);
  const visible = loadedFeatures.filter((f) => view.contains([f.lat, f.lng]));
  const labels = z >= LABEL_ZOOM && visible.length <= 300;

  for (const f of visible) {
    let layer;
    if (labels) {
      const el = document.createElement('div');
      el.className = 'km-label';
      const km = document.createElement('strong');
      km.textContent = fmtKm(f.km);
      const road = document.createElement('small');
      road.textContent = f.road;
      el.append(km, road);
      layer = L.marker([f.lat, f.lng], {
        icon: L.divIcon({ className: 'km-icon', html: el, iconSize: [44, 36] }),
      });
    } else {
      layer = L.circleMarker([f.lat, f.lng], {
        renderer, radius: 4, color: '#fff', weight: 1.5, fillColor: '#0b6b3a', fillOpacity: 1,
      });
    }
    layer.on('click', () => openSheet(f)).addTo(kmGroup);
  }
}

async function refresh() {
  if (!$('layerToggle').checked) return note('');
  if (!KM_LAYER_URL) return note('שכבת אבני הק"מ לא הוגדרה (KM_LAYER_URL בקובץ app.js).');
  if (wms) return note(map.getZoom() < MIN_ZOOM ? 'התקרבו במפה כדי לראות אבני ק"מ' : '');
  if (map.getZoom() < MIN_ZOOM) {
    clearRequest();
    kmGroup.clearLayers();
    return note('התקרבו במפה כדי לראות אבני ק"מ');
  }
  // אם כל התצוגה כבר טעונה במלואה, אין צורך בבקשה נוספת
  if (loadedBounds?.contains(map.getBounds()) && !loadedTruncated) {
    clearRequest();
    render();
    return note('');
  }
  clearRequest();
  const ctrl = (loadCtrl = new AbortController());
  const bounds = map.getBounds().pad(0.5);
  note('טוען אבני ק"מ...');
  try {
    const { list, truncated } = await featuresInBounds(bounds, ctrl.signal);
    if (ctrl.signal.aborted) return;
    loadedBounds = bounds;
    loadedFeatures = list;
    loadedTruncated = truncated;
    render();
    note(truncated ? 'מוצג רק חלק מהאבנים. התקרבו לפרטים מלאים.' : (list.length ? '' : 'אין אבני ק"מ באזור זה'));
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.error(err);
    note(`${describeError(err)} הזיזו את המפה כדי לנסות שוב.`);
  }
}

map.on('moveend', () => {
  clearTimeout(loadTimer);
  // במעקב בנסיעה המפה זזה כל שנייה, ולכן לא מבטלים בקשה שעדיין מכסה את התצוגה
  if (loadedBounds?.contains(map.getBounds()) && !loadedTruncated && map.getZoom() >= MIN_ZOOM) {
    render();
    return;
  }
  loadTimer = setTimeout(refresh, 350);
});

$('layerToggle').addEventListener('change', () => {
  if ($('layerToggle').checked) {
    kmGroup.addTo(map);
    wmsLayer?.addTo(map);
    refresh();
  } else {
    wmsLayer?.remove();
    infoCtrl?.abort();
    clearRequest();
    kmGroup.clearLayers();
    closeSheet();
    note('');
  }
});

/* ================= חלון פרטים ================= */

let highlight = null;

function closeSheet() {
  $('sheet').hidden = true;
  $('fabs').hidden = false;
  highlight?.remove();
}

function openSheet(f) {
  $('sheetTitle').textContent = `כביש ${f.road || '?'} · ק"מ ${fmtKm(f.km)}`;
  const body = $('sheetBody');
  body.replaceChildren();
  const add = (label, value) => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    body.append(dt, dd);
  };
  for (const [key, value] of Object.entries(f.props)) {
    if (key === f.roadKey || key === f.kmKey || HIDDEN_FIELDS.test(key)) continue;
    if (value === null || String(value).trim() === '') continue;
    add(LABELS[key.toUpperCase()] || key, String(value));
  }
  add('נ.צ.', `\u2066${f.lat.toFixed(5)}, ${f.lng.toFixed(5)}\u2069`);
  if (position) {
    const d = position.distanceTo([f.lat, f.lng]);
    add('מרחק ממך (אווירי)', d < 1000 ? `${Math.round(d)} מ'` : `${(d / 1000).toFixed(1)} ק"מ`);
  }
  $('navWaze').href = `https://waze.com/ul?ll=${f.lat},${f.lng}&navigate=yes`;
  $('navGoogle').href = `https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lng}`;

  highlight?.remove();
  highlight = L.circleMarker([f.lat, f.lng], {
    radius: 18, color: '#f9ab00', weight: 4, fill: false, interactive: false,
  }).addTo(map);
  $('sheet').hidden = false;
  $('fabs').hidden = true;
}

$('sheetClose').addEventListener('click', closeSheet);
map.on('click', (e) => {
  closeSheet();
  if (wms && $('layerToggle').checked && map.getZoom() >= MIN_ZOOM) identify(e.latlng);
});

/* ================= חיפוש ================= */

const TOLERANCE = 1; // אם אין אבן מדויקת, מחפשים עד ק"מ אחד לכל כיוון

async function searchFeatures(road, km) {
  if (wms) return searchWfs(road, km);
  if (isFile) {
    return (await loadFile()).filter((f) =>
      f.road.toUpperCase() === road && f.km !== null && Math.abs(Number(f.km) - km) <= TOLERANCE);
  }
  const meta = await loadMeta();
  if (!meta.roadKey || !meta.kmKey) {
    throw new LayerError('לא זוהו שדות כביש וק"מ. עדכנו את ROAD_FIELDS ו-KM_FIELDS.');
  }
  const isText = (k) => meta.fields[k].type === 'esriFieldTypeString';
  if (!isText(meta.roadKey) && !/^\d+$/.test(road)) return [];
  const roadValue = isText(meta.roadKey) ? `'${road}'` : road;
  const range = isText(meta.kmKey)
    ? `${meta.kmKey} = '${km}'`
    : `${meta.kmKey} >= ${km - TOLERANCE} AND ${meta.kmKey} <= ${km + TOLERANCE}`;
  const { list } = await queryRest({ where: `${meta.roadKey} = ${roadValue} AND ${range}` }, 500);
  return list;
}

$('search').addEventListener('submit', async (e) => {
  e.preventDefault();
  // רק אותיות וספרות, כדי שלא ניתן יהיה להזריק תנאים לשאילתה
  const road = $('road').value.trim().toUpperCase();
  const km = Number($('km').value.trim().replace(',', '.'));
  if (!/^[0-9A-Zא-ת]{1,5}$/.test(road) || $('km').value.trim() === '' || !Number.isFinite(km) || km < 0) {
    return toast('הזינו מספר כביש וקילומטר תקינים.');
  }
  if (!KM_LAYER_URL) return toast('החיפוש דורש הגדרה של KM_LAYER_URL.');

  document.activeElement?.blur();
  $('searchBtn').disabled = true;
  try {
    const matches = await searchFeatures(road, km);
    if (!matches.length) return toast(`לא נמצאה אבן ק"מ ${km} בכביש ${road}.`);
    // הקרובה ביותר לק"מ המבוקש, ובשוויון הקרובה ביותר אליכם
    const origin = position || map.getCenter();
    const diff = (f) => Math.round(Math.abs(Number(f.km) - km) * 1000);
    matches.sort((a, b) => diff(a) - diff(b) || origin.distanceTo([a.lat, a.lng]) - origin.distanceTo([b.lat, b.lng]));
    const best = matches[0];

    setFollowing(false);
    if (!$('layerToggle').checked) {
      $('layerToggle').checked = true;
      kmGroup.addTo(map);
      wmsLayer?.addTo(map);
    }
    map.setView([best.lat, best.lng], 16);
    openSheet(best);
    refresh();
    if (diff(best) > 0) toast(`אין אבן בדיוק בק"מ ${km}. מוצגת הקרובה: ${fmtKm(best.km)}.`);
  } catch (err) {
    console.error(err);
    toast(describeError(err), 7000);
  } finally {
    $('searchBtn').disabled = false;
  }
});

/* ================= אתחול ================= */

document.addEventListener('gesturestart', (e) => e.preventDefault()); // זום דף ב-iOS
window.addEventListener('offline', () => toast('אין חיבור לאינטרנט. המפה עלולה לא להיטען.'));
window.addEventListener('online', () => refresh());

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('service-worker.js').catch(console.warn);
}

startWatch();
refresh();
