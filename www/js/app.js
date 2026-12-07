(function () {
'use strict';

/* ================= Configuration & stockage partagé (GitHub) ================= */
var CFG = window.JETON_CONFIG || {};
var CACHE_KEY = 'jeton_cache_v2';
var UNLOCK_KEY = 'jeton_unlocked';
var API = 'https://api.github.com/repos/' + CFG.repo + '/contents/' + CFG.path;
var REFRESH_MS = 20000;

function $(id) { return document.getElementById(id); }
function uid() { return Math.random().toString(36).slice(2, 10); }
function esc(s) { return String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }

function defaults() {
  return {
    appPassword: '123',
    adminPassword: 'MBOTY@marie1997',
    categories: [
      { id: 'c10', name: 'Jeton 10 jours', code: 'J10', color: '#22c55e', tokens: [] },
      { id: 'c20', name: 'Jeton 20 jours', code: 'J20', color: '#3b82f6', tokens: [] },
      { id: 'c30', name: 'Jeton 30 jours', code: 'J30', color: '#f59e0b', tokens: [] },
      { id: 'cp', name: 'Jeton personnalisé', code: 'JP', color: '#a855f7', tokens: [] }
    ]
  };
}

function headers() {
  return {
    'Authorization': 'Bearer ' + CFG.token,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}
function b64decode(s) {
  var bin = atob(s.replace(/\s/g, ''));
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function b64encode(str) {
  var bytes = new TextEncoder().encode(str), bin = '';
  for (var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin);
}

/* Lit le fichier partagé. Retourne { data, sha } (data = null si le fichier n'existe pas encore). */
function fetchRemote() {
  if (!CFG.repo || !CFG.token) return Promise.reject(new Error('Configuration GitHub manquante'));
  return fetch(API + '?t=' + Date.now(), { headers: headers(), cache: 'no-store' }).then(function (r) {
    if (r.status === 404) return { data: null, sha: null };
    if (!r.ok) throw new Error('GitHub ' + r.status);
    return r.json().then(function (j) {
      if (j.content && j.encoding === 'base64') return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
      // gros fichier (> 1 Mo) : lecture brute
      var h = headers(); h.Accept = 'application/vnd.github.raw+json';
      return fetch(API + '?t=' + Date.now(), { headers: h, cache: 'no-store' })
        .then(function (rr) { if (!rr.ok) throw new Error('GitHub ' + rr.status); return rr.json(); })
        .then(function (d) { return { data: d, sha: j.sha }; });
    });
  });
}

function pushRemote(d, sha) {
  var body = { message: 'maj jetons', content: b64encode(JSON.stringify(d)) };
  if (sha) body.sha = sha;
  var h = headers(); h['Content-Type'] = 'application/json';
  return fetch(API, { method: 'PUT', headers: h, body: JSON.stringify(body) }).then(function (r) {
    if (r.status === 409 || r.status === 422) { var e = new Error('conflit'); e.conflict = true; throw e; }
    if (!r.ok) throw new Error('GitHub ' + r.status);
    return r.json();
  });
}

/* Applique fn(d) sur la dernière version distante puis enregistre. fn retourne false pour annuler. */
function mutate(fn, tries) {
  tries = tries || 0;
  return fetchRemote().then(function (r) {
    var d = r.data || defaults();
    if (fn(d) === false) { setData(d); return false; }
    return pushRemote(d, r.sha).then(function () { setData(d); return true; }, function (e) {
      if (e.conflict && tries < 4) return mutate(fn, tries + 1);
      throw e;
    });
  });
}

var data = (function () {
  try { var d = JSON.parse(localStorage.getItem(CACHE_KEY)); if (d && Array.isArray(d.categories)) return d; } catch (e) {}
  return defaults();
})();
function setData(d) {
  data = d;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch (e) {}
}

/* ================= Interface ================= */
var currentCatId = null;
var currentScreen = 'screen-login';
var busy = false;
var lastSync = null;

function show(id) {
  currentScreen = id;
  var s = document.querySelectorAll('.screen');
  for (var i = 0; i < s.length; i++) s[i].classList.add('hidden');
  $(id).classList.remove('hidden');
}
var toastTimer = null;
function toast(msg) {
  var t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 2200);
}
function setStatus(ok, msg) {
  var el = $('sync-status');
  el.textContent = msg; el.className = 'sync-status' + (ok ? '' : ' err');
}
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function timeStr(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

function tokenCode(cat, t) { return cat.code + '-' + ('000' + t.n).slice(-3); }
function tokenText(cat, t) { return t.v ? t.v : tokenCode(cat, t); }
function counts(cat) {
  var sold = 0;
  cat.tokens.forEach(function (t) { if (t.sold) sold++; });
  return { vendu: sold, reste: cat.tokens.length - sold, total: cat.tokens.length };
}
function findCat(d, id) { return d.categories.filter(function (c) { return c.id === id; })[0]; }

/* Synchronisation */
function refresh(manual) {
  if (busy) return Promise.resolve();
  return fetchRemote().then(function (r) {
    if (r.data) setData(r.data);
    else if (manual) { /* pas encore de fichier : rien à charger */ }
    lastSync = new Date();
    setStatus(true, 'Synchronisé à ' + timeStr(lastSync));
    rerender();
    if (manual) toast('Actualisé');
  }, function (e) {
    setStatus(false, 'Hors ligne — données de ' + (lastSync ? timeStr(lastSync) : 'la dernière connexion'));
    if (manual) toast('Connexion impossible : ' + e.message);
  });
}
function rerender() {
  if (currentScreen === 'screen-home') renderHome();
  else if (currentScreen === 'screen-category') {
    if (findCat(data, currentCatId)) renderTokens(); else { renderHome(); show('screen-home'); }
  }
}
/* Action d'écriture avec verrou anti double-clic */
function act(fn, okMsg) {
  if (busy) { toast('Patientez…'); return Promise.resolve(); }
  busy = true;
  return mutate(fn).then(function (saved) {
    lastSync = new Date();
    setStatus(true, 'Synchronisé à ' + timeStr(lastSync));
    return saved;
  }).then(function (saved) {
    busy = false;
    if (saved && okMsg) toast(okMsg);
    return saved;
  }, function (e) {
    busy = false;
    toast('Échec : ' + e.message + ' — réessayez');
    return false;
  });
}

/* ---------- Accueil ---------- */
function renderHome() {
  var grid = $('categories-grid'); grid.innerHTML = '';
  data.categories.forEach(function (cat) {
    var c = counts(cat);
    var card = document.createElement('button');
    card.className = 'cat-card';
    card.style.setProperty('--cat-color', cat.color);
    card.innerHTML =
      '<div class="cat-name">' + esc(cat.name) + '</div>' +
      '<div class="cat-code">' + esc(cat.code) + '</div>' +
      '<div class="cat-stats"><span><b>' + c.vendu + '</b> vendus</span><span><b>' + c.reste + '</b> restants</span></div>';
    card.onclick = function () { openCategory(cat.id); };
    grid.appendChild(card);
  });
}
function renderBulkSelect() {
  var sel = $('bulk-cat'), keep = sel.value; sel.innerHTML = '';
  data.categories.forEach(function (cat) {
    var o = document.createElement('option'); o.value = cat.id; o.textContent = cat.name; sel.appendChild(o);
  });
  if (keep) sel.value = keep;
}

/* ---------- Catégorie ---------- */
function openCategory(id) {
  currentCatId = id;
  var cat = findCat(data, id);
  if (!cat) return;
  $('cat-title').textContent = cat.name;
  $('cat-header').style.setProperty('--cat-color', cat.color);
  renderTokens();
  show('screen-category');
}
function renderTokens() {
  var cat = findCat(data, currentCatId);
  if (!cat) return;
  var c = counts(cat);
  $('stat-sold').textContent = c.vendu;
  $('stat-reste').textContent = c.reste;
  $('cat-title').textContent = cat.name;
  var list = $('token-list'); list.innerHTML = '';
  var avail = cat.tokens.filter(function (t) { return !t.sold; }).sort(function (a, b) { return a.n - b.n; });
  if (!avail.length) { list.innerHTML = '<p class="empty">Aucun jeton disponible.</p>'; return; }
  var frag = document.createDocumentFragment();
  avail.forEach(function (t) {
    var row = document.createElement('div');
    row.className = 'token-row';
    row.innerHTML =
      '<div class="token-num">' + t.n + '</div>' +
      '<div class="token-main"><div class="token-value">' + esc(tokenText(cat, t)) + '</div>' +
      (t.v ? '<div class="token-sub">' + esc(tokenCode(cat, t)) + '</div>' : '') + '</div>' +
      '<div class="token-actions">' +
        '<button class="btn-copy">Copier</button>' +
        '<button class="btn-sell">Vendu</button>' +
      '</div>';
    row.querySelector('.btn-copy').onclick = function () { copyToken(cat, t); };
    row.querySelector('.btn-sell').onclick = function () { sellToken(cat.id, t.n); };
    frag.appendChild(row);
  });
  list.appendChild(frag);
}
function copyToken(cat, t) {
  var txt = tokenText(cat, t);
  function done() { toast('Jeton copié'); }
  function fallback() {
    var ta = document.createElement('textarea'); ta.value = txt;
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
  else fallback();
}
function sellToken(catId, n) {
  var already = false;
  act(function (d) {
    var cat = findCat(d, catId);
    var t = cat && cat.tokens.filter(function (x) { return x.n === n; })[0];
    if (!t) return false;
    if (t.sold) { already = true; return false; }
    t.sold = true; t.at = Date.now();
  }, 'Jeton vendu').then(function () {
    if (already) toast('Déjà vendu par quelqu\u2019un d\u2019autre');
    rerender();
  });
}
$('back-btn').onclick = function () { renderHome(); show('screen-home'); };
$('refresh-btn').onclick = function () { refresh(true); };
$('cat-refresh-btn').onclick = function () { refresh(true); };

/* ---------- Admin : connexion ---------- */
function openAdminModal() {
  $('admin-modal').classList.remove('hidden');
  $('admin-password').value = ''; $('admin-error').textContent = '';
}
$('admin-btn').onclick = openAdminModal;
$('admin-cancel').onclick = function () { $('admin-modal').classList.add('hidden'); };
$('admin-confirm').onclick = tryAdminLogin;
$('admin-password').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryAdminLogin(); });
function tryAdminLogin() {
  if ($('admin-password').value === data.adminPassword) {
    $('admin-modal').classList.add('hidden');
    renderBulkSelect(); renderSoldRecent(); show('screen-admin');
  } else $('admin-error').textContent = 'Mot de passe incorrect';
}
$('admin-back-btn').onclick = function () { renderHome(); show('screen-home'); };

/* ---------- Admin : actions ---------- */
function renderSoldRecent() {
  var box = $('sold-recent'); box.innerHTML = '';
  var all = [];
  data.categories.forEach(function (cat) {
    cat.tokens.forEach(function (t) { if (t.sold) all.push({ cat: cat, t: t }); });
  });
  all.sort(function (a, b) { return (b.t.at || 0) - (a.t.at || 0); });
  all = all.slice(0, 10);
  if (!all.length) { box.innerHTML = '<p class="hint">Aucun jeton vendu.</p>'; return; }
  all.forEach(function (x) {
    var row = document.createElement('div'); row.className = 'sold-row';
    row.innerHTML = '<span>' + esc(tokenText(x.cat, x.t)) + '</span><button>Remettre</button>';
    row.querySelector('button').onclick = function () {
      act(function (d) {
        var cat = findCat(d, x.cat.id);
        var t = cat && cat.tokens.filter(function (z) { return z.n === x.t.n; })[0];
        if (!t || !t.sold) return false;
        t.sold = false; t.at = null;
      }, 'Jeton remis en stock').then(renderSoldRecent);
    };
    box.appendChild(row);
  });
}
$('add-cat-btn').onclick = function () {
  var name = $('new-cat-name').value.trim();
  var code = $('new-cat-code').value.trim().toUpperCase();
  var color = $('new-cat-color').value;
  if (!name || !code) { toast('Remplissez nom et code'); return; }
  var dup = false;
  act(function (d) {
    if (d.categories.some(function (c) { return c.code === code; })) { dup = true; return false; }
    d.categories.push({ id: uid(), name: name, code: code, color: color, tokens: [] });
  }, 'Catégorie ajoutée').then(function () {
    if (dup) { toast('Code déjà utilisé'); return; }
    $('new-cat-name').value = ''; $('new-cat-code').value = '';
    renderBulkSelect();
  });
};
$('add-tokens-btn').onclick = function () {
  var catId = $('bulk-cat').value;
  var lines = $('bulk-text').value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!catId) { toast('Choisissez une catégorie'); return; }
  if (!lines.length) { toast('Collez au moins un jeton'); return; }
  var added = 0, skipped = 0;
  act(function (d) {
    var cat = findCat(d, catId);
    if (!cat) return false;
    var have = {}, max = 0;
    cat.tokens.forEach(function (t) { if (t.v) have[t.v] = 1; if (t.n > max) max = t.n; });
    added = 0; skipped = 0;
    lines.forEach(function (v) {
      if (have[v]) { skipped++; return; }
      have[v] = 1; max++; added++;
      cat.tokens.push({ n: max, v: v, sold: false, at: null });
    });
    if (!added) return false;
  }).then(function (saved) {
    if (saved) {
      $('bulk-text').value = ''; $('bulk-info').textContent = '';
      toast(added + ' jeton(s) publié(s)' + (skipped ? ' · ' + skipped + ' doublon(s) ignoré(s)' : ''));
    } else if (skipped) toast('Tous les jetons existent déjà');
  });
};
$('bulk-text').addEventListener('input', function () {
  var n = this.value.split(/\r?\n/).filter(function (s) { return s.trim(); }).length;
  $('bulk-info').textContent = n ? n + ' jeton(s) à publier' : '';
});
$('change-app-pass').onclick = function () {
  var v = $('new-app-pass').value.trim();
  if (v.length < 3) { toast('Minimum 3 caractères'); return; }
  act(function (d) { d.appPassword = v; }, 'Mot de passe App modifié').then(function () { $('new-app-pass').value = ''; });
};
$('change-admin-pass').onclick = function () {
  var v = $('new-admin-pass').value.trim();
  if (v.length < 3) { toast('Minimum 3 caractères'); return; }
  act(function (d) { d.adminPassword = v; }, 'Mot de passe Admin modifié').then(function () { $('new-admin-pass').value = ''; });
};
$('reset-btn').onclick = function () {
  if (!confirm('Effacer TOUTES les données pour tout le monde ?')) return;
  act(function (d) { var f = defaults(); f.appPassword = d.appPassword; f.adminPassword = d.adminPassword; Object.keys(d).forEach(function (k) { delete d[k]; }); Object.keys(f).forEach(function (k) { d[k] = f[k]; }); },
    'Données réinitialisées').then(function () { renderHome(); show('screen-home'); });
};

/* ---------- Connexion App ---------- */
$('login-btn').onclick = tryAppLogin;
$('login-password').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryAppLogin(); });
function tryAppLogin() {
  if ($('login-password').value === data.appPassword) {
    sessionStorage.setItem(UNLOCK_KEY, '1');
    renderHome(); show('screen-home');
    refresh(false);
  } else {
    $('login-error').textContent = 'Mot de passe incorrect';
    $('login-password').value = '';
  }
}

/* ---------- Démarrage ---------- */
function start() {
  fetchRemote().then(function (r) {
    if (r.data) setData(r.data);
    lastSync = new Date();
    setStatus(true, 'Synchronisé à ' + timeStr(lastSync));
  }, function () {
    setStatus(false, 'Hors ligne — dernières données connues');
  }).then(function () {
    if (sessionStorage.getItem(UNLOCK_KEY) === '1') { renderHome(); show('screen-home'); }
  });
  if (sessionStorage.getItem(UNLOCK_KEY) === '1') { renderHome(); show('screen-home'); }
  else show('screen-login');
  setInterval(function () {
    if (document.hidden || busy) return;
    if (currentScreen === 'screen-home' || currentScreen === 'screen-category') refresh(false);
  }, REFRESH_MS);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !busy && (currentScreen === 'screen-home' || currentScreen === 'screen-category')) refresh(false);
  });
}
start();

})();
