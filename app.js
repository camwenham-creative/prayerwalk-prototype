const STORAGE_WALKS = 'prayerwalk.walks.v1';
const STORAGE_POSTS = 'prayerwalk.posts.v1';

const state = {
  map: null,
  marker: null,
  accuracyCircle: null,
  routeLine: null,
  route: [],
  watchId: null,
  demoTimer: null,
  timerId: null,
  startTime: null,
  pausedAt: null,
  pausedMs: 0,
  isPaused: false,
  distanceM: 0,
  lastAccepted: null,
  mode: null,
  finishedDraft: null,
};

const demoRoute = [
  [51.50742, -0.16570], [51.50766, -0.16536], [51.50794, -0.16503],
  [51.50823, -0.16472], [51.50853, -0.16443], [51.50880, -0.16410],
  [51.50902, -0.16373], [51.50917, -0.16331], [51.50922, -0.16284],
  [51.50911, -0.16241], [51.50889, -0.16207], [51.50860, -0.16183],
  [51.50829, -0.16178], [51.50799, -0.16196], [51.50775, -0.16227],
  [51.50756, -0.16266], [51.50742, -0.16310], [51.50734, -0.16358],
  [51.50731, -0.16408], [51.50732, -0.16459], [51.50736, -0.16512],
  [51.50742, -0.16570]
];

const $ = (id) => document.getElementById(id);
const views = [...document.querySelectorAll('.view')];
const navButtons = [...document.querySelectorAll('.nav-btn')];

