const FIELD_DATA = '/assets/map/jacksonville.geojson';
const GEOCODER = 'https://photon.komoot.io';
const JACKSONVILLE = [30.3275, -81.6582];
const CENSUS_CREDIT = '<a href="https://tigerweb.geo.census.gov/tigerweb/" target="_blank" rel="noopener">U.S. Census Bureau · TIGERweb</a>';
const OSM_CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';

const mapPaint = {
  water: { stroke: false, fillColor: '#aecfce', fillOpacity: 1 },
  local: { color: '#fafaf4', weight: 2.6, opacity: 1 },
  secondary: { color: '#f7ecb9', weight: 5.2, opacity: 1 },
  primary: { color: '#e9d5a1', weight: 5.8, opacity: 1 }
};
const districtLabels = [
  [30.3298, -81.6599, 'DOWNTOWN'], [30.3370, -81.6698, 'LAVILLA'],
  [30.3476, -81.6532, 'SPRINGFIELD'], [30.3180, -81.6767, 'BROOKLYN'],
  [30.3146, -81.6530, 'SOUTHBANK'], [30.3007, -81.6546, 'SAN MARCO'],
  [30.3250, -81.6390, 'SPORTS COMPLEX'], [30.3204, -81.6573, 'St. Johns River']
];

let map, field, street, pin, labels, mapPromise, pickHandler, noteTimer, retryTimer;
let tileWarning = false, desiredStyle = 'field', shownStyle = '', roadLabels = [];
const node = id => document.getElementById(id);

function html(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function mapNote(message, sticky = false) {
  const note = node('map-note');
  if (!note) return;
  clearTimeout(noteTimer);
  note.textContent = message || '';
  note.hidden = !message;
  if (message && !sticky) noteTimer = setTimeout(() => { note.hidden = true; }, 4600);
}

function leafletReady() {
  if (window.L) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (!document.querySelector('link[href="/vendor/leaflet/leaflet.css"]')) {
      const style = document.createElement('link');
      style.rel = 'stylesheet';
      style.href = '/vendor/leaflet/leaflet.css';
      document.head.append(style);
    }
    const script = document.createElement('script');
    script.src = '/vendor/leaflet/leaflet.js';
    script.onload = () => window.L ? resolve() : reject(Error('Map engine unavailable.'));
    script.onerror = () => { script.remove(); reject(Error('Map engine unavailable.')); };
    document.head.append(script);
  });
}

function insideField() {
  const center = map.getCenter();
  return map.getZoom() >= 14 && center.lat > 30.29 && center.lat < 30.365 &&
    center.lng > -81.70 && center.lng < -81.60;
}

function roadLabelCandidates(features) {
  const streets = new Map();
  for (const feature of features) {
    const { geometry, properties } = feature;
    const name = properties.n;
    if (geometry.type !== 'LineString' || !name ||
        !['local', 'secondary'].includes(properties.t) || /^(US Hwy|State Hwy)/.test(name)) continue;
    const line = geometry.coordinates;
    if (line.length < 2) continue;
    let length = 0;
    for (let i = 1; i < line.length; i++) {
      length += Math.hypot(line[i][0] - line[i-1][0], line[i][1] - line[i-1][1]);
    }
    if ((streets.get(name)?.length || 0) >= length) continue;
    const mid = Math.max(1, Math.floor(line.length / 2));
    const a = line[mid - 1], b = line[mid];
    let angle = Math.atan2(-(b[1] - a[1]), (b[0] - a[0]) * 0.86) * 180 / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    streets.set(name, { name, length, angle: Math.round(angle), point: [(a[1]+b[1])/2, (a[0]+b[0])/2] });
  }
  return [...streets.values()].sort((a,b) => b.length - a.length);
}

