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
    if (fit === 'exacto') return 'Pieza 3D: exacta';
    if (fit === 'interno') return 'Interno · sin pieza visible';
    return 'Pieza 3D: aproximada';
  }

  function isMeta(w) {
    // La selección meta vive en el canal (meta_ids), no en el código:
    // la app la compone desde su biblioteca interna sin reinstalar.
    if (data.meta_ids && data.meta_ids.length) return data.meta_ids.indexOf(w.id) >= 0;
    return true;
  }

  function render() {
    cmpFilled = false; // los selectores del comparador se rellenan con los datos vigentes
    $('sourceLine').innerHTML =
      'Fuente: <b style="color:var(--txt)">CODMunity</b> · Datos del meta: ' +
      (data.updated_at || '—') + '<br>Las clases de abajo son las de Warzone.';
    var html = '';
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
              '<button class="btn-3d" data-open="' + w.id + '">Ver en 3D</button>' +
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
              '<button class="btn-3d" data-open="' + w.id + '">Ver ficha y 3D</button>' +
              '<button class="btn-class" data-open="' + w.id + '" data-scroll="atts">Su clase</button>' +
            '</div>' +
          '</div></article>';
      });
    }
    $('sections').innerHTML = html;
    $('credits').innerHTML =
      'Datos del meta: CODMunity (codmunity.gg), contrastados con las notas oficiales ' +
      'de parche de callofduty.com. Activision no publica un meta oficial.<br>' +
      'Modelos 3D: recreaciones de las contrapartes reales de cada arma (licencias ' +
      'CC0 / CC-BY), no modelos extraídos del juego.<br>' +
      'M4A1 © CC0 (OpenGameArt) · MPX © austincford · MP7 © Dark · SCAR-L © AdamKokrito · ' +
      'AUG © Vindrue (CC-BY, vía Poly Pizza).<br>Uso doméstico, sin fines comerciales.';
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

  /* ---------------- detalle + visor 3D ---------------- */
  var viewer = null; // {renderer, scene, camera, controls, raf, model}
  function disposeViewer() {
    if (!viewer) return;
    cancelAnimationFrame(viewer.raf);
    viewer.controls && viewer.controls.dispose();
    viewer.renderer && viewer.renderer.dispose();
    var c = $('viewer');
    Array.prototype.slice.call(c.querySelectorAll('canvas')).forEach(function (cv) { cv.remove(); });
    viewer = null;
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
    $('dModelNote').textContent = w.model_note || '';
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
    initViewer(w);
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
    if (viewer && viewer.weapon) applyCamo(viewer, viewer.weapon, camoEnabled);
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