function init() {
  bindNavigation();
  bindActions();
  renderAll();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

function bindNavigation() {
  navButtons.forEach(btn => btn.addEventListener('click', () => showView(btn.dataset.view)));
}

function bindActions() {
  $('startWalkBtn').addEventListener('click', () => startWalk('gps'));
  $('demoWalkBtn').addEventListener('click', () => startWalk('demo'));
  $('pauseBtn').addEventListener('click', togglePause);
  $('finishBtn').addEventListener('click', finishWalk);
  $('centreBtn').addEventListener('click', centreMap);
  $('savePrivateBtn').addEventListener('click', () => saveFinishedWalk(false));
  $('shareBtn').addEventListener('click', () => saveFinishedWalk(true));
  $('resetBtn').addEventListener('click', resetPrototype);
}

function showView(viewId) {
  views.forEach(v => v.classList.toggle('active', v.id === viewId));
  navButtons.forEach(b => b.classList.toggle('active', b.dataset.view === viewId));
  $('bottomNav').classList.toggle('hidden', viewId === 'walkView' || viewId === 'finishView');
  if (viewId === 'communityView') renderCommunity();
  if (viewId === 'profileView') renderProfile();
  if (viewId === 'homeView') renderHome();
}

function ensureMap() {
  if (state.map) {
    setTimeout(() => state.map.invalidateSize(), 50);
    return;
  }
  state.map = L.map('map', { zoomControl: true }).setView([51.5074, -0.1657], 16);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(state.map);
  state.routeLine = L.polyline([], { color: '#315c45', weight: 6, opacity: 0.9, lineCap: 'round' }).addTo(state.map);
}

async function startWalk(mode) {
  stopTracking();
  resetWalkState();
  state.mode = mode;
  state.startTime = Date.now();
  showView('walkView');
  ensureMap();
  $('walkModeLabel').textContent = mode === 'demo' ? 'Simulated prototype' : 'Live GPS';
  updateWalkUI();
  startTimer();

  if (mode === 'demo') {
    setGpsStatus('Demo walk running', '');
    startDemoRoute();
    return;
  }

  if (!navigator.geolocation) {
    setGpsStatus('GPS unavailable in this browser', 'error');
    toast('This browser does not support geolocation. Try the simulated walk.');
    return;
  }

  setGpsStatus('Requesting location permission…', '');
  state.watchId = navigator.geolocation.watchPosition(
    onGpsPosition,
    onGpsError,
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
  );
}

function startDemoRoute() {
  let index = 0;
  const tick = () => {
    if (state.isPaused) return;
    const point = demoRoute[index];
    acceptPoint({ lat: point[0], lng: point[1], accuracy: 6, timestamp: Date.now() }, true);
    index += 1;
    if (index >= demoRoute.length) index = 0;
  };
  tick();
  state.demoTimer = setInterval(tick, 1100);
}

function onGpsPosition(position) {
  if (state.isPaused) return;
  const { latitude, longitude, accuracy } = position.coords;
  if (accuracy && accuracy > 60) {
    setGpsStatus(`Waiting for a better GPS signal (${Math.round(accuracy)}m)`, 'warn');
    return;
  }
  setGpsStatus(accuracy ? `GPS active · ±${Math.round(accuracy)}m` : 'GPS active', '');
  acceptPoint({ lat: latitude, lng: longitude, accuracy: accuracy || 0, timestamp: position.timestamp || Date.now() });
}

function onGpsError(error) {
  const messages = {
    1: 'Location permission denied',
    2: 'Unable to determine location',
    3: 'Location request timed out'
  };
  setGpsStatus(messages[error.code] || 'GPS error', 'error');
  if (error.code === 1) toast('Allow location access to record a real walk, or use the simulated walk.');
}

function acceptPoint(point, demo = false) {
  if (state.isPaused) return;

  if (state.lastAccepted) {
    const segment = haversineMetres(state.lastAccepted, point);
    const minMove = demo ? 0 : 3;
    const maxJump = demo ? 500 : 180;
    if (segment < minMove) {
      updateMarker(point);
      return;
    }
    if (segment > maxJump) {
      setGpsStatus('Ignored an unlikely GPS jump', 'warn');
      return;
    }
    state.distanceM += segment;
  }

  state.lastAccepted = point;
  state.route.push([point.lat, point.lng]);
  state.routeLine.setLatLngs(state.route);
  updateMarker(point);
  updateWalkUI();

  if (state.route.length === 1) state.map.setView([point.lat, point.lng], 17);
  else state.map.panTo([point.lat, point.lng], { animate: true, duration: 0.35 });
}

function updateMarker(point) {
  const latlng = [point.lat, point.lng];
  if (!state.marker) {
    state.marker = L.circleMarker(latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#315c45', fillOpacity: 1 }).addTo(state.map);
  } else state.marker.setLatLng(latlng);

  if (!state.accuracyCircle) {
    state.accuracyCircle = L.circle(latlng, { radius: Math.max(point.accuracy || 4, 4), color: '#315c45', opacity: .15, fillColor: '#315c45', fillOpacity: .08, weight: 1 }).addTo(state.map);
  } else {
    state.accuracyCircle.setLatLng(latlng);
    state.accuracyCircle.setRadius(Math.max(point.accuracy || 4, 4));
  }
}

function togglePause() {
  if (!state.startTime) return;
  if (!state.isPaused) {
    state.isPaused = true;
    state.pausedAt = Date.now();
    $('pauseBtn').textContent = 'Resume';
    setGpsStatus('Walk paused', 'warn');
  } else {
    state.isPaused = false;
    state.pausedMs += Date.now() - state.pausedAt;
    state.pausedAt = null;
    $('pauseBtn').textContent = 'Pause';
    setGpsStatus(state.mode === 'demo' ? 'Demo walk running' : 'GPS active', '');
  }
  updateWalkUI();
}

function finishWalk() {
  if (!state.startTime) return;
  const durationMs = activeDurationMs();
  state.finishedDraft = {
    id: `walk_${Date.now()}`,
    createdAt: new Date().toISOString(),
    distanceM: Math.round(state.distanceM),
    durationSec: Math.max(1, Math.round(durationMs / 1000)),
    route: [...state.route],
    mode: state.mode,
  };
  stopTracking();
  $('finishDistance').textContent = formatDistance(state.finishedDraft.distanceM);
  $('finishDuration').textContent = formatDurationWords(state.finishedDraft.durationSec);
  $('prayerReflection').value = '';
  $('standoutReflection').value = '';
  showView('finishView');
}

function saveFinishedWalk(share) {
  if (!state.finishedDraft) return;
  const walk = {
    ...state.finishedDraft,
    reflection: $('prayerReflection').value.trim(),
    standout: $('standoutReflection').value.trim(),
    visibility: share ? 'community' : 'private'
  };
  const walks = getWalks();
  walks.unshift(walk);
  localStorage.setItem(STORAGE_WALKS, JSON.stringify(walks.slice(0, 100)));

  if (share) {
    const posts = getPosts();
    posts.unshift({
      id: `post_${Date.now()}`,
      createdAt: walk.createdAt,
      name: 'You',
      initial: 'Y',
      distanceM: walk.distanceM,
      durationSec: walk.durationSec,
      reflection: walk.reflection || walk.standout || 'Spent some time walking and praying.',
      area: 'Local area',
      encouragements: 0,
      userPost: true
    });
    localStorage.setItem(STORAGE_POSTS, JSON.stringify(posts.slice(0, 50)));
  }

  state.finishedDraft = null;
  renderAll();
  showView('homeView');
  toast(share ? 'Walk saved and reflection shared — route kept private.' : 'Prayer walk saved privately.');
}

function stopTracking() {
  if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
  state.watchId = null;
  if (state.demoTimer) clearInterval(state.demoTimer);
  state.demoTimer = null;
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

function resetWalkState() {
  state.route = [];
  state.distanceM = 0;
  state.lastAccepted = null;
  state.startTime = null;
  state.pausedAt = null;
  state.pausedMs = 0;
  state.isPaused = false;
  state.finishedDraft = null;
  if (state.routeLine) state.routeLine.setLatLngs([]);
  if (state.marker && state.map) { state.map.removeLayer(state.marker); state.marker = null; }
  if (state.accuracyCircle && state.map) { state.map.removeLayer(state.accuracyCircle); state.accuracyCircle = null; }
  $('pauseBtn').textContent = 'Pause';
}

function startTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = setInterval(updateWalkUI, 500);
}

function activeDurationMs() {
  if (!state.startTime) return 0;
  const now = state.isPaused && state.pausedAt ? state.pausedAt : Date.now();
  return Math.max(0, now - state.startTime - state.pausedMs);
}

function updateWalkUI() {
  $('distanceValue').textContent = (state.distanceM / 1000).toFixed(2);
  const totalSec = Math.floor(activeDurationMs() / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  $('timeValue').textContent = `${mins}:${secs}`;
}

function centreMap() {
  if (!state.map || !state.lastAccepted) return;
  state.map.setView([state.lastAccepted.lat, state.lastAccepted.lng], 17, { animate: true });
}

function setGpsStatus(text, type) {
  const el = $('gpsStatus');
  el.textContent = text;
  el.className = `status-pill${type ? ` ${type}` : ''}`;
}

function haversineMetres(a, b) {
  const R = 6371000;
  const rad = (d) => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lng - a.lng);
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function getWalks() {
  try { return JSON.parse(localStorage.getItem(STORAGE_WALKS) || '[]'); } catch { return []; }
}

function getPosts() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(STORAGE_POSTS) || '[]'); } catch {}
  const samples = [
    { id: 'sample1', createdAt: new Date(Date.now() - 38 * 60000).toISOString(), name: 'Rachel', initial: 'R', distanceM: 3210, durationSec: 2480, reflection: 'Prayed for the families, teachers and children around our local primary school.', area: 'Local school area', encouragements: 8 },
    { id: 'sample2', createdAt: new Date(Date.now() - 4.2 * 3600000).toISOString(), name: 'James', initial: 'J', distanceM: 1880, durationSec: 1740, reflection: 'Walked through the town centre and prayed for people carrying things nobody else can see.', area: 'Town centre', encouragements: 14 },
    { id: 'sample3', createdAt: new Date(Date.now() - 28 * 3600000).toISOString(), name: 'Anna', initial: 'A', distanceM: 4560, durationSec: 3520, reflection: 'Thankful for the quiet. Prayed for neighbours and for opportunities to serve people nearby.', area: 'Neighbourhood', encouragements: 11 }
  ];
  return [...saved, ...samples].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function renderAll() {
  renderHome();
  renderCommunity();
  renderProfile();
}

function renderHome() {
  const walks = getWalks();
  const cutoff = Date.now() - 7 * 24 * 3600000;
  const week = walks.filter(w => new Date(w.createdAt).getTime() >= cutoff);
  const weekDistanceM = week.reduce((s, w) => s + (w.distanceM || 0), 0);
  const weekSec = week.reduce((s, w) => s + (w.durationSec || 0), 0);
  $('weekWalks').textContent = week.length;
  $('weekDistance').textContent = formatDistance(weekDistanceM);
  $('weekTime').textContent = formatDurationWords(weekSec);
  renderWalkList($('recentWalks'), walks.slice(0, 4));
}

function renderProfile() {
  const walks = getWalks();
  const distance = walks.reduce((s, w) => s + (w.distanceM || 0), 0);
  const seconds = walks.reduce((s, w) => s + (w.durationSec || 0), 0);
  $('profileWalks').textContent = walks.length;
  $('profileDistance').textContent = formatDistance(distance);
  $('profileTime').textContent = formatDurationWords(seconds);
  renderWalkList($('profileWalkList'), walks);
}

function renderWalkList(container, walks) {
  if (!walks.length) {
    container.innerHTML = '<div class="empty-state">Your completed prayer walks will appear here.</div>';
    return;
  }
  container.innerHTML = walks.map(w => {
    const safeReflection = escapeHtml(w.reflection || w.standout || 'Private prayer walk');
    return `<article class="walk-card">
      <div class="walk-card-top">
        <strong>${formatDistance(w.distanceM || 0)} · ${formatDurationWords(w.durationSec || 0)}</strong>
        <span class="walk-meta">${relativeDate(w.createdAt)}</span>
      </div>
      <p class="walk-reflection">${safeReflection}</p>
      <div class="walk-meta">${w.visibility === 'community' ? 'Reflection shared · route private' : 'Private'}</div>
    </article>`;
  }).join('');
}

function renderCommunity() {
  const posts = getPosts();
  $('communityFeed').innerHTML = posts.map(p => `<article class="feed-card">
    <div class="feed-top">
      <div class="feed-person">
        <div class="feed-avatar">${escapeHtml(p.initial || p.name?.[0] || '?')}</div>
        <div><strong>${escapeHtml(p.name)}</strong><div class="feed-meta">${escapeHtml(p.area || 'Local area')} · ${relativeDate(p.createdAt)}</div></div>
      </div>
      <div class="feed-meta">${formatDistance(p.distanceM)} · ${formatDurationWords(p.durationSec)}</div>
    </div>
    <p class="feed-reflection">“${escapeHtml(p.reflection || '')}”</p>
    <button class="encourage-btn" type="button" data-encourage="${escapeHtml(p.id)}">🙏 Prayed with you${p.encouragements ? ` · ${p.encouragements}` : ''}</button>
  </article>`).join('');
  document.querySelectorAll('[data-encourage]').forEach(btn => btn.addEventListener('click', () => {
    btn.textContent = '✓ Prayed with you';
    btn.disabled = true;
    toast('Encouragement added in the prototype.');
  }));
}

function formatDistance(m) {
  return `${(Number(m || 0) / 1000).toFixed(Number(m || 0) >= 10000 ? 1 : 2)} km`;
}

function formatDurationWords(sec) {
  const total = Math.max(0, Math.round(Number(sec || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

function relativeDate(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(ms / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[c]));
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove('show'), 2600);
}

function resetPrototype() {
  if (!confirm('Reset saved prototype walks and shared reflections on this device?')) return;
  stopTracking();
  localStorage.removeItem(STORAGE_WALKS);
  localStorage.removeItem(STORAGE_POSTS);
  resetWalkState();
  renderAll();
  showView('homeView');
  toast('Prototype reset.');
}

document.addEventListener('DOMContentLoaded', init);
window.addEventListener('beforeunload', stopTracking);
