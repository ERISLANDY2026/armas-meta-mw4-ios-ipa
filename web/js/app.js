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

  function render() {
    $('sourceLine').innerHTML =
      'Fuente: <b style="color:var(--txt)">CODMunity</b> · Datos del meta: ' +
      (data.updated_at || '—') + '<br>Las clases de abajo son las de Warzone.';
    var html = '';
    SECTIONS.forEach(function (sec) {
      var ws = data.weapons.filter(function (w) { return w.section === sec.key; });
      if (!ws.length) return;
      html += '<div class="section-head"><div class="bar"></div><h2>' + sec.title +
              '</h2><div class="count">' + ws.length + ' ARMAS</div></div>';
      ws.forEach(function (w) {
        html += '<article class="card">' +
          '<div class="hero"><img src="' + w.image + '" alt="' + w.name + '"></div>' +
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

  function openDetail(id, scrollTo) {
    var w = data.weapons.filter(function (x) { return x.id === id; })[0];
    if (!w) return;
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
      if (viewer) viewer.model = wrap;
    }, undefined, function () {
      $('viewerLoading').textContent = 'No se pudo cargar el modelo 3D';
    });

    (function animate() {
      if (!viewer) return;
      viewer.raf = requestAnimationFrame(animate);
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

  $('btnBack').addEventListener('click', function () {
    $('detail').classList.remove('open');
    document.body.style.overflow = '';
    disposeViewer();
  });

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
