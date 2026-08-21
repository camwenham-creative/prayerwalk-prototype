import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.111.0/+esm';

const SUPABASE_URL = 'https://ahsahfiqehskudspdpbq.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_JVmVLl6aFOfuPOmjYeLhiA_ZKM5dA9k';
const APP_URL = 'https://camwenham-creative.github.io/prayerwalk-prototype/';
const STORAGE_FOCUS = 'prayerwalk.focus.v1';
const LEGACY_WALKS = 'prayerwalk.walks.v1';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const state = {
  user: null,
  profile: null,
  walks: [],
  posts: [],
  focuses: [],
  encouragementCounts: new Map(),
  myEncouragements: new Set(),
  communityCoverage: [],
  communityStats: { walks: 0, distance_metres: 0, walkers: 0, areas: 0 },
  selectedFocus: null,
  authMode: 'signup',
  pendingAction: null,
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
  coverageMap: null,
  coverageLayer: null,
  communityMap: null,
  communityLayer: null,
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

async function init() {
  bindNavigation();
  bindActions();
  const { data: { session } } = await supabase.auth.getSession();
  state.user = session?.user || null;
  await loadAllData();
  renderAll();
  updateAuthUI();

  supabase.auth.onAuthStateChange(async (_event, session) => {
    state.user = session?.user || null;
    await loadAllData();
    renderAll();
    updateAuthUI();
    if (state.user && state.pendingAction === 'start') {
      state.pendingAction = null;
      closeAuthModal();
      startWalk('gps');
    }
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

function bindNavigation() {
  navButtons.forEach(btn => btn.addEventListener('click', async () => {
    if (btn.dataset.view === 'communityView') await loadCommunityData();
    showView(btn.dataset.view);
  }));
}

function bindActions() {
  $('startWalkBtn').addEventListener('click', () => {
    if (!state.user) return openAuthModal('start');
    startWalk('gps');
  });
  $('demoWalkBtn').addEventListener('click', () => startWalk('demo'));
  $('pauseBtn').addEventListener('click', togglePause);
  $('finishBtn').addEventListener('click', finishWalk);
  $('centreBtn').addEventListener('click', centreMap);
  $('savePrivateBtn').addEventListener('click', () => saveFinishedWalk(false));
  $('shareBtn').addEventListener('click', () => saveFinishedWalk(true));
  $('accountBtn').addEventListener('click', () => openAuthModal());
  $('authCloseBtn').addEventListener('click', closeAuthModal);
  $('authModal').addEventListener('click', e => { if (e.target === $('authModal')) closeAuthModal(); });
  $('signupTab').addEventListener('click', () => setAuthMode('signup'));
  $('signinTab').addEventListener('click', () => setAuthMode('signin'));
  $('authForm').addEventListener('submit', handleAuthSubmit);
  $('signOutBtn').addEventListener('click', async () => {
    await supabase.auth.signOut();
    closeAuthModal();
    toast('Signed out. Your cloud walks remain safe in your account.');
  });
}

async function loadAllData() {
  await Promise.all([loadFocuses(), loadCommunityData()]);
  if (state.user) await loadUserData();
  else {
    state.profile = null;
    state.walks = [];
    state.myEncouragements = new Set();
  }
  restoreSelectedFocus();
}

async function loadFocuses() {
  const { data, error } = await supabase.from('prayer_focuses').select('id,slug,title,prompt').eq('is_active', true).order('created_at');
  if (!error) state.focuses = data || [];
}

async function loadUserData() {
  const [profileResult, walksResult] = await Promise.all([
    supabase.from('profiles').select('id,display_name,avatar_initial,church_name,bio').eq('id', state.user.id).maybeSingle(),
    supabase.from('walks').select('id,started_at,ended_at,distance_metres,duration_seconds,route,reflection,standout_reflection,visibility,focus_id,mode,created_at').order('created_at', { ascending: false }).limit(100)
  ]);
  state.profile = profileResult.data || null;
  state.walks = (walksResult.data || []).map(normaliseWalk);
}

async function loadCommunityData() {
  const { data: posts, error: postsError } = await supabase
    .from('community_posts')
    .select('id,walk_id,user_id,display_name,avatar_initial,distance_metres,duration_seconds,reflection,standout_reflection,focus_id,approximate_area,created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (!postsError) state.posts = posts || [];

  const ids = state.posts.map(p => p.id);
  state.encouragementCounts = new Map();
  state.myEncouragements = new Set();
  if (ids.length) {
    const { data: encouragements } = await supabase.from('encouragements').select('post_id,user_id').in('post_id', ids);
    (encouragements || []).forEach(e => {
      state.encouragementCounts.set(e.post_id, (state.encouragementCounts.get(e.post_id) || 0) + 1);
      if (state.user && e.user_id === state.user.id) state.myEncouragements.add(e.post_id);
    });
  }

  const [coverageResult, statsResult] = await Promise.all([
    supabase.from('community_coverage_summary').select('cell_lat,cell_lng,walk_count').order('walk_count', { ascending: false }),
    supabase.from('community_stats_summary').select('walks,distance_metres,walkers,areas').eq('id', 'weekly').maybeSingle()
  ]);
  if (!coverageResult.error) state.communityCoverage = coverageResult.data || [];
  if (!statsResult.error && statsResult.data) state.communityStats = statsResult.data;
}

function normaliseWalk(w) {
  return {
    id: w.id,
    startedAt: w.started_at,
    endedAt: w.ended_at,
    distanceM: w.distance_metres,
    durationSec: w.duration_seconds,
    route: Array.isArray(w.route) ? w.route : [],
    reflection: w.reflection,
    standout: w.standout_reflection,
    visibility: w.visibility,
    focus: w.focus_id,
    mode: w.mode,
    createdAt: w.created_at
  };
}

function showView(viewId) {
  views.forEach(v => v.classList.toggle('active', v.id === viewId));
  navButtons.forEach(b => b.classList.toggle('active', b.dataset.view === viewId));
  $('bottomNav').classList.toggle('hidden', viewId === 'walkView' || viewId === 'finishView');
  if (viewId === 'communityView') { renderCommunity(); setTimeout(() => state.communityMap?.invalidateSize(), 80); }
  if (viewId === 'profileView') renderProfile();
  if (viewId === 'homeView') { renderHome(); setTimeout(() => state.coverageMap?.invalidateSize(), 80); }
}

function openAuthModal(pendingAction = null) {
  if (pendingAction) state.pendingAction = pendingAction;
  $('authModal').classList.remove('hidden');
  updateAuthUI();
}

function closeAuthModal() {
  $('authModal').classList.add('hidden');
  if (!state.user) state.pendingAction = null;
}

function setAuthMode(mode) {
  state.authMode = mode;
  const signup = mode === 'signup';
  $('signupTab').classList.toggle('active', signup);
  $('signinTab').classList.toggle('active', !signup);
  $('displayNameField').classList.toggle('hidden', !signup);
  $('authSubmitBtn').textContent = signup ? 'Create account' : 'Sign in';
  $('authPassword').autocomplete = signup ? 'new-password' : 'current-password';
  $('authMessage').textContent = '';
}

function updateAuthUI() {
  const signedIn = Boolean(state.user);
  $('signedOutAuth').classList.toggle('hidden', signedIn);
  $('signedInAuth').classList.toggle('hidden', !signedIn);
  if (signedIn) {
    const name = state.profile?.display_name || state.user.email?.split('@')[0] || 'Prayer Walker';
    const initial = state.profile?.avatar_initial || name[0]?.toUpperCase() || 'P';
    $('accountBtn').textContent = initial;
    $('accountBtn').classList.add('signed-in');
    $('accountName').textContent = name;
    $('accountEmail').textContent = state.user.email || '';
    $('accountAvatar').textContent = initial;
    $('homeAuthNote').textContent = 'Your completed walks are securely saved to your PrayerWalk account.';
  } else {
    $('accountBtn').textContent = 'Sign in';
    $('accountBtn').classList.remove('signed-in');
    $('homeAuthNote').textContent = 'Create an account to save walks across devices and join the community.';
    setAuthMode(state.authMode);
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  const displayName = $('authDisplayName').value.trim();
  const message = $('authMessage');
  $('authSubmitBtn').disabled = true;
  message.textContent = state.authMode === 'signup' ? 'Creating your account…' : 'Signing you in…';

  try {
    if (state.authMode === 'signup') {
      if (!displayName) throw new Error('Please add a display name.');
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName }, emailRedirectTo: APP_URL }
      });
      if (error) throw error;
      if (!data.session) {
        message.textContent = 'Account created. Check your email to confirm it, then return here and sign in.';
      } else {
        message.textContent = 'Welcome to PrayerWalk.';
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      message.textContent = 'Signed in.';
      closeAuthModal();
    }
  } catch (error) {
    message.textContent = friendlyAuthError(error?.message || 'Unable to continue.');
  } finally {
    $('authSubmitBtn').disabled = false;
  }
}

function friendlyAuthError(message) {
  if (/invalid login/i.test(message)) return 'Email or password not recognised.';
  if (/password/i.test(message) && /characters|short/i.test(message)) return 'Use a password of at least 8 characters.';
  return message;
}

function ensureMap() {
  if (state.map) { setTimeout(() => state.map.invalidateSize(), 50); return; }
  state.map = L.map('map', { zoomControl: true }).setView([51.5074, -0.1657], 16);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(state.map);
  state.routeLine = L.polyline([], { color: '#315c45', weight: 6, opacity: 0.9, lineCap: 'round' }).addTo(state.map);
}

async function startWalk(mode) {
  if (mode === 'gps' && !state.user) return openAuthModal('start');
  stopTracking();
  resetWalkState();
  state.mode = mode;
  state.startTime = Date.now();
  showView('walkView');
  ensureMap();
  $('walkModeLabel').textContent = mode === 'demo' ? 'Simulated prototype' : 'Live GPS';
  renderSelectedFocus();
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
  state.watchId = navigator.geolocation.watchPosition(onGpsPosition, onGpsError, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

function startDemoRoute() {
  let index = 0;
  const tick = () => {
    if (state.isPaused) return;
    const point = demoRoute[index];
    acceptPoint({ lat: point[0], lng: point[1], accuracy: 6, timestamp: Date.now() }, true);
    index = (index + 1) % demoRoute.length;
  };
  tick();
  state.demoTimer = setInterval(tick, 1100);
}

function onGpsPosition(position) {
  if (state.isPaused) return;
  const { latitude, longitude, accuracy } = position.coords;
  if (accuracy && accuracy > 60) { setGpsStatus(`Waiting for a better GPS signal (${Math.round(accuracy)}m)`, 'warn'); return; }
  setGpsStatus(accuracy ? `GPS active · ±${Math.round(accuracy)}m` : 'GPS active', '');
  acceptPoint({ lat: latitude, lng: longitude, accuracy: accuracy || 0, timestamp: position.timestamp || Date.now() });
}

function onGpsError(error) {
  const messages = { 1: 'Location permission denied', 2: 'Unable to determine location', 3: 'Location request timed out' };
  setGpsStatus(messages[error.code] || 'GPS error', 'error');
  if (error.code === 1) toast('Allow location access to record a real walk, or use the simulated walk.');
}

function acceptPoint(point, demo = false) {
  if (state.isPaused) return;
  if (state.lastAccepted) {
    const segment = haversineMetres(state.lastAccepted, point);
    const minMove = demo ? 0 : 3;
    const maxJump = demo ? 500 : 180;
    if (segment < minMove) { updateMarker(point); return; }
    if (segment > maxJump) { setGpsStatus('Ignored an unlikely GPS jump', 'warn'); return; }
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
  if (!state.marker) state.marker = L.circleMarker(latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#315c45', fillOpacity: 1 }).addTo(state.map);
  else state.marker.setLatLng(latlng);
  if (!state.accuracyCircle) state.accuracyCircle = L.circle(latlng, { radius: Math.max(point.accuracy || 4, 4), color: '#315c45', opacity: .15, fillColor: '#315c45', fillOpacity: .08, weight: 1 }).addTo(state.map);
  else { state.accuracyCircle.setLatLng(latlng); state.accuracyCircle.setRadius(Math.max(point.accuracy || 4, 4)); }
}

function togglePause() {
  if (!state.startTime) return;
  if (!state.isPaused) {
    state.isPaused = true; state.pausedAt = Date.now(); $('pauseBtn').textContent = 'Resume'; setGpsStatus('Walk paused', 'warn');
  } else {
    state.isPaused = false; state.pausedMs += Date.now() - state.pausedAt; state.pausedAt = null; $('pauseBtn').textContent = 'Pause'; setGpsStatus(state.mode === 'demo' ? 'Demo walk running' : 'GPS active', '');
  }
  updateWalkUI();
}

function finishWalk() {
  if (!state.startTime) return;
  const endedAt = Date.now();
  state.finishedDraft = {
    startedAt: new Date(state.startTime).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    distanceM: Math.round(state.distanceM),
    durationSec: Math.max(1, Math.round(activeDurationMs() / 1000)),
    route: [...state.route],
    mode: state.mode,
    focus: state.selectedFocus?.id || null,
    focusTitle: state.selectedFocus?.title || null,
  };
  stopTracking();
  $('finishDistance').textContent = formatDistance(state.finishedDraft.distanceM);
  $('finishDuration').textContent = formatDurationWords(state.finishedDraft.durationSec);
  $('prayerReflection').value = '';
  $('standoutReflection').value = '';
  showView('finishView');
}

async function saveFinishedWalk(share) {
  if (!state.finishedDraft) return;
  if (!state.user) {
    state.pendingAction = 'save';
    return openAuthModal();
  }
  const btn = share ? $('shareBtn') : $('savePrivateBtn');
  btn.disabled = true;
  const draft = state.finishedDraft;
  const payload = {
    user_id: state.user.id,
    started_at: draft.startedAt,
    ended_at: draft.endedAt,
    distance_metres: draft.distanceM,
    duration_seconds: draft.durationSec,
    route: draft.route,
    reflection: $('prayerReflection').value.trim() || null,
    standout_reflection: $('standoutReflection').value.trim() || null,
    visibility: share ? 'community' : 'private',
    focus_id: draft.focus,
    mode: draft.mode
  };
  const { error } = await supabase.from('walks').insert(payload);
  btn.disabled = false;
  if (error) { toast(`Could not save walk: ${error.message}`); return; }

  state.finishedDraft = null;
  await Promise.all([loadUserData(), loadCommunityData()]);
  renderAll();
  showView('homeView');
  toast(share ? 'Walk saved and reflection shared — your exact route stays private.' : 'Prayer walk saved privately to your account.');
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
  state.route = []; state.distanceM = 0; state.lastAccepted = null; state.startTime = null; state.pausedAt = null; state.pausedMs = 0; state.isPaused = false; state.finishedDraft = null;
  if (state.routeLine) state.routeLine.setLatLngs([]);
  if (state.marker && state.map) { state.map.removeLayer(state.marker); state.marker = null; }
  if (state.accuracyCircle && state.map) { state.map.removeLayer(state.accuracyCircle); state.accuracyCircle = null; }
  $('pauseBtn').textContent = 'Pause';
}

function startTimer() { if (state.timerId) clearInterval(state.timerId); state.timerId = setInterval(updateWalkUI, 500); }
function activeDurationMs() { if (!state.startTime) return 0; const now = state.isPaused && state.pausedAt ? state.pausedAt : Date.now(); return Math.max(0, now - state.startTime - state.pausedMs); }
function updateWalkUI() { $('distanceValue').textContent = (state.distanceM / 1000).toFixed(2); const totalSec = Math.floor(activeDurationMs()/1000); $('timeValue').textContent = `${String(Math.floor(totalSec/60)).padStart(2,'0')}:${String(totalSec%60).padStart(2,'0')}`; }
function centreMap() { if (state.map && state.lastAccepted) state.map.setView([state.lastAccepted.lat, state.lastAccepted.lng], 17, { animate: true }); }
function setGpsStatus(text, type) { const el=$('gpsStatus'); el.textContent=text; el.className=`status-pill${type?` ${type}`:''}`; }

function renderAll() { renderHome(); renderCommunity(); renderProfile(); updateAuthUI(); }

function renderHome() {
  const walks = state.walks;
  const cutoff = Date.now() - 7*24*3600000;
  const week = walks.filter(w => new Date(w.createdAt).getTime() >= cutoff);
  $('weekWalks').textContent = week.length;
  $('weekDistance').textContent = formatDistance(week.reduce((s,w)=>s+(w.distanceM||0),0));
  $('weekTime').textContent = formatDurationWords(week.reduce((s,w)=>s+(w.durationSec||0),0));
  renderWalkList($('recentWalks'), walks.slice(0,4));
  renderSelectedFocus();
  renderCoverageMap(walks);
}

function renderProfile() {
  const walks = state.walks;
  const signedIn = Boolean(state.user);
  const name = state.profile?.display_name || 'Your PrayerWalk';
  const initial = state.profile?.avatar_initial || 'P';
  $('profileName').textContent = signedIn ? name : 'Your PrayerWalk';
  $('profileAvatar').textContent = signedIn ? initial : 'P';
  $('profileSub').textContent = signedIn ? 'Your private record of time spent walking and praying.' : 'Sign in to keep a private record of your walks across devices.';
  $('profileWalks').textContent = walks.length;
  $('profileDistance').textContent = formatDistance(walks.reduce((s,w)=>s+(w.distanceM||0),0));
  $('profileTime').textContent = formatDurationWords(walks.reduce((s,w)=>s+(w.durationSec||0),0));
  renderWalkList($('profileWalkList'), walks);
}

function renderWalkList(container, walks) {
  if (!state.user) { container.innerHTML = '<div class="empty-state">Sign in to see your saved prayer walks here.</div>'; return; }
  if (!walks.length) { container.innerHTML = '<div class="empty-state">Your completed prayer walks will appear here.</div>'; return; }
  container.innerHTML = walks.map(w => `<article class="walk-card"><div class="walk-card-top"><strong>${formatDistance(w.distanceM)} · ${formatDurationWords(w.durationSec)}</strong><span class="walk-meta">${relativeDate(w.createdAt)}</span></div><p class="walk-reflection">${escapeHtml(w.reflection || w.standout || 'Private prayer walk')}</p><div class="walk-meta">${w.visibility === 'community' ? 'Reflection shared · exact route private' : 'Private to you'}</div></article>`).join('');
}

function renderCommunity() {
  const stats = state.communityStats || {};
  $('communityWalks').textContent = Number(stats.walks || 0).toLocaleString();
  $('communityDistance').textContent = formatDistance(Number(stats.distance_metres || 0));
  $('communityAreas').textContent = Number(stats.areas || 0).toLocaleString();
  renderCommunityMap();
  renderFocuses();

  if (!state.posts.length) {
    $('communityFeed').innerHTML = '<div class="empty-state"><strong>Be part of the beginning.</strong><br>No reflections have been shared yet. Complete a real walk and choose “Share Reflection” to encourage the first PrayerWalk community.</div>';
    return;
  }
  $('communityFeed').innerHTML = state.posts.map(p => {
    const focus = state.focuses.find(f => f.id === p.focus_id);
    const prayed = state.myEncouragements.has(p.id);
    const count = state.encouragementCounts.get(p.id) || 0;
    const disabled = !state.user ? '' : '';
    return `<article class="feed-card">
      <div class="feed-top"><div class="feed-person"><div class="feed-avatar">${escapeHtml(p.avatar_initial || p.display_name?.[0] || 'P')}</div><div><strong>${escapeHtml(p.display_name)}</strong><div class="feed-meta">${escapeHtml(p.approximate_area || 'Local area')} · ${relativeDate(p.created_at)}</div></div></div><div class="feed-meta">${formatDistance(p.distance_metres)} · ${formatDurationWords(p.duration_seconds)}</div></div>
      ${focus ? `<span class="focus-badge">${escapeHtml(focus.title)}</span>` : ''}
      <p class="feed-reflection">“${escapeHtml(p.reflection || '')}”</p>
      <button class="encourage-btn" type="button" data-encourage="${p.id}" ${prayed ? 'disabled' : disabled}>${prayed ? '✓' : '🙏'} Prayed with you${count ? ` · ${count}` : ''}</button>
    </article>`;
  }).join('');
  document.querySelectorAll('[data-encourage]').forEach(btn => btn.addEventListener('click', () => encouragePost(btn.dataset.encourage)));
}

async function encouragePost(postId) {
  if (!state.user) { openAuthModal(); toast('Sign in to pray with someone in the community.'); return; }
  if (state.myEncouragements.has(postId)) return;
  const { error } = await supabase.from('encouragements').insert({ post_id: postId, user_id: state.user.id });
  if (error) { toast('Could not add encouragement.'); return; }
  await loadCommunityData();
  renderCommunity();
  toast('You joined them in prayer.');
}

function renderFocuses() {
  const activeId = state.selectedFocus?.id;
  if (!state.focuses.length) { $('focusList').innerHTML = '<div class="empty-state">Prayer focuses are loading.</div>'; return; }
  $('focusList').innerHTML = state.focuses.map(f => {
    const sharedCount = state.posts.filter(p => p.focus_id === f.id).length;
    return `<article class="focus-card${f.id===activeId?' active':''}"><div class="focus-copy"><strong>${escapeHtml(f.title)}</strong><p>${escapeHtml(f.prompt)}</p></div><span class="focus-count">${sharedCount ? `${sharedCount} shared reflection${sharedCount===1?'':'s'}` : 'Community focus'}</span><button class="focus-btn" type="button" data-focus="${f.id}">${f.id===activeId?'✓ Taking this focus':'Take this into my next walk'}</button></article>`;
  }).join('');
  document.querySelectorAll('[data-focus]').forEach(btn => btn.addEventListener('click', () => {
    const focus = state.focuses.find(f => f.id === btn.dataset.focus); if (!focus) return;
    state.selectedFocus = focus; localStorage.setItem(STORAGE_FOCUS, focus.id); renderFocuses(); renderSelectedFocus(); toast(`${focus.title} added to your next prayer walk.`);
  }));
}

function restoreSelectedFocus() { const id=localStorage.getItem(STORAGE_FOCUS); state.selectedFocus = state.focuses.find(f=>f.id===id) || null; }
function renderSelectedFocus() {
  const focus=state.selectedFocus, home=$('selectedFocusHome'), active=$('activeFocusLabel'), finish=$('finishFocus');
  if (!focus) { home?.classList.add('hidden'); active?.classList.add('hidden'); finish?.classList.add('hidden'); return; }
  if (home) { home.innerHTML=`<strong>Community prayer focus</strong>${escapeHtml(focus.title)} · ${escapeHtml(focus.prompt)}`; home.classList.remove('hidden'); }
  if (active) { active.textContent=`Prayer focus: ${focus.title}`; active.classList.remove('hidden'); }
  if (finish) { finish.textContent=`You took the community focus “${focus.title}” into this walk.`; finish.classList.remove('hidden'); }
}

function ensureCoverageMap() {
  if (state.coverageMap) return;
  state.coverageMap=L.map('coverageMap',{zoomControl:false,scrollWheelZoom:false}).setView([51.5074,-0.1657],14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(state.coverageMap);
  state.coverageLayer=L.layerGroup().addTo(state.coverageMap);
}
function renderCoverageMap(walks=state.walks) {
  ensureCoverageMap(); state.coverageLayer.clearLayers();
  const routed=walks.filter(w=>Array.isArray(w.route)&&w.route.length>1);
  $('coverageEmpty').classList.toggle('hidden',routed.length>0);
  $('coverageNote').textContent=routed.length?`${routed.length} private route${routed.length===1?'':'s'}`:'Your saved routes';
  if(!routed.length){state.coverageMap.setView([51.5074,-0.1657],14);setTimeout(()=>state.coverageMap.invalidateSize(),50);return;}
  const bounds=[]; routed.slice().reverse().forEach((w,index)=>{const latest=index===routed.length-1;L.polyline(w.route,{color:'#315c45',weight:latest?6:4,opacity:latest?.9:.33,lineCap:'round'}).addTo(state.coverageLayer);w.route.forEach(pt=>bounds.push(pt));});
  state.coverageMap.fitBounds(bounds,{padding:[24,24],maxZoom:16}); setTimeout(()=>state.coverageMap.invalidateSize(),50);
}

function ensureCommunityMap() {
  if(state.communityMap)return;
  state.communityMap=L.map('communityMap',{zoomControl:false,scrollWheelZoom:false}).setView([54,-2],5);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(state.communityMap);
  state.communityLayer=L.layerGroup().addTo(state.communityMap);
}
function renderCommunityMap() {
  ensureCommunityMap(); state.communityLayer.clearLayers();
  const cells=state.communityCoverage || [];
  if(!cells.length){ state.communityMap.setView([54,-2],5); setTimeout(()=>state.communityMap.invalidateSize(),50); return; }
  const bounds=[]; const max=Math.max(...cells.map(c=>Number(c.walk_count)||1));
  cells.forEach(c=>{const lat=Number(c.cell_lat),lng=Number(c.cell_lng),count=Number(c.walk_count)||1;const opacity=.16+Math.min(.42,(count/max)*.42);L.circle([lat,lng],{radius:650,stroke:false,fillColor:'#315c45',fillOpacity:opacity}).bindPopup(`<strong>${count} prayer walk${count===1?'':'s'}</strong><br>Anonymous community coverage`).addTo(state.communityLayer);bounds.push([lat,lng]);});
  state.communityMap.fitBounds(bounds,{padding:[28,28],maxZoom:12}); setTimeout(()=>state.communityMap.invalidateSize(),50);
}

function haversineMetres(a,b){const R=6371000,rad=d=>d*Math.PI/180,dLat=rad(b.lat-a.lat),dLon=rad(b.lng-a.lng),lat1=rad(a.lat),lat2=rad(b.lat),h=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.sqrt(h));}
function formatDistance(m){return `${(Number(m||0)/1000).toFixed(Number(m||0)>=10000?1:2)} km`;}
function formatDurationWords(sec){const total=Math.max(0,Math.round(Number(sec||0))),h=Math.floor(total/3600),m=Math.floor((total%3600)/60);if(h)return `${h}h ${m}m`;return `${Math.max(1,m)}m`;}
function relativeDate(iso){const ms=Date.now()-new Date(iso).getTime(),mins=Math.max(0,Math.floor(ms/60000));if(mins<1)return'just now';if(mins<60)return`${mins}m ago`;const hours=Math.floor(mins/60);if(hours<24)return`${hours}h ago`;return`${Math.floor(hours/24)}d ago`;}
function escapeHtml(value){return String(value??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#039;','"':'&quot;'}[c]));}
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast._timer);toast._timer=setTimeout(()=>el.classList.remove('show'),2800);}

window.addEventListener('beforeunload', stopTracking);
init();
