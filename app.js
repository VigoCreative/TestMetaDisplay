// MRBD Unit Test — Vigo Creative
// Chaque test suit la doc officielle Meta (wearables.developer.meta.com, Web Apps > Build).
'use strict';

const results = {};          // nom du test -> 'ok' | 'fail' | 'na'
const TOTAL = 12;

function finite(v) { return typeof v === 'number' && Number.isFinite(v); }
function fmt(v, d = 2) { return finite(v) ? v.toFixed(d) : '—'; }

function setStatus(name, state, text) {
  const el = document.getElementById('st-' + name);
  const label = { ok: 'OK', fail: 'ÉCHEC', na: 'INDISPONIBLE', run: 'EN COURS' }[state] || '';
  el.className = 'status ' + (state === 'run' ? '' : state);
  el.textContent = label + (text ? ' : ' + text : '');
  if (state !== 'run') { results[name] = state; renderSummary(); }
}

function renderSummary() {
  const v = Object.values(results);
  const ok = v.filter(s => s === 'ok').length;
  const fail = v.filter(s => s === 'fail').length;
  const na = v.filter(s => s === 'na').length;
  document.getElementById('summary').textContent =
    `${v.length}/${TOTAL} testés · ${ok} OK · ${fail} échec · ${na} indisponible`;
}

// 1. Affichage : taille réelle de la vue (cible de validation 600 × 600)
function testDisplay() {
  const w = window.innerWidth, h = window.innerHeight;
  setStatus('display', 'ok',
    `vue ${w}×${h} px, densité ${window.devicePixelRatio}\n${navigator.userAgent}`);
}

// 2. Entrées : on OBSERVE seulement les touches, sans preventDefault (la navigation du navigateur reste active)
let keyLog = [];
function startInputWatch() {
  document.addEventListener('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) return;
    keyLog.push(e.key.replace('Arrow', ''));
    keyLog = keyLog.slice(-6);
    const seen = new Set(keyLog);
    setStatus('input', 'ok', `touches reçues : ${keyLog.join(' ')} (${seen.size} différentes)`);
  });
}
function testInput() {
  setStatus('input', 'run', 'bouge haut / bas / gauche / droite, puis valide');
}

// 3. Capteurs tête : DeviceMotionEvent / DeviceOrientationEvent, une seule permission
let headAttached = false, lastHead = 0, headTimer = null;
const head = { ax: null, ay: null, az: null, a: null, b: null, g: null };
function onMotion(e) {
  const acc = e.accelerationIncludingGravity;
  if (acc && finite(acc.x) && finite(acc.y) && finite(acc.z)) { head.ax = acc.x; head.ay = acc.y; head.az = acc.z; lastHead = performance.now(); }
}
function onOrientation(e) {
  if (finite(e.alpha) && finite(e.beta) && finite(e.gamma)) { head.a = e.alpha; head.b = e.beta; head.g = e.gamma; lastHead = performance.now(); }
}
async function testHead() {
  const O = window.DeviceOrientationEvent, M = window.DeviceMotionEvent;
  if (!O && !M) { setStatus('head', 'na', 'API capteurs absente'); return; }
  const owner = typeof O?.requestPermission === 'function' ? O
              : typeof M?.requestPermission === 'function' ? M : null;
  try {
    const state = owner ? await owner.requestPermission() : 'granted';
    if (state !== 'granted') { setStatus('head', 'fail', 'permission refusée'); return; }
  } catch (err) { setStatus('head', 'fail', 'permission indisponible (' + err.name + ')'); return; }
  if (!headAttached) {
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrientation);
    headAttached = true;
  }
  setStatus('head', 'run', 'attente des premières mesures…');
  clearInterval(headTimer);
  const started = performance.now();
  headTimer = setInterval(() => {           // affichage limité à 4 fois par seconde
    if (lastHead === 0) {
      if (performance.now() - started > 5000) { clearInterval(headTimer); setStatus('head', 'fail', 'aucune mesure en 5 s'); }
      return;
    }
    const stale = performance.now() - lastHead > 2000 ? ' (mesures arrêtées)' : '';
    setStatus('head', stale ? 'fail' : 'ok',
      `accél. x ${fmt(head.ax)} y ${fmt(head.ay)} z ${fmt(head.az)} m/s²\n` +
      `orient. α ${fmt(head.a, 0)}° β ${fmt(head.b, 0)}° γ ${fmt(head.g, 0)}°${stale}`);
  }, 250);
}