function addLabel(point, name, style, angle = 0) {
  const L = window.L;
  const icon = L.divIcon({
    className: 'map-label-anchor',
    html: '<span aria-hidden="true" class="base-label ' + style + '" style="--label-angle:' + angle + 'deg">' + html(name) + '</span>',
    iconSize: [0,0]
  });
  labels.addLayer(L.marker(point, { icon, interactive: false, keyboard: false, zIndexOffset: -180 }));
}

function refreshLabels() {
  if (!labels) return;
  labels.clearLayers();
  if (shownStyle !== 'field') return;
  const bounds = map.getBounds(), used = [];
  function fits(point, w, h) {
    if (!bounds.contains(point)) return false;
    const p = map.latLngToContainerPoint(point);
    const box = [p.x-w/2, p.y-h/2, p.x+w/2, p.y+h/2];
    if (used.some(a => a[0] < box[2] && a[2] > box[0] && a[1] < box[3] && a[3] > box[1])) return false;
    used.push(box);
    return true;
  }
  for (const [lat, lon, text] of districtLabels) {
    if (fits([lat,lon], 145, 32)) addLabel([lat,lon], text, text.includes('River') ? 'river' : 'district');
  }
  let count = 0;
  for (const road of roadLabels) {
    if (fits(road.point, Math.max(88, road.name.length*7), 33)) {
      addLabel(road.point, road.name, 'road-label', road.angle);
      if (++count >= 50) break;
    }
  }
}

function selectStyle(name) {
  if (!map || name === shownStyle) return;
  if (field && map.hasLayer(field)) {
    field.remove();
    map.attributionControl.removeAttribution(CENSUS_CREDIT);
  }
  if (street && map.hasLayer(street)) street.remove();
  shownStyle = name;
  if (name === 'field' && field) {
    field.addTo(map);
    map.attributionControl.addAttribution(CENSUS_CREDIT);
  } else {
    street.addTo(map);
  }
}

function drawActiveMap() {
  if (!map) return;
  const fieldRequested = desiredStyle === 'field' && insideField();
  if (fieldRequested && !field && !shownStyle) return;
  selectStyle(fieldRequested && field ? 'field' : 'street');
  refreshLabels();
}

async function loadField() {
  try {
    const response = await fetch(FIELD_DATA);
    if (!response.ok) throw Error('Field asset unavailable.');
    const data = await response.json();
    roadLabels = roadLabelCandidates(data.features);
    field = window.L.geoJSON(data, {
      interactive: false, smoothFactor: 1.3,
      style: feature => mapPaint[feature.properties.t]
    });
    drawActiveMap();
  } catch {
    selectStyle('street');
    mapNote('Loading the online street map.');
  }
}

function setMenu(open) {
  const menu=node('layer-menu'), button=node('map-layers');
  if (!menu || !button) return;
  menu.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  for (const choice of menu.querySelectorAll('[data-layer]')) {
    const chosen = choice.dataset.layer === desiredStyle;
    choice.classList.toggle('selected', chosen);
    choice.setAttribute('aria-pressed', String(chosen));
  }
}

function createMap() {
  const L = window.L;
  map = L.map('map', {
    preferCanvas: true, zoomControl: false, minZoom: 2, maxZoom: 19,
    attributionControl: true, worldCopyJump: true
  }).setView(JACKSONVILLE, 15);
  map.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: OSM_CREDIT, updateWhenIdle: true
  });
  street.on('tileerror', () => {
    if (tileWarning) return;
    tileWarning = true;
    if (field && insideField()) {
      desiredStyle = 'field';
      drawActiveMap();
      mapNote('Showing the bundled Jacksonville field map.');
    } else {
      mapNote('Street tiles are unavailable. You can still enter an address or use GPS.');
    }
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { tileWarning = false; }, 6500);
  });
  labels = L.layerGroup().addTo(map);
  map.on('moveend', drawActiveMap);
  map.on('movestart', () => setMenu(false));
  map.on('click', event => {
    if (pickHandler) pickHandler([event.latlng.lat, event.latlng.lng]);
    else setMenu(false);
  });
  const menu = node('layer-menu');
  menu?.querySelectorAll('[data-layer]').forEach(button => {
    button.onclick = () => {
      desiredStyle = button.dataset.layer;
      drawActiveMap();
      setMenu(false);
      if (desiredStyle === 'field' && !insideField()) mapNote('The field map covers downtown Jacksonville. Showing streets here.');
    };
  });
  const layersButton = node('map-layers');
  if (layersButton) layersButton.onclick = () => setMenu(menu?.hidden);
  loadField();
}

