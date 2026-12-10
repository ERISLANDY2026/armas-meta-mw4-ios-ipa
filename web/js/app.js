(function () {
  'use strict';
  var CHANNEL_URL = 'https://raw.githubusercontent.com/ERISLANDY2026/armas-meta-mw4-ios-ipa/main/meta.json';
  var LS_DATA = 'mw4_meta_json', LS_VER = 'mw4_meta_version', LS_CHECK = 'mw4_last_check';

  var data = window.META_SEED;
  try {
    var saved = localStorage.getItem(LS_DATA);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (parsed && parsed.version >= data.version) data = parsed;
    }
  } catch (e) {}

  /* ---------------- foto remota por el canal (v1.3) ----------------
     La foto sigue a la clase: si el meta le cambia los accesorios a
     un arma, su foto se regenera con la clase nueva y se publica en
     el canal con un campo image_remote {url, version} en su ficha.
     Al revisar actualizaciones, la app descarga esa foto y la
     guarda en su caché local (localStorage): la tarjeta muestra la
     copia descargada por encima de la foto del paquete. Si la
     descarga falla o el archivo no es una imagen válida, se queda
     con la que tuviera (caché anterior o la del paquete): nunca
     una tarjeta rota. Sin image_remote en la ficha, el
     comportamiento es idéntico al de siempre. */
  var LS_IMG = 'mw4_img_';
  var memImg = {}; // respaldo en memoria si localStorage no admite la foto
  function readImgCache(id) {
    if (memImg[id]) return memImg[id];
    try {
      var raw = localStorage.getItem(LS_IMG + id);
      if (raw) { var e = JSON.parse(raw); if (e && e.src) return e; }
    } catch (e) {}
    return null;
  }
  function dispImg(w) {
    var c = readImgCache(w.id);
    return c ? c.src : w.image;
  }
  function downloadRemoteImage(w, remote, want, done) {
    fetch(remote.url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.blob();
    }).then(function (blob) {
      // validar que de verdad es una imagen antes de guardarla
      var objUrl = URL.createObjectURL(blob);
      var probe = new Image();
      probe.onload = function () {
        URL.revokeObjectURL(objUrl);
        var fr = new FileReader();
        fr.onload = function () {
          var entry = { v: want, src: String(fr.result) };
          memImg[w.id] = entry;
          try { localStorage.setItem(LS_IMG + w.id, JSON.stringify(entry)); } catch (e) {}
          done(true);
        };
        fr.onerror = function () { done(false); };
        fr.readAsDataURL(blob);
      };
      probe.onerror = function () { URL.revokeObjectURL(objUrl); done(false); };
      probe.src = objUrl;
    }).catch(function () { done(false); });
  }
  function syncRemoteImages(fresh) {
    if (!fresh || !fresh.weapons) return;
    var changed = false, pending = 0, launched = false;
    function maybeRender() {
      if (launched && pending === 0 && changed) {
        render();
        if ($('compare').classList.contains('open')) renderCompare();
      }
    }
    fresh.weapons.forEach(function (fw) {
      var remote = fw.image_remote;
      if (remote && remote.url) {
        var want = String(remote.version || remote.hash || remote.url);
        var cur = readImgCache(fw.id);
        if (!cur || String(cur.v) !== want) {
          pending++;
          downloadRemoteImage(fw, remote, want, function (ok) {
            if (ok) changed = true;
            pending--; maybeRender();
          });
        }
      } else if (readImgCache(fw.id)) {
        // el canal manda: sin campo remoto, la foto vigente es la del paquete
        delete memImg[fw.id];
        try { localStorage.removeItem(LS_IMG + fw.id); } catch (e) {}
        changed = true;
      }
    });
    launched = true;
    maybeRender();
  }

  var $ = function (id) { return document.getElementById(id); };
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3400);
  }

  function fmtDateTime(ts) {
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() +
           ' · ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function showLastCheck() {
    var ts = null;
    try { ts = localStorage.getItem(LS_CHECK); } catch (e) {}
    $('lastCheck').textContent = ts ? fmtDateTime(parseInt(ts, 10)) : 'Sin revisar aún';
  }

  function copyCode(code) {
    function ok() { toast('Código copiado: ' + code); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(ok, function () { legacy(); });
    } else legacy();
    function legacy() {
      var ta = document.createElement('textarea');
      ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); }
      catch (e) { toast('Código: ' + code); }
      document.body.removeChild(ta);
    }
  }

  var SECTIONS = [
    { key: 'ar', title: 'Fusiles de asalto meta' },
    { key: 'smg', title: 'Subfusiles meta' }
  ];

  function fitLabel(fit) {
    if (fit === 'exacto') return 'Pieza: exacta';
    if (fit === 'interno') return 'Interno · sin pieza visible';
    return 'Pieza: aproximada';
  }

  function isMeta(w) {
    // La selección meta vive en el canal (meta_ids), no en el código:
    // la app la compone desde su biblioteca interna sin reinstalar.
    if (data.meta_ids && data.meta_ids.length) return data.meta_ids.indexOf(w.id) >= 0;
    return true;
  }

  /* ---------------- «Meta actual» (v1.5) ----------------
     Arriba de todo, la pareja Nº 1 del momento lado a lado: el
     fusil de asalto meta y el subfusil meta con mayor tasa de
     elección entre los que están en la selección meta vigente.
     Se recalcula en CADA render() desde los datos vigentes
     (semilla, caché local o canal): nada queda fijo en el código,
     así que cuando el canal trae otro Nº 1, la pareja de arriba
     cambia sola al aplicarse la actualización, sin reinstalar. */
  function pickNum(v) {
    var n = parseFloat(String(v == null ? '' : v).replace('%', '').replace(',', '.'));
    return isNaN(n) ? -1 : n;
  }
  function topMeta(secKey) {
    var best = null;
    data.weapons.forEach(function (w) {
      if (w.section !== secKey || !isMeta(w)) return;
      if (!best || pickNum(w.pick_rate) > pickNum(best.pick_rate)) best = w;
    });
    return best;
  }
  function topCard(w, secKey) {
    var secLabel = secKey === 'ar' ? 'Fusil de asalto' : 'Subfusil';
    return '<article class="card top-card">' +
      '<div class="hero" data-open="' + w.id + '"><img src="' + dispImg(w) + '" alt="' + w.name + '"></div>' +
      '<div class="body">' +
        '<div class="top-tag">' + secLabel + ' · Nº 1</div>' +
        '<div class="wname">' + w.name + '</div>' +
        '<div class="chips">' +
          '<span class="chip hot">' + w.role + '</span>' +
          '<span class="chip">Elección <b>' + w.pick_rate + '</b></span>' +
        '</div>' +
        '<div class="code-row">' +
          '<div class="code">' + w.build_code + '</div>' +
        '</div>' +
        '<div class="top-actions">' +
          '<button class="btn-copy" data-copy="' + w.build_code + '">Copiar</button>' +
          '<button class="btn-class top-open" data-open="' + w.id + '">Ver ficha</button>' +
        '</div>' +
      '</div></article>';
  }

  function render() {
    cmpFilled = false; // los selectores del comparador se rellenan con los datos vigentes
    $('sourceLine').innerHTML =
      'Fuente: <b style="color:var(--txt)">CODMunity</b> · Datos del meta: ' +
      (data.updated_at || '—') + '<br>Las clases de abajo son las de Warzone.';
    var html = '';
    // «Meta actual»: la pareja Nº 1 (AR + SMG) arriba de todo,
    // lado a lado, sin tener que bajar a buscarla en las secciones.
    var topPair = [];
    SECTIONS.forEach(function (sec) {
      var tw = topMeta(sec.key);
      if (tw) topPair.push({ key: sec.key, w: tw });
    });
    if (topPair.length) {
      html += '<div class="section-head"><div class="bar"></div><h2>Meta actual</h2>' +
              '<div class="count">Nº 1 de cada clase</div></div>';
      html += '<div class="top-duo' + (topPair.length === 1 ? ' single' : '') + '">';
      topPair.forEach(function (p) { html += topCard(p.w, p.key); });
      html += '</div>';
    }
    SECTIONS.forEach(function (sec) {
      var ws = data.weapons.filter(function (w) { return w.section === sec.key && isMeta(w); });
      if (!ws.length) return;
      html += '<div class="section-head"><div class="bar"></div><h2>' + sec.title +
              '</h2><div class="count">' + ws.length + ' ARMAS</div></div>';
      ws.forEach(function (w) {
        html += '<article class="card">' +
          '<div class="hero"><img src="' + dispImg(w) + '" alt="' + w.name + '"></div>' +
          '<div class="body">' +
            '<div class="wname">' + w.name + '</div>' +
            '<div class="chips">' +
              '<span class="chip hot">' + w.role + '</span>' +
              '<span class="chip">Elección <b>' + w.pick_rate + '</b></span>' +
              '<span class="chip">' + w.attachments.length + ' accesorios</span>' +
            '</div>' +
            '<div class="mini-atts">' +
              w.attachments.map(function (a) {
                return '<button class="mini-att" data-open="' + w.id + '" data-scroll="atts" title="' + a.name + '">' +
                  '<span class="mini-img"><img src="' + a.icon + '" alt="' + a.name + '" ' +
                    'onerror="this.style.visibility=\'hidden\'"></span>' +
                  '<span class="mini-type">' + a.type_es + '</span>' +
                  '<span class="mini-name">' + a.name + '</span>' +
                '</button>';
              }).join('') +
            '</div>' +
            '<div class="code-row">' +
              '<div class="code"><small>CÓDIGO</small>' + w.build_code + '</div>' +
              '<button class="btn-copy" data-copy="' + w.build_code + '">Copiar</button>' +
            '</div>' +
            '<div class="actions">' +
              '<button class="btn-3d" data-open="' + w.id + '">' + (GIRO[w.id] ? 'Mesa giratoria' : 'Ver en 3D') + '</button>' +
              '<button class="btn-class" data-open="' + w.id + '" data-scroll="atts">La clase</button>' +
            '</div>' +
          '</div></article>';
      });
    });
    // Biblioteca interna completa: las armas que hoy no están en la
    // selección meta siguen dentro de la app, con su ficha completa.
    var lib = data.weapons.filter(function (w) { return !isMeta(w); });
    if (lib.length) {
      html += '<div class="section-head"><div class="bar"></div><h2>Biblioteca — fuera del meta</h2>' +
              '<div class="count">' + lib.length + ' ARMAS</div></div>';
      lib.forEach(function (w) {
        html += '<article class="card lib-card">' +
          '<div class="hero"><img src="' + dispImg(w) + '" alt="' + w.name + '"></div>' +
          '<div class="body">' +
            '<div class="wname">' + w.name + '</div>' +
            '<div class="chips">' +
              '<span class="chip">' + (w.section === 'ar' ? 'Fusil de asalto' : 'Subfusil') + '</span>' +
              '<span class="chip">Elección <b>' + w.pick_rate + '</b></span>' +
              '<span class="chip">En la biblioteca</span>' +
            '</div>' +
            '<div class="actions">' +
              '<button class="btn-3d" data-open="' + w.id + '">' + (GIRO[w.id] ? 'Ver ficha y giro' : 'Ver ficha y 3D') + '</button>' +
              '<button class="btn-class" data-open="' + w.id + '" data-scroll="atts">Su clase</button>' +
            '</div>' +
          '</div></article>';
      });
    }
    $('sections').innerHTML = html;
    hydrateCardCamo();
    $('credits').innerHTML =
      'Datos del meta: CODMunity (codmunity.gg), contrastados con las notas oficiales ' +
      'de parche de callofduty.com. Activision no publica un meta oficial.<br>' +
      'Mesa giratoria: vistas fotográficas generadas desde la foto real de cada arma ' +
      'con su clase meta montada; el lado que la foto no mostraba es recreación ' +
      'revisada contra la foto original.<br>Uso doméstico, sin fines comerciales.';
    Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (b) {
      b.addEventListener('click', function () { copyCode(b.getAttribute('data-copy')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-open]'), function (b) {
      b.addEventListener('click', function () {
        openDetail(b.getAttribute('data-open'), b.getAttribute('data-scroll'));
      });
    });
  }

  /* ---------------- estadísticas reales + comparador (v1.2) ----------------
     Las cifras vienen de los datos (campo stats de cada arma, tomado
     de la página viva de CODMunity y refrescado por el robot). Lo que
     la fuente no da, la fila no existe: nunca se inventa un número. */
  function statNum(v) {
    if (v == null) return null;
    var n = parseFloat(String(v).replace(',', ''));
    return isNaN(n) ? null : n;
  }
  function loadoutTtk(w, range) {
    var lt = (w.stats || {}).loadout_ttk || {};
    return lt['ttk_' + range + ' m'] || null;
  }
  var STAT_GROUPS = [
    { title: 'TTK con su clase n.º 1 (Warzone)', rows: [
      { label: 'TTK · 0–10 m', better: 'low', get: function (w) { return loadoutTtk(w, '0_10'); } },
      { label: 'TTK · 10–40 m', better: 'low', get: function (w) { return loadoutTtk(w, '10_40'); } },
      { label: 'TTK · 40–80 m', better: 'low', get: function (w) { return loadoutTtk(w, '40_80'); } },
      { label: 'TTK · 80–120 m', better: 'low', get: function (w) { return loadoutTtk(w, '80_120'); } },
      { label: 'EaseScore de la clase', better: 'high', get: function (w) { return (w.stats || {}).loadout_ease_score || null; } },
    ] },
    { title: 'Arma base', rows: [
      { label: 'TTK · 0–10 m', better: 'low', get: function (w) { return (w.stats || {}).ttk_0_10 || null; } },
      { label: 'TTK · 10–40 m', better: 'low', get: function (w) { return (w.stats || {}).ttk_10_40 || null; } },
      { label: 'TTK · 40–80 m', better: 'low', get: function (w) { return (w.stats || {}).ttk_40_80 || null; } },
      { label: 'TTK · 80–120 m', better: 'low', get: function (w) { return (w.stats || {}).ttk_80_120 || null; } },
      { label: 'Cadencia', better: 'high', get: function (w) { return (w.stats || {}).fire_rate || null; } },
      { label: 'Velocidad de bala', better: 'high', get: function (w) { return (w.stats || {}).bullet_velocity || null; } },
      { label: 'Alcance hitscan', better: 'high', get: function (w) { return (w.stats || {}).hitscan_range || null; } },
      { label: 'Cargador (base)', better: 'high', get: function (w) { return (w.stats || {}).mag_size || null; } },
      { label: 'Velocidad ADS', better: 'low', get: function (w) { return (w.stats || {}).ads_speed || null; } },
      { label: 'Recarga', better: 'low', get: function (w) { return (w.stats || {}).reload_speed || null; } },
      { label: 'EaseScore (base)', better: 'high', get: function (w) { return (w.stats || {}).ease_score || null; } },
    ] },
  ];

  function renderStats(w) {
    var box = $('dStats'), note = $('dStatsNote');
    if (!w.stats) { box.innerHTML = ''; note.textContent = ''; return; }
    var html = '';
    STAT_GROUPS.forEach(function (g) {
      var cells = '';
      g.rows.forEach(function (r) {
        var v = r.get(w);
        if (v == null) return;
        cells += '<div class="stat-cell' + (r.label.indexOf('TTK · 0') === 0 ? ' hero' : '') + '">' +
          '<span class="sl">' + r.label + '</span><span class="sv">' + v + '</span></div>';
      });
      if (cells) html += '<div class="d-sec" style="margin-top:16px">' + g.title + '</div>' +
        '<div class="stats-grid">' + cells + '</div>';
    });
    box.innerHTML = html;
    note.textContent = w.stats_source || '';
  }

  var cmpFilled = false;
  function fillCompareSelects() {
    var opts = data.weapons.map(function (w) {
      return '<option value="' + w.id + '">' + w.name +
        (w.section === 'ar' ? ' · Fusil' : ' · Subfusil') + '</option>';
    }).join('');
    $('cmpA').innerHTML = opts;
    $('cmpB').innerHTML = opts;
    cmpFilled = true;
  }
  function weaponById(id) {
    return data.weapons.filter(function (x) { return x.id === id; })[0];
  }
  // Especificaciones completas de un arma, para su columna del
  // comparador (v1.3: van debajo de su foto, no solo en la tabla).
  function specsHtml(w) {
    var html = '';
    STAT_GROUPS.forEach(function (g) {
      var rows = '';
      g.rows.forEach(function (r) {
        var v = r.get(w);
        if (v == null) return;
        rows += '<div class="sr"><span class="sl">' + r.label + '</span>' +
          '<span class="sv">' + v + '</span></div>';
      });
      if (rows) html += '<div class="sg">' + g.title + '</div>' + rows;
    });
    return html;
  }
  function renderCompare() {
    var a = weaponById($('cmpA').value), b = weaponById($('cmpB').value);
    if (!a || !b) return;
    $('cmpHeads').innerHTML = [a, b].map(function (w) {
      return '<div class="cmp-head"><img src="' + dispImg(w) + '" alt="' + w.name + '">' +
        '<div class="cn">' + w.name + '</div>' +
        '<div class="cmp-specs">' + specsHtml(w) + '</div></div>';
    }).join('');
    var html = '<table class="cmp">';
    STAT_GROUPS.forEach(function (g) {
      html += '<tr class="cmp-group"><td colspan="3">' + g.title + '</td></tr>';
      g.rows.forEach(function (r) {
        var va = r.get(a), vb = r.get(b);
        if (va == null && vb == null) return;
        var na = statNum(va), nb = statNum(vb), winA = '', winB = '';
        if (na != null && nb != null && na !== nb) {
          if (r.better === 'low') { if (na < nb) winA = ' win'; else winB = ' win'; }
          else { if (na > nb) winA = ' win'; else winB = ' win'; }
        }
        html += '<tr><td class="' + (va == null ? 'na' : '') + winA + '">' + (va == null ? '—' : va) + '</td>' +
          '<td class="lab">' + r.label + '</td>' +
          '<td class="' + (vb == null ? 'na' : '') + winB + '">' + (vb == null ? '—' : vb) + '</td></tr>';
      });
    });
    html += '</table>';
    $('cmpTable').innerHTML = html;
  }
  function openCompare(preselectId) {
    if (!cmpFilled) fillCompareSelects();
    if (preselectId) $('cmpA').value = preselectId;
    if ($('cmpA').value === $('cmpB').value) {
      var other = data.weapons.filter(function (w) { return w.id !== $('cmpA').value; })[0];
      if (other) $('cmpB').value = other.id;
    }
    renderCompare();
    $('compare').classList.add('open');
    $('compare').scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }
  function closeCompare() {
    $('compare').classList.remove('open');
    if (!$('detail').classList.contains('open')) document.body.style.overflow = '';
  }

  /* ---------------- camo cósmico animado ----------------
     La nebulosa vive DENTRO de la superficie del modelo: es la
     textura (map + emissiveMap) de sus propios materiales, con el
     offset animado. Nada sale de la silueta: sin humo ni partículas.
     Cada arma trae su paleta en los datos (distinta por arma). */
  var REDUCED_MOTION = false;
  try { REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var camoEnabled = true;

  function seededRng(seedStr) {
    var h = 2166136261;
    for (var i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }

  function nebulaTexture(w) {
    var pal = w.camo || { base: '#160a2e', nebula: '#7b2ff7', accent: '#f72fd7', stars: '#eaf6ff' };
    var S = 512, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    var ctx = cv.getContext('2d');
    var rnd = seededRng(w.id + ':' + pal.nebula);
    ctx.fillStyle = pal.base; ctx.fillRect(0, 0, S, S);
    // nubes de la nebulosa: manchas suaves que se repiten al fluir
    for (var i = 0; i < 110; i++) {
      var x = rnd() * S, y = rnd() * S, r = 26 + rnd() * 130;
      var col = rnd() < 0.62 ? pal.nebula : pal.accent;
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.05 + rnd() * 0.13;
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      // réplica envuelta para que el desplazamiento no deje costura
      ctx.fillRect(x - r - S, y - r, r * 2, r * 2);
      ctx.fillRect(x - r + S, y - r, r * 2, r * 2);
      ctx.fillRect(x - r, y - r - S, r * 2, r * 2);
      ctx.fillRect(x - r, y - r + S, r * 2, r * 2);
    }
    // vetas oscuras (profundidad, como la muestra aprobada)
    ctx.globalAlpha = 1;
    for (var j = 0; j < 26; j++) {
      var x2 = rnd() * S, y2 = rnd() * S, r2 = 30 + rnd() * 90;
      var g2 = ctx.createRadialGradient(x2, y2, 0, x2, y2, r2);
      g2.addColorStop(0, 'rgba(0,0,0,0.5)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2; ctx.fillRect(x2 - r2, y2 - r2, r2 * 2, r2 * 2);
    }
    // estrellas dentro de la superficie
    for (var k = 0; k < 420; k++) {
      ctx.globalAlpha = 0.25 + rnd() * 0.75;
      ctx.fillStyle = pal.stars;
      var sr = rnd() < 0.92 ? 1 : 2;
      ctx.fillRect(rnd() * S, rnd() * S, sr, sr);
    }
    ctx.globalAlpha = 1;
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1.7, 1.7);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function applyCamo(viewerObj, w, on) {
    if (!viewerObj || !viewerObj.model) return;
    if (!viewerObj.camoTex) {
      viewerObj.camoTex = nebulaTexture(w);
      viewerObj.camoSaved = [];
      viewerObj.model.traverse(function (n) {
        if (n.isMesh && n.material && n.material.isMeshStandardMaterial) {
          viewerObj.camoSaved.push({
            m: n.material,
            map: n.material.map, emissiveMap: n.material.emissiveMap,
            emissive: n.material.emissive ? n.material.emissive.getHex() : 0,
            emissiveIntensity: n.material.emissiveIntensity,
            color: n.material.color ? n.material.color.getHex() : 0xffffff,
          });
        }
      });
    }
    viewerObj.camoSaved.forEach(function (s) {
      if (on) {
        s.m.map = viewerObj.camoTex;
        s.m.emissiveMap = viewerObj.camoTex;
        s.m.emissive = new THREE.Color((w.camo || {}).nebula || '#7b2ff7');
        s.m.emissiveIntensity = 0.5;
        s.m.color = new THREE.Color(0xffffff);
      } else {
        s.m.map = s.map; s.m.emissiveMap = s.emissiveMap;
        s.m.emissive = new THREE.Color(s.emissive);
        s.m.emissiveIntensity = s.emissiveIntensity;
        s.m.color = new THREE.Color(s.color);
      }
      s.m.needsUpdate = true;
    });
    viewerObj.camoOn = on;
  }

  /* ---------------- camo galáctico ANIMADO sobre foto (v1.4) ----------------
     La nebulosa FLUYE de verdad sobre el arma en tarjetas y en cada
     vista de la mesa: dos capas de nubes en contracorriente a distinta
     escala y velocidad, más estrellas que titilan, todo recortado por
     la máscara de la silueta (generada desde la propia foto) — nada
     sale del arma. El sombreado de la foto se recompone encima
     (overlay + multiply) para que el camo se lea como piel del arma
     y no como una proyección plana. Animación completa salvo con
     «Reducir movimiento» activo: ahí se dibuja un solo fotograma
     estático. El botón «Camo cósmico» de la ficha apaga y enciende
     el efecto en toda la app. Si la tarjeta muestra una foto remota
     del canal (clase cambiada), esa tarjeta no lleva camo: su
     máscara es la de la foto del paquete y podría no coincidir. */
  var camoTiles = {};
  function camoTileFor(w) {
    if (camoTiles[w.id]) return camoTiles[w.id];
    var pal = w.camo || { base: '#160a2e', nebula: '#7b2ff7', accent: '#f72fd7', stars: '#eaf6ff' };
    var S = 512;
    var tile = document.createElement('canvas'); tile.width = tile.height = S;
    var ctx = tile.getContext('2d');
    var rnd = seededRng(w.id + ':camo:' + pal.nebula);
    ctx.fillStyle = pal.base; ctx.fillRect(0, 0, S, S);
    function blob(x, y, r, col, a) {
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = a; ctx.fillStyle = g;
      var offs = [[0, 0], [-S, 0], [S, 0], [0, -S], [0, S]];
      for (var oi = 0; oi < offs.length; oi++) {
        ctx.fillRect(x - r + offs[oi][0], y - r + offs[oi][1], r * 2, r * 2);
      }
    }
    for (var i = 0; i < 120; i++) {
      blob(rnd() * S, rnd() * S, 24 + rnd() * 130, rnd() < 0.62 ? pal.nebula : pal.accent, 0.09 + rnd() * 0.2);
    }
    // núcleos brillantes: puntos calientes de la nebulosa
    for (var c = 0; c < 30; c++) {
      blob(rnd() * S, rnd() * S, 6 + rnd() * 18, rnd() < 0.5 ? pal.accent : pal.stars, 0.16 + rnd() * 0.2);
    }
    ctx.globalAlpha = 1;
    for (var j = 0; j < 26; j++) {
      var x2 = rnd() * S, y2 = rnd() * S, r2 = 30 + rnd() * 90;
      var g2 = ctx.createRadialGradient(x2, y2, 0, x2, y2, r2);
      g2.addColorStop(0, 'rgba(0,0,0,0.62)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2; ctx.fillRect(x2 - r2, y2 - r2, r2 * 2, r2 * 2);
    }
    function starTile(n) {
      var c = document.createElement('canvas'); c.width = c.height = S;
      var sc = c.getContext('2d');
      sc.fillStyle = pal.stars;
      for (var k = 0; k < n; k++) {
        sc.globalAlpha = 0.45 + rnd() * 0.55;
        var sr = rnd() < 0.92 ? 1.8 : 3.1;
        sc.beginPath(); sc.arc(rnd() * S, rnd() * S, sr, 0, 6.29); sc.fill();
      }
      sc.globalAlpha = 1;
      return c;
    }
    var entry = { tile: tile, starA: starTile(210), starB: starTile(210), S: S };
    camoTiles[w.id] = entry;
    return entry;
  }

  var camoLayers = [];
  var camoTickerOn = false;
  function pruneCamo() {
    camoLayers = camoLayers.filter(function (L) {
      var alive = document.contains(L.cv);
      if (!alive) { L.dead = true; if (L.io) L.io.disconnect(); }
      return alive;
    });
  }
  function fitRect(img) {
    var ew = img.clientWidth, eh = img.clientHeight;
    if (!ew || !eh || !img.naturalWidth) return null;
    var s = Math.min(ew / img.naturalWidth, eh / img.naturalHeight);
    var w = img.naturalWidth * s, h = img.naturalHeight * s;
    return { x: (ew - w) / 2, y: (eh - h) / 2, w: w, h: h };
  }
  function drawTiled(ctx, tile, ox, oy, W, H, S) {
    ox = ((ox % S) + S) % S; oy = ((oy % S) + S) % S;
    for (var x = -ox; x < W; x += S) {
      for (var y = -oy; y < H; y += S) ctx.drawImage(tile, x, y, S, S);
    }
  }
  function drawCamo(L, t) {
    if (L.dead) return;
    var r = fitRect(L.img);
    if (!r) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.max(2, Math.round(r.w * dpr)), H = Math.max(2, Math.round(r.h * dpr));
    if (W > 1100) { var k = 1100 / W; W = 1100; H = Math.max(2, Math.round(H * k)); }
    if (L.cv.width !== W || L.cv.height !== H) { L.cv.width = W; L.cv.height = H; }
    L.cv.style.left = r.x + 'px'; L.cv.style.top = r.y + 'px';
    L.cv.style.width = r.w + 'px'; L.cv.style.height = r.h + 'px';
    if (!camoEnabled) {
      if (!L.base) return;
      // mesa con el camo apagado: el canvas pinta solo la foto
      var pctx = L.ctx;
      pctx.clearRect(0, 0, W, H);
      pctx.globalCompositeOperation = 'source-over'; pctx.globalAlpha = 1;
      pctx.drawImage(L.img, 0, 0, W, H);
      return;
    }
    if (!L.mask) return;
    if (L.base) {
      // Mesa giratoria: la foto y el camo viven en UN solo canvas (la
      // foto se dibuja dentro y el camo se compone encima en el mismo
      // contexto 2D). Sin capas hermanas img+canvas que el compositor
      // pueda mezclar mal durante el giro.
      if (!L.tmp) { L.tmp = document.createElement('canvas'); L.tctx = L.tmp.getContext('2d'); }
      if (L.tmp.width !== W || L.tmp.height !== H) { L.tmp.width = W; L.tmp.height = H; }
      paintCamo(L.tctx, L, t, W, H);
      var bctx = L.ctx;
      bctx.clearRect(0, 0, W, H);
      bctx.globalCompositeOperation = 'source-over'; bctx.globalAlpha = 1;
      bctx.drawImage(L.img, 0, 0, W, H);
      bctx.drawImage(L.tmp, 0, 0);
      return;
    }
    paintCamo(L.ctx, L, t, W, H);
  }
  function paintCamo(ctx, L, t, W, H) {
    var e = camoTileFor(L.w), S = e.S;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // capa 1: la nebulosa fluye (deriva continua + vaivén lento)
    drawTiled(ctx, e.tile, t * 31, t * 7 + Math.sin(t * 0.3) * 12, W, H, S);
    // capa 2: contracorriente a mayor escala — profundidad de flujo
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55;
    drawTiled(ctx, e.tile, -t * 19, -t * 11, W, H, Math.round(S * 1.7));
    // estrellas: dos capas que se cruzan titilando y derivan
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 1.7);
    drawTiled(ctx, e.starA, t * 9, t * 3, W, H, S);
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(t * 1.7 + 3.14);
    drawTiled(ctx, e.starB, -t * 6, -t * 4, W, H, S);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // recorte: solo dentro de la silueta del arma
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(L.mask, 0, 0, W, H);
    // sombreado real de la foto: el camo queda como piel, con relieve
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.5;
    ctx.drawImage(L.img, 0, 0, W, H);
    ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.22;
    ctx.drawImage(L.img, 0, 0, W, H);
    // riqueza de color final, sin perder el relieve
    ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.35;
    drawTiled(ctx, e.tile, t * 31, t * 7 + Math.sin(t * 0.3) * 12, W, H, S);
    // segundo recorte: ninguna mezcla se sale de la silueta
    ctx.globalCompositeOperation = 'destination-in'; ctx.globalAlpha = 1;
    ctx.drawImage(L.mask, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
  function makeCamo(img, w, maskUrl, base) {
    if (!img.parentNode) return null;
    var cv = document.createElement('canvas');
    cv.className = 'camo-fx';
    img.parentNode.appendChild(cv);
    var L = { img: img, w: w, cv: cv, ctx: cv.getContext('2d'), mask: null, maskUrl: '', visible: false, dead: false, io: null, base: !!base, tmp: null, tctx: null };
    if (base) img.style.visibility = 'hidden'; // la foto vive dentro del canvas
    L.setMask = function (url) {
      if (!url || url === L.maskUrl) return;
      L.maskUrl = url;
      var mi = new Image();
      mi.onload = function () { L.mask = mi; drawCamo(L, REDUCED_MOTION ? 0 : performance.now() * 0.001); };
      mi.src = url;
    };
    L.setMask(maskUrl);
    if ('IntersectionObserver' in window) {
      L.io = new IntersectionObserver(function (es) {
        es.forEach(function (en) {
          L.visible = en.isIntersecting;
          if (L.visible) drawCamo(L, REDUCED_MOTION ? 0 : performance.now() * 0.001);
        });
      }, { rootMargin: '80px' });
      L.io.observe(cv);
    } else { L.visible = true; }
    camoLayers.push(L);
    startCamoTicker();
    return L;
  }
  function startCamoTicker() {
    if (camoTickerOn || REDUCED_MOTION) return;
    camoTickerOn = true;
    (function tick() {
      requestAnimationFrame(tick);
      if (document.hidden || !camoEnabled) return;
      var t = performance.now() * 0.001;
      for (var i = 0; i < camoLayers.length; i++) {
        var L = camoLayers[i];
        if (!L.dead && L.visible) drawCamo(L, t);
      }
    })();
  }
  function hydrateCardCamo() {
    pruneCamo();
    Array.prototype.forEach.call(document.querySelectorAll('.card .hero img'), function (img) {
      var name = img.getAttribute('alt');
      var w = data.weapons.filter(function (x) { return x.name === name; })[0];
      if (!w || !w.camo) return;
      if (readImgCache(w.id)) return; // foto remota del canal: sin camo (su máscara es la del paquete)
      var attach = function () { makeCamo(img, w, 'img/' + w.id + '-mask.webp'); };
      if (img.complete && img.naturalWidth) attach();
      else img.addEventListener('load', attach);
    });
  }

  /* ---------------- mesa giratoria fotográfica ----------------
     Giro FLUIDO, nunca por saltos: la posición es un número continuo
     y cada fotograma compone la mezcla (crossfade) de las dos vistas
     vecinas, con un leve desplazamiento y escala que simulan la
     rotación real. Al soltar el dedo, la velocidad se conserva y
     decae sola (inercia). Sin arrastre, gira despacio por sí sola.
     Con «Reducir movimiento» activo: cambio directo a la vista más
     cercana, sin mezcla, sin inercia y sin giro automático — la
     regla del dueño para toda animación de la app.
     Las vistas son activos del paquete (no del canal de datos):
     el canal no puede quitarlas ni romperlas. */
  var GIRO_NOTE = 'Mesa giratoria fotográfica: cada vista sale de la foto real del arma con su clase meta montada. Arrastras y gira suave entre los ángulos; pellizca para acercar. El lado que la foto no mostraba es recreación revisada contra la foto original.';
  function giroEntry(id) {
    return {
      views: [
        'giro/' + id + '/lado.webp',
        'giro/' + id + '/tres-cuartos-frente.webp',
        'giro/' + id + '/otro-lado.webp',
        'giro/' + id + '/tres-cuartos-atras.webp'
      ],
      masks: [
        'giro/' + id + '/lado-mask.webp',
        'giro/' + id + '/tres-cuartos-frente-mask.webp',
        'giro/' + id + '/otro-lado-mask.webp',
        'giro/' + id + '/tres-cuartos-atras-mask.webp'
      ],
      top: 'giro/' + id + '/arriba.webp',
      topMask: 'giro/' + id + '/arriba-mask.webp',
      note: GIRO_NOTE
    };
  }
  var GIRO = {};
  ['osprey', 'hyeon', 'm4', 'axion', 'patriot', 'oden', 'han86', 'kastov',
   'squall', 'vel46', 'iso', 'striga', 'csg35', 'nyx', 'ppsh'].forEach(function (id) {
    GIRO[id] = giroEntry(id);
  });

  function initTurntable(w) {
    disposeViewer();
    var g = GIRO[w.id];
    var box = $('viewer');
    $('viewerLoading').style.display = 'flex';
    $('viewerLoading').textContent = 'Cargando vistas…';

    var stage = document.createElement('div');
    stage.className = 'tt-stage';
    // Cada vista va en su PROPIA capa fija (.tt-wrap): la foto + su capa
    // de camo galáctico animado con su máscara. Ninguna capa cambia de
    // src ni de máscara jamás: el giro es solo opacidad y parallax
    // entre capas ya cargadas (sin re-decodificar ni re-componer).
    function ttWrap(extra) {
      var d = document.createElement('div');
      d.className = 'tt-wrap' + (extra ? ' ' + extra : '');
      var im = document.createElement('img');
      im.className = 'tt-layer';
      im.alt = w.name;
      d.appendChild(im);
      return { wrap: d, img: im };
    }
    var layers = g.views.map(function (src, i) {
      var L = ttWrap();
      L.img.src = src;
      L.wrap.style.opacity = i === 0 ? '1' : '0';
      stage.appendChild(L.wrap);
      makeCamo(L.img, w, g.masks[i], true);
      return L;
    });
    var T = ttWrap('tt-top');
    var layerTop = T.wrap;
    T.img.src = g.top;
    stage.appendChild(T.wrap);
    box.appendChild(stage);
    makeCamo(T.img, w, g.topMask, true);

    var dots = document.createElement('div');
    dots.className = 'tt-dots';
    g.views.forEach(function () {
      var d = document.createElement('i'); dots.appendChild(d);
    });
    box.appendChild(dots);

    var topBtn = document.createElement('button');
    topBtn.className = 'tt-topbtn';
    topBtn.textContent = 'Vista superior';
    box.appendChild(topBtn);

    var N = g.views.length;
    var st = {
      pos: 0, vel: 0, scale: 1, dragging: false, top: false,
      lastX: 0, lastInteract: performance.now(),
      pointers: new Map(), pinchDist: 0, moves: []
    };
    var curDot = -1, ready = false;

    // precarga de todas las vistas: el giro nunca espera a la red
    var loaded = 0;
    g.views.concat([g.top]).forEach(function (src) {
      var im = new Image();
      im.onload = im.onerror = function () {
        loaded++;
        if (!ready && src === g.views[0]) {
          ready = true;
          $('viewerLoading').style.display = 'none';
        }
      };
      im.src = src;
    });

    var ac = ('AbortController' in window) ? new AbortController() : null;
    var opts = ac ? { signal: ac.signal } : false;

    function setTop(on) {
      st.top = on;
      topBtn.textContent = on ? 'Vista lateral' : 'Vista superior';
      layerTop.style.opacity = on ? '1' : '0';
      // Con la cenital abierta, las capas de rotación se ocultan del
      // todo: se está mirando la vista superior, no el giro, y así
      // ninguna capa semivisible se transparenta bajo la cenital.
      layers.forEach(function (L) { L.wrap.style.visibility = on ? 'hidden' : ''; });
      st.lastInteract = performance.now();
    }
    topBtn.addEventListener('click', function () { setTop(!st.top); }, opts);

    box.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('.tt-topbtn')) return;
      box.setPointerCapture && e.pointerId !== undefined && box.setPointerCapture(e.pointerId);
      st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.dragging = true; st.vel = 0; st.moves = [];
      st.lastX = e.clientX; st.lastInteract = performance.now();
      if (st.pointers.size === 2) {
        var p = Array.from(st.pointers.values());
        st.pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      }
    }, opts);
    box.addEventListener('pointermove', function (e) {
      if (!st.dragging || !st.pointers.has(e.pointerId)) return;
      st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.lastInteract = performance.now();
      if (st.pointers.size === 2) {
        var p = Array.from(st.pointers.values());
        var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        if (st.pinchDist > 0) {
          st.scale = Math.min(3, Math.max(1, st.scale * d / st.pinchDist));
        }
        st.pinchDist = d;
        return;
      }
      if (st.top) return;
      var dx = e.clientX - st.lastX;
      st.lastX = e.clientX;
      var dp = -dx / Math.max(1, box.clientWidth) * 1.7;
      st.pos += dp;
      var now = performance.now();
      st.moves.push({ dp: dp, t: now });
      while (st.moves.length && now - st.moves[0].t > 90) st.moves.shift();
    }, opts);
    function endPointer(e) {
      st.pointers.delete(e.pointerId);
      if (st.pointers.size) return;
      st.dragging = false;
      st.lastInteract = performance.now();
      if (REDUCED_MOTION) {
        st.pos = Math.round(st.pos); st.vel = 0;
        return;
      }
      // inercia: velocidad media del último tramo del arrastre
      if (st.moves.length > 1) {
        var sum = 0;
        st.moves.forEach(function (m) { sum += m.dp; });
        var span = Math.max(16, performance.now() - st.moves[0].t);
        st.vel = sum / (span / 16.7);
        var cap = 0.22;
        if (st.vel > cap) st.vel = cap;
        if (st.vel < -cap) st.vel = -cap;
      }
    }
    box.addEventListener('pointerup', endPointer, opts);
    box.addEventListener('pointercancel', endPointer, opts);
    box.addEventListener('wheel', function (e) {
      e.preventDefault();
      st.scale = Math.min(3, Math.max(1, st.scale * (e.deltaY < 0 ? 1.09 : 0.92)));
      st.lastInteract = performance.now();
    }, opts);
    box.addEventListener('dblclick', function () { st.scale = 1; }, opts);

    function render() {
      var p = ((st.pos % N) + N) % N;
      var idx, i0, f, i1;
      if (REDUCED_MOTION) {
        idx = Math.round(p) % N;
        layers.forEach(function (L, j) {
          L.wrap.style.opacity = j === idx ? '1' : '0';
          L.wrap.style.transform = '';
          L.wrap.style.zIndex = j === idx ? '1' : '0';
        });
        if (idx !== curDot) {
          curDot = idx;
          Array.prototype.forEach.call(dots.children, function (d, i) {
            d.className = i === idx ? 'on' : '';
          });
        }
      } else {
        i0 = Math.floor(p); f = p - i0;
        i1 = (i0 + 1) % N;
        layers.forEach(function (L, j) {
          if (j === i0) {
            L.wrap.style.opacity = '1';
            L.wrap.style.zIndex = '1';
            L.wrap.style.transform =
              'translateX(' + (-14 * f).toFixed(1) + 'px) scale(' + (1 + 0.02 * f).toFixed(3) + ')';
          } else if (j === i1) {
            L.wrap.style.opacity = String(f);
            L.wrap.style.zIndex = '2';
            L.wrap.style.transform =
              'translateX(' + (14 * (1 - f)).toFixed(1) + 'px) scale(' + (1.02 - 0.02 * f).toFixed(3) + ')';
          } else {
            L.wrap.style.opacity = '0';
            L.wrap.style.zIndex = '0';
            L.wrap.style.transform = '';
          }
        });
        var near = Math.round(p) % N;
        if (near !== curDot) {
          curDot = near;
          Array.prototype.forEach.call(dots.children, function (d, i) {
            d.className = i === near ? 'on' : '';
          });
        }
      }
      stage.style.transform = st.scale !== 1 ? 'scale(' + st.scale.toFixed(3) + ')' : '';
    }

    viewer = { type: 'tt', raf: 0, ac: ac, weapon: w };
    var lastT = performance.now();
    (function loop(now) {
      if (!viewer || viewer.type !== 'tt') return;
      viewer.raf = requestAnimationFrame(loop);
      var dtF = Math.min(4, (now - lastT) / 16.7); lastT = now;
      if (!st.dragging && !st.top && !REDUCED_MOTION) {
        if (st.vel !== 0) {
          st.pos += st.vel * dtF;
          st.vel *= Math.pow(0.95, dtF);
          if (Math.abs(st.vel) < 0.0035) st.vel = 0;
        } else if (now - st.lastInteract <= 3500) {
          // asentamiento suave: nunca descansa entre dos vistas
          var target = Math.round(st.pos);
          var diff = target - st.pos;
          if (Math.abs(diff) > 0.0015) st.pos += diff * Math.min(1, 0.13 * dtF);
          else st.pos = target;
        } else {
          st.pos += 0.0028 * dtF; // giro automático lento en reposo
        }
      }
      render();
    })(performance.now());

    updateCamoBtn();
  }

  /* ---------------- detalle + visor 3D ---------------- */
  var viewer = null; // {type:'tt'|'3d', ...}
  function disposeViewer() {
    if (!viewer) return;
    cancelAnimationFrame(viewer.raf);
    if (viewer.ac) { try { viewer.ac.abort(); } catch (e) {} }
    viewer.controls && viewer.controls.dispose();
    viewer.renderer && viewer.renderer.dispose();
    var c = $('viewer');
    Array.prototype.slice.call(c.querySelectorAll('canvas,.tt-stage,.tt-dots,.tt-topbtn')).forEach(function (el) { el.remove(); });
    viewer = null;
    pruneCamo();
  }

  var currentDetailId = null;
  function openDetail(id, scrollTo) {
    var w = data.weapons.filter(function (x) { return x.id === id; })[0];
    if (!w) return;
    currentDetailId = id;
    $('dName').textContent = w.name;
    $('dChips').innerHTML =
      '<span class="chip hot">' + w.role + '</span>' +
      '<span class="chip">Elección <b>' + w.pick_rate + '</b></span>' +
      '<span class="chip">' + (w.section === 'ar' ? 'Fusil de asalto' : 'Subfusil') + '</span>';
    $('dCode').textContent = w.build_code;
    $('btnCopyDetail').onclick = function () { copyCode(w.build_code); };
    $('dModelNote').textContent = GIRO[w.id] ? GIRO[w.id].note : (w.model_note || '');
    $('btnCamo').style.display = '';
    $('dAtts').innerHTML = w.attachments.map(function (a) {
      return '<div class="att">' +
        '<div class="imgbox"><img src="' + a.icon + '" alt="' + a.name + '" ' +
          'onerror="this.outerHTML=\'<div class=&quot;noimg&quot;>' +
          a.type_es.charAt(0) + '</div>\'"></div>' +
        '<div class="type">' + a.type_es + '</div>' +
        '<div class="aname">' + a.name + '</div>' +
        '<div class="fit">' + fitLabel(a.fit) + '</div></div>';
    }).join('');
    renderStats(w);
    $('detail').classList.add('open');
    $('detail').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    if (GIRO[w.id]) initTurntable(w); else initViewer(w);
    if (scrollTo === 'atts') {
      setTimeout(function () {
        var el = $('dAtts');
        if (el) $('detail').scrollTop = el.offsetTop - 320;
      }, 350);
    }
  }

  function initViewer(w) {
    disposeViewer();
    var box = $('viewer');
    $('viewerLoading').style.display = 'flex';
    $('viewerLoading').textContent = 'Cargando modelo 3D…';
    var width = box.clientWidth, height = box.clientHeight;
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    box.appendChild(renderer.domElement);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 200);

    // Entorno de estudio procedural (softboxes): los materiales del
    // modelo son PBR metálicos — sin mapa de entorno se ven casi
    // negros aunque el modelo cargue. Con el entorno, el metal y el
    // polímero se leen como en las fotos de la lista.
    try {
      var envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x000000);
      var panel = function (color, k, w, h, x, y, z) {
        var m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        m.material.color = new THREE.Color(color).multiplyScalar(k);
        m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m);
      };
      panel(0xffffff, 7.0, 10, 3.2, -2, 7.5, 1.5);
      panel(0xdfeaff, 4.5, 9, 2.4, 7.5, 2.5, 3.5);
      panel(0xffe2c4, 2.6, 8, 2.0, -7.5, 1.0, 2.5);
      panel(0xbfd9ff, 5.0, 12, 1.6, 0, 1.5, -8);
      panel(0xffffff, 1.1, 12, 3.0, 0, -6, 2);
      var pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(envScene, 0.05).texture;
      pmrem.dispose();
    } catch (e) {}

    scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x201409, 0.35));
    var key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(6, 9, 7); scene.add(key);
    var rim = new THREE.DirectionalLight(0x57d9ff, 1.4);
    rim.position.set(-8, 4, -6); scene.add(rim);
    var warm = new THREE.PointLight(0xff8c1a, 0.28, 60);
    warm.position.set(-5, -3, 5); scene.add(warm);

    var controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 4; controls.maxDistance = 30;
    controls.autoRotate = true; controls.autoRotateSpeed = 1.1;
    renderer.domElement.addEventListener('pointerdown', function () {
      controls.autoRotate = false;
    }, { once: true });

    viewer = { renderer: renderer, scene: scene, camera: camera, controls: controls, raf: 0 };

    new THREE.GLTFLoader().load(w.model, function (gltf) {
      var model = gltf.scene;
      var bbox = new THREE.Box3().setFromObject(model);
      var center = bbox.getCenter(new THREE.Vector3());
      var size = bbox.getSize(new THREE.Vector3());
      model.position.sub(center);
      var wrap = new THREE.Group();
      wrap.add(model);
      // el modelo viene con la longitud sobre el eje Z del mundo glTF: presentarlo de perfil
      scene.add(wrap);
      var maxDim = Math.max(size.x, size.y, size.z);
      var dist = maxDim * 1.45;
      camera.position.set(dist * 0.55, maxDim * 0.28, dist * 0.9);
      camera.lookAt(0, 0, 0);
      controls.target.set(0, 0, 0);
      controls.update();
      $('viewerLoading').style.display = 'none';
      if (viewer) {
        viewer.model = wrap;
        viewer.weapon = w;
        applyCamo(viewer, w, camoEnabled);
        updateCamoBtn();
      }
    }, undefined, function () {
      $('viewerLoading').textContent = 'No se pudo cargar el modelo 3D';
    });

    (function animate() {
      if (!viewer) return;
      viewer.raf = requestAnimationFrame(animate);
      // la nebulosa fluye dentro de la superficie (offset de textura)
      if (viewer.camoOn && viewer.camoTex && !REDUCED_MOTION) {
        var t = performance.now() * 0.001;
        viewer.camoTex.offset.x = (t * 0.011) % 1;
        viewer.camoTex.offset.y = Math.sin(t * 0.07) * 0.03;
      }
      viewer.controls.update();
      viewer.renderer.render(viewer.scene, viewer.camera);
    })();

    viewer.onResize = function () {
      if (!viewer) return;
      var w2 = box.clientWidth, h2 = box.clientHeight;
      viewer.camera.aspect = w2 / h2;
      viewer.camera.updateProjectionMatrix();
      viewer.renderer.setSize(w2, h2);
    };
    window.addEventListener('resize', viewer.onResize);
  }

  function updateCamoBtn() {
    var b = $('btnCamo');
    if (!b) return;
    var w = viewer && viewer.weapon;
    b.textContent = 'Camo cósmico' + (w && w.camo ? ' · ' + w.camo.name : '') + ': ' + (camoEnabled ? 'SÍ' : 'NO');
    b.classList.toggle('off', !camoEnabled);
  }
  $('btnCamo').addEventListener('click', function () {
    camoEnabled = !camoEnabled;
    document.body.classList.toggle('camo-off', !camoEnabled);
    if (viewer && viewer.weapon && viewer.type === '3d') applyCamo(viewer, viewer.weapon, camoEnabled);
    // capas base (mesa): sin camo, el canvas pinta solo la foto
    camoLayers.forEach(function (L) { if (!L.dead && L.base) { L.img.style.visibility = camoEnabled ? 'hidden' : ''; if (!camoEnabled) drawCamo(L, 0); } });
    if (camoEnabled) {
      var t = performance.now() * 0.001;
      camoLayers.forEach(function (L) { if (!L.dead) drawCamo(L, REDUCED_MOTION ? 0 : t); });
    }
    updateCamoBtn();
  });

  $('btnBack').addEventListener('click', function () {
    $('detail').classList.remove('open');
    document.body.style.overflow = '';
    disposeViewer();
  });

  $('btnCompare').addEventListener('click', function () { openCompare(null); });
  $('btnCmpThis').addEventListener('click', function () { openCompare(currentDetailId); });
  $('btnCmpBack').addEventListener('click', closeCompare);
  $('cmpA').addEventListener('change', renderCompare);
  $('cmpB').addEventListener('change', renderCompare);

  /* ---------------- actualizaciones ---------------- */
  function checkUpdates(manual) {
    var btn = $('btnUpdate');
    if (manual) { btn.disabled = true; btn.textContent = 'Buscando…'; }
    var url = CHANNEL_URL + '?t=' + Date.now();
    fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (fresh) {
      try { localStorage.setItem(LS_CHECK, String(Date.now())); } catch (e) {}
      showLastCheck();
      if (fresh && typeof fresh.version === 'number' && fresh.version > data.version) {
        data = fresh;
        try {
          localStorage.setItem(LS_DATA, JSON.stringify(fresh));
          localStorage.setItem(LS_VER, String(fresh.version));
        } catch (e) {}
        render();
        toast('¡Metas actualizadas! Hay armas o clases nuevas.');
      } else if (manual) {
        toast('No se encontraron nuevas metas');
      }
      // Fotos remotas: se sincronizan con cualquier respuesta válida
      // del canal, suba o no la versión de los datos.
      syncRemoteImages(fresh);
    }).catch(function () {
      if (manual) toast('Sin conexión. No se pudo revisar el canal de metas.');
    }).then(function () {
      if (manual) { btn.disabled = false; btn.textContent = 'Buscar actualizaciones de armas meta'; }
    });
  }

  $('btnUpdate').addEventListener('click', function () { checkUpdates(true); });

  render();
  showLastCheck();
  checkUpdates(false); // revisión silenciosa al abrir
})();