// 4. Poignet : RelativeOrientationSensor 'emg-wrist', détection par le marqueur __imuQuatWrapped
let wrist = null, wristRef = null, wristCount = 0, wristLast = 0, wristTimer = null;
function hasWristSensor() {
  const C = window.RelativeOrientationSensor;
  return typeof C === 'function' && C.__imuQuatWrapped === true;
}
function toW3C(q, order) {
  if (!q || q.length < 4) return null;
  return order === 'xyzw' ? [q[0], q[1], q[2], q[3]] : [q[1], q[2], q[3], q[0]];
}
function twistAngle(q) { return 2 * Math.atan2(q[1], q[3]); }   // axe de l'avant-bras = +Y
function wrapAngle(a) { const x = (a + Math.PI) % (2 * Math.PI); return (x < 0 ? x + 2 * Math.PI : x) - Math.PI; }

async function testWrist() {
  if (wrist) {                                // 2e appui : on arrête (économise la batterie du bracelet)
    wrist.stop(); wrist = null; clearInterval(wristTimer);
    setStatus('wrist', results.wrist === 'ok' ? 'ok' : 'fail', `arrêté après ${wristCount} mesures`);
    return;
  }
  setStatus('wrist', 'run', 'recherche du capteur (jusqu\'à 5 s)…');
  const t0 = performance.now();
  while (!hasWristSensor() && performance.now() - t0 < 5000) await new Promise(r => setTimeout(r, 250));
  if (!hasWristSensor()) { setStatus('wrist', 'na', 'capteur du bracelet non exposé par ce navigateur'); return; }

  const order = window.RelativeOrientationSensor.__imuQuatOrder || 'wxyz';
  wristRef = null; wristCount = 0; wristLast = 0;
  try {
    wrist = new RelativeOrientationSensor({ sensorId: 'emg-wrist' });
  } catch (err) { setStatus('wrist', 'fail', 'création impossible (' + err.name + ')'); return; }
  wrist.addEventListener('reading', () => {
    const q = toW3C(wrist.quaternion, order);
    if (!q) return;
    wristCount++; wristLast = performance.now();
    if (wristCount < 10) return;              // les premières mesures se stabilisent
    const ang = twistAngle(q);
    if (wristRef === null) wristRef = ang;
    wrist._roll = wrapAngle(ang - wristRef) * 180 / Math.PI;
  });
  wrist.addEventListener('error', (e) => {
    const n = e.error && e.error.name;
    setStatus('wrist', 'fail', n === 'NotAllowedError' ? 'permission refusée'
      : n === 'NotReadableError' ? 'pas de flux (bracelet porté ?)' : 'erreur ' + n);
    wrist = null; clearInterval(wristTimer);
  });
  wrist.start();
  setStatus('wrist', 'run', `démarré (ordre ${order}), tourne le poignet…`);
  wristTimer = setInterval(() => {
    if (!wrist) return;
    if (wristCount === 0) {
      if (performance.now() - t0 > 12000) setStatus('wrist', 'fail', 'aucune mesure en 12 s (bracelet porté ?)');
      return;
    }
    setStatus('wrist', 'ok',
      `${wristCount} mesures · rotation ${fmt(wrist._roll, 0)}°\nappuie encore pour arrêter`);
  }, 250);
}

// 5. GPS : getCurrentPosition, seul timeout est pris en compte sur les lunettes
function testGps() {
  if (!navigator.geolocation) { setStatus('gps', 'na', 'API géolocalisation absente'); return; }
  setStatus('gps', 'run', 'demande de position (15 s max)…');
  navigator.geolocation.getCurrentPosition(
    (p) => setStatus('gps', 'ok',
      `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)} ± ${Math.round(p.coords.accuracy)} m`),
    (err) => setStatus('gps', 'fail',
      { 1: 'permission refusée', 2: 'position indisponible', 3: 'délai dépassé' }[err.code] || err.message),
    { timeout: 15000 });
}