export async function ensureMap() {
  if (!mapPromise) {
    mapPromise = leafletReady().then(createMap).catch(() => {
      mapPromise = null;
      mapNote('Map unavailable. Use GPS or enter the street address.', true);
    });
  }
  await mapPromise;
  if (map) requestAnimationFrame(() => map.invalidateSize());
  return map;
}

function locationValid(coords) {
  return Array.isArray(coords) && coords.length === 2 && coords.every(Number.isFinite) &&
    Math.abs(coords[0]) <= 90 && Math.abs(coords[1]) <= 180;
}

export function showPin(coords, { center=true, example=false } = {}) {
  if (!map) return;
  if (pin) { pin.remove(); pin = null; }
  if (!locationValid(coords)) return;
  const L = window.L;
  const markerIcon = L.divIcon({
    className: 'issue-map-pin',
    html: '<span><i></i></span>', iconSize: [32,38], iconAnchor: [16,38]
  });
  const label=(example ? 'Illustrative location: ' : 'Issue location: ') + coords.map(x => x.toFixed(5)).join(', ');
  pin = L.marker(coords, { icon: markerIcon, title: label, alt: label, keyboard: true }).addTo(map);
  if (!center) return;
  const zoom = Math.max(15, map.getZoom());
  const panel=node('inspector'), width=map.getSize().x, height=map.getSize().y;
  const mobile=width<760;
  const sheetHeight=panel ? Math.min(panel.offsetHeight, height*.71) : height*.6;
  const mobileY=(height-sheetHeight-8+72)/2;
  const offset=mobile ? [0,Math.max(0,height/2-Math.max(80,mobileY))] : [Math.min(215,width*.18),0];
  const location=map.unproject(map.project(coords,zoom).add(offset),zoom);
  map.setView(location, zoom, { animate: !matchMedia('(prefers-reduced-motion: reduce)').matches });
}

export function pickMap(callback) {
  pickHandler = callback || null;
  node('map')?.classList.toggle('picking', Boolean(callback));
  if (callback) setMenu(false);
}

function formatAddress(p) {
  const locality = p.city || p.town || p.village || p.municipality || p.county || '';
  const road = p.street || p.road || p.pedestrian || '';
  const street = [p.housenumber || p.house_number, road].filter(Boolean).join(' ');
  const first = street || p.name || p.neighbourhood || p.district || '';
  return [...new Set([first, locality, p.state, p.postcode].filter(Boolean))].join(', ');
}

async function geocode(path, parameters, signal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const url = new URL(path, GEOCODER);
  for (const [key,value] of Object.entries(parameters)) url.searchParams.set(key, value);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 9000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!response.ok) throw Error('Address lookup unavailable.');
    const json = await response.json();
    return (json.features || []).flatMap(feature => {
      const p = feature.properties, point = feature.geometry?.coordinates;
      if (!p || !Array.isArray(point)) return [];
      const coords=[point[1], point[0]], address=formatAddress(p);
      if (!locationValid(coords) || !address) return [];
      return [{ address, coords, place: { city: p.city || p.town || p.village || '', state: p.state || '' } }];
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function reverseLocation(coords, signal) {
  if (!locationValid(coords)) return null;
  const results = await geocode('/reverse', { lat: coords[0], lon: coords[1], limit: 1 }, signal);
  return results[0] || null;
}

export function findAddress(query, signal) {
  const q=String(query||'').trim();
  return q ? geocode('/api/', { q, limit: 3 }, signal) : Promise.resolve([]);
}