// 6. Batterie : navigator.getBattery()
async function testBattery() {
  if (typeof navigator.getBattery !== 'function') { setStatus('battery', 'na', 'API batterie absente'); return; }
  try {
    const b = await navigator.getBattery();
    const show = () => setStatus('battery', 'ok',
      `${Math.round(b.level * 100)} %${b.charging ? ' (en charge)' : ''}`);
    show();
    b.addEventListener('levelchange', show);
    b.addEventListener('chargingchange', show);
  } catch (err) { setStatus('battery', 'fail', err.name); }
}

// 7. Voix : speechSynthesis, une seule voix en-US
function testSpeech() {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
    setStatus('speech', 'na', 'API voix absente'); return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance('Unit test, speech is working.');
  u.lang = 'en-US';
  u.onstart = () => setStatus('speech', 'run', 'lecture en cours…');
  u.onend = () => setStatus('speech', 'ok', 'phrase lue : « Unit test, speech is working. »');
  u.onerror = (e) => setStatus('speech', 'fail', 'erreur ' + e.error);
  setStatus('speech', 'run', 'envoi au haut-parleur…');
  speechSynthesis.speak(u);
}

// 8. Stockage : localStorage + sessionStorage, clés préfixées
function testStorage() {
  const key = 'vigo.unittest.' + Date.now();
  try {
    localStorage.setItem(key, 'ok'); sessionStorage.setItem(key, 'ok');
    const l = localStorage.getItem(key), s = sessionStorage.getItem(key);
    localStorage.removeItem(key); sessionStorage.removeItem(key);
    const runs = Number(localStorage.getItem('vigo.unittest.runs') || 0) + 1;
    localStorage.setItem('vigo.unittest.runs', String(runs));
    setStatus('storage', l === 'ok' && s === 'ok' ? 'ok' : 'fail',
      `écriture/lecture ${l === 'ok' && s === 'ok' ? 'réussies' : 'ratées'} · ouvertures mémorisées : ${runs}`);
  } catch (err) { setStatus('storage', 'fail', err.name); }
}

// 9. Saisie texte : le compositeur système renvoie le texte par input/change
function startTextWatch() {
  const f = document.getElementById('text-field');
  f.addEventListener('change', () => setStatus('text', f.value ? 'ok' : 'fail', `reçu : « ${f.value} »`));
  f.addEventListener('input', () => { if (f.value) setStatus('text', 'ok', `reçu : « ${f.value} »`); });
}

// 10. Historique : un pushState, puis le bouton Retour du système doit déclencher popstate
let historyPushed = false;
function testHistory() {
  if (!historyPushed) {
    history.pushState({ screen: 'test' }, '');
    historyPushed = true;
  }
  setStatus('history', 'run', 'fais maintenant « Retour » sur les lunettes');
}
window.addEventListener('popstate', () => {
  if (historyPushed) { historyPushed = false; setStatus('history', 'ok', 'Retour reçu (popstate)'); }
});

// 11 et 12. Caméra puis micro, une seule entrée à la fois (doc Meta : camera-and-mic)
// Il faut un compte développeur vérifié + le mode développeur.
// Rien n'est enregistré ni envoyé : image et son restent dans les lunettes.
let capture = null;          // { kind, stream, timer, ctx }
let capturePending = false;
let captureId = 0;

const CAPTURE_ERRORS = {
  NotAllowedError: 'accès refusé (voir Permissions dans le menu de l\'app)',
  NotFoundError: 'non exposé à l\'app (mode développeur actif ?)',
  NotReadableError: 'déjà utilisé par une autre capture ou un appel',
};

function stopCapture() {
  captureId++;
  if (!capture) return;
  const c = capture; capture = null;
  clearInterval(c.timer);
  c.stream.getTracks().forEach(t => t.stop());
  if (c.ctx) c.ctx.close().catch(() => {});
  if (c.kind === 'camera') {
    const v = document.getElementById('cam-view');
    v.srcObject = null; v.hidden = true;
  } else {
    document.getElementById('mic-bar').hidden = true;
  }
  const el = document.getElementById('st-' + c.kind);
  if (results[c.kind]) el.textContent = el.textContent.split('\n')[0] + '\narrêté';
  else setStatus(c.kind, 'fail', 'arrêté avant de recevoir des données');
}

async function testCapture(kind, constraints, watch) {
  if (capturePending) return;
  if (capture) { const same = capture.kind === kind; stopCapture(); if (same) return; }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    setStatus(kind, 'na', 'getUserMedia absent'); return;
  }
  const id = ++captureId;
  capturePending = true;
  delete results[kind];
  setStatus(kind, 'run', 'demande d\'autorisation…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (id !== captureId || document.hidden) {
      stream.getTracks().forEach(t => t.stop());
      setStatus(kind, 'fail', 'annulé, relance le test');
      return;
    }
    capture = { kind, stream, timer: null, ctx: null };
    stream.getTracks().forEach(t => t.addEventListener('ended', () => {
      if (capture && capture.stream === stream) stopCapture();
    }));
    watch(stream);
  } catch (err) {
    if (capture) stopCapture();
    setStatus(kind, err.name === 'NotFoundError' ? 'na' : 'fail',
      `${err.name} : ${CAPTURE_ERRORS[err.name] || err.message}`);
  } finally {
    capturePending = false;
  }
}

function testCamera() {
  // 720 × 1280 = maximum documenté pour une web app (défaut : 480 × 640)
  const video = { width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 30 } };
  testCapture('camera', { video }, (stream) => {
    const v = document.getElementById('cam-view');
    v.srcObject = stream; v.hidden = false;
    v.scrollIntoView({ block: 'nearest' });
    setStatus('camera', 'run', 'attente de la première image…');
    const t0 = performance.now();
    let lastTime = -1, moves = 0;
    capture.timer = setInterval(() => {
      if (v.videoWidth && v.currentTime !== lastTime) { lastTime = v.currentTime; moves++; }
      if (moves >= 3) {
        const s = stream.getVideoTracks()[0].getSettings();
        setStatus('camera', 'ok',
          `image en direct ${v.videoWidth}×${v.videoHeight}, ${s.frameRate ? Math.round(s.frameRate) : '?'} img/s\nappuie encore pour arrêter`);
      } else if (performance.now() - t0 > 6000) {
        setStatus('camera', 'fail', 'autorisée, mais aucune image en 6 s');
      }
    }, 250);
  });
}

function testMic() {
  testCapture('mic', { audio: true }, (stream) => {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    capture.ctx = ctx;
    ctx.resume().catch(() => {});
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);   // analysé seulement, jamais rejoué
    const buf = new Float32Array(an.fftSize);
    document.getElementById('mic-bar').hidden = false;
    const bar = document.getElementById('mic-level');
    setStatus('mic', 'run', 'parle, la barre doit bouger…');
    const t0 = performance.now();
    let max = 0;
    capture.timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const level = Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 400));
      max = Math.max(max, level);
      bar.style.inlineSize = level + '%';
      if (max >= 3) setStatus('mic', 'ok', `son reçu, niveau ${level} % (max ${max} %)\nappuie encore pour arrêter`);
      else if (performance.now() - t0 > 8000) setStatus('mic', 'fail', 'autorisé, mais aucun son en 8 s');
    }, 100);
  });
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stopCapture(); });
window.addEventListener('pagehide', stopCapture);

// Essai hors décompte : la vibration n'est pas documentée par Meta pour les web apps.
// navigator.vibrate() peut répondre « oui » sans rien faire vibrer : seul le porteur peut juger.
function testVibrate() {
  if (typeof navigator.vibrate !== 'function') {
    setStatus('vibrate', 'run', 'commande absente de ce navigateur, pas de vibration possible'); return;
  }
  const accepted = navigator.vibrate([400, 200, 400, 200, 800]);
  setStatus('vibrate', 'run', accepted
    ? 'commande acceptée : 2 courtes + 1 longue.\nAs-tu senti quelque chose, au poignet ou sur les lunettes ?'
    : 'commande refusée par le navigateur');
}

const RUN = {
  display: testDisplay, input: testInput, head: testHead, wrist: testWrist, gps: testGps,
  battery: testBattery, speech: testSpeech, storage: testStorage, history: testHistory, camera: testCamera, mic: testMic, vibrate: testVibrate,
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-run]');
  if (b && RUN[b.dataset.run]) RUN[b.dataset.run]();
});

history.replaceState({ screen: 'home' }, '');
startInputWatch();
startTextWatch();
testDisplay();
renderSummary();
