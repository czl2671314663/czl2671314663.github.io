/* ============================================================
   医疗经营驾驶舱 · three.js 场景层
   - 科室环形柱阵（自定义 shader 流光 + 边缘辉光）
   - 时间河流（365 根实例化细柱，心电图式）
   - 医保类型粒子星云
   - 星空 / 雷达扫描地面 / Bloom 后处理
   ============================================================ */
window.Scene3D = (function () {
  'use strict';

  var CFG = {
    ringRadius: 12.7,
    barW: 1.36,
    barMinH: 1.0,
    barMaxH: 15.6,
    riverZ: 17.6,
    riverSpan: 64,
    riverBarW: 0.084,
    riverMaxH: 4.4,
    nebulaCount: 9000,
    nebulaR0: 30,
    nebulaR1: 52,
    starCount: 6500
  };

  var renderer, scene, camera, controls, composer, bloom;

  var barGroup = null;
  var bars = [];              // 每根柱子的运行时状态
  var barMeshes = [];
  var deptData = [];          // [{name, income, visits, ...}]
  var series = [];            // [deptIdx][dayIdx]
  var dailyIncome = [];
  var dailyMax = [];
  var dayCount = 0;
  var cumulativeRef = 1;
  var dayRef = 1;

  var dayIndex = null;        // null = 累计视角
  var hovered = -1;

  var riverMesh = null;
  var riverCursor = null;
  var riverCursorGlow = null;
  var riverX = [];
  var riverH = [];

  var nebulaGeo = null, nebulaMat = null;
  var nebulaPoints = null;
  var stars = null;
  var scanRings = [];
  var radar = null;
  var centerCore = null;
  var coreRing = null;
  var groundGroup = null;

  var clock = null;
  var t = 0;
  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var tmpM = new THREE.Matrix4();
  var tmpV = new THREE.Vector3();
  var tmpC = new THREE.Color();

  var cbHover = null, cbClick = null;
  var autoRotate = true;
  var idleTimer = 0;
  var started = false;
  var FAST = /[?&]shot/.test(location.search);   // 截图/自动化模式：跳过入场动画

  // ---------------- 工具 ----------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }

  function makeGlowTexture(inner, mid, outer) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0.0, inner);
    grd.addColorStop(0.35, mid);
    grd.addColorStop(0.72, outer);
    grd.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  function makeLabelTexture(text) {
    var c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    var g = c.getContext('2d');
    g.clearRect(0, 0, 1024, 256);
    g.font = '600 88px "Microsoft YaHei","PingFang SC","Source Han Sans SC",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 11;
    g.strokeStyle = 'rgba(2, 10, 20, 0.82)';
    g.strokeText(text, 512, 132);
    g.shadowColor = 'rgba(120,230,255,0.95)';
    g.shadowBlur = 26;
    g.fillStyle = '#eafcff';
    g.fillText(text, 512, 132);
    var tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    return tex;
  }

  function glowTex() {
    if (!glowTex._t) {
      glowTex._t = makeGlowTexture(
        'rgba(255,255,255,1)',
        'rgba(150,240,255,0.75)',
        'rgba(30,180,230,0.20)'
      );
    }
    return glowTex._t;
  }

  // ---------------- 场景搭建 ----------------
  function init(canvas, opts) {
    opts = opts || {};
    deptData = opts.depts || [];
    series = opts.series || [];
    dailyIncome = opts.daily || [];
    cbHover = opts.onHover || null;
    cbClick = opts.onClick || null;
    dayCount = dailyIncome.length;

    cumulativeRef = Math.max(1, deptData[0] ? deptData[0].income : 1);
    dayRef = 1;
    dailyMax = new Array(dayCount);
    for (var d = 0; d < dayCount; d++) {
      var mx = 1;
      for (var i = 0; i < series.length; i++) {
        if (series[i][d] > mx) mx = series[i][d];
      }
      dailyMax[d] = mx;
      if (mx > dayRef) dayRef = mx;
    }

    var w = window.innerWidth, h = window.innerHeight;

    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x03070f, 1);
    renderer.autoClear = true;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x03070f);
    scene.fog = new THREE.FogExp2(0x03070f, 0.0062);

    camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 900);
    camera.position.set(0, 18.5, 41);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 6.6, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.72;
    controls.enablePan = false;
    controls.minDistance = 23;
    controls.maxDistance = 82;
    controls.minPolarAngle = 0.24;
    controls.maxPolarAngle = Math.PI / 2 - 0.045;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.34;

    controls.addEventListener('start', function () {
      controls.autoRotate = false;
      idleTimer = 0;
    });
    controls.addEventListener('end', function () {
      idleTimer = 2.4;
    });

    clock = new THREE.Clock();

    buildStars();
    buildGround();
    buildBars();
    buildRiver();
    buildNebula(opts.insurance || []);

    // 后处理
    composer = new THREE.EffectComposer(renderer);
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    composer.setSize(w, h);
    composer.addPass(new THREE.RenderPass(scene, camera));
    bloom = new THREE.UnrealBloomPass(
      new THREE.Vector2(w, h),
      0.26,   // strength
      0.38,   // radius
      0.72    // threshold
    );
    composer.addPass(bloom);

    // 事件
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
    renderer.domElement.addEventListener('click', onCanvasClick, { passive: true });
    window.addEventListener('resize', onResize);

    // 相机入场动画
    if (FAST) {
      camera.position.set(0, 18.5, 41);
    } else {
      camera.position.set(0, 42, 62);
      var t0 = performance.now();
      (function intro() {
        var p = clamp((performance.now() - t0) / 2200, 0, 1);
        var e = easeOutCubic(p);
        camera.position.y = 42 + (18.5 - 42) * e;
        camera.position.z = 62 + (41 - 62) * e;
        if (p < 1) requestAnimationFrame(intro);
      })();
    }

    started = true;
    animate();
  }

  // ---------------- 星空 ----------------
  function buildStars() {
    var n = CFG.starCount;
    var pos = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var r = 110 + Math.random() * 320;
      var th = Math.random() * Math.PI * 2;
      var ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.85 - 20;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);

      var b = 0.35 + Math.random() * 0.65;
      tmpC.setHSL(0.55 + Math.random() * 0.12, 0.55, 0.55 * b + 0.15);
      col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var m = new THREE.PointsMaterial({
      size: 1.1, sizeAttenuation: true, vertexColors: true,
      transparent: true, opacity: 0.55, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false
    });
    stars = new THREE.Points(g, m);
    stars.frustumCulled = false;
    scene.add(stars);
  }

  // ---------------- 地面 ----------------
  function buildGround() {
    var g = new THREE.Group();

    // 同心圆
    for (var r = 4; r <= 34; r += 3.35) {
      var pts = [];
      for (var k = 0; k <= 128; k++) {
        var a = k / 128 * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      var geo = new THREE.BufferGeometry().setFromPoints(pts);
      var mat = new THREE.LineBasicMaterial({
        color: 0x1a8ab5, transparent: true, opacity: r < 18 ? 0.30 : 0.15,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      });
      g.add(new THREE.Line(geo, mat));
    }

    // 放射线
    var radial = [];
    for (var i = 0; i < 56; i++) {
      var a2 = i / 56 * Math.PI * 2;
      radial.push(new THREE.Vector3(Math.cos(a2) * 3.4, 0, Math.sin(a2) * 3.4));
      radial.push(new THREE.Vector3(Math.cos(a2) * 34, 0, Math.sin(a2) * 34));
    }
    var rg = new THREE.BufferGeometry().setFromPoints(radial);
    g.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({
      color: 0x0e6f93, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    })));

    // 地面辉光盘
    var discTex = makeGlowTexture(
      'rgba(60,190,240,0.42)',
      'rgba(20,110,160,0.20)',
      'rgba(10,50,90,0.05)'
    );
    var disc = new THREE.Mesh(
      new THREE.CircleGeometry(36, 64),
      new THREE.MeshBasicMaterial({
        map: discTex, transparent: true, opacity: 0.42,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.06;
    g.add(disc);

    // 雷达扫描扇面
    var radarMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: [
        'varying vec2 vUv;',
        'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'varying vec2 vUv;',
        'void main(){',
        '  vec2 p = vUv - 0.5;',
        '  float r = length(p) * 2.0;',
        '  float a = atan(p.y, p.x);',
        '  float sweep = mod(a - uTime * 0.85, 6.2831853);',
        '  float beam = smoothstep(1.15, 0.0, sweep) * 0.55;',
        '  float ring = smoothstep(0.86, 1.0, r) * 0.30;',
        '  float fade = smoothstep(1.0, 0.15, r);',
        '  float al = (beam + ring) * fade * 0.34;',
        '  gl_FragColor = vec4(vec3(0.13, 0.78, 1.0) * (0.55 + beam * 1.1), al);',
        '}'
      ].join('\n')
    });
    radar = new THREE.Mesh(new THREE.CircleGeometry(34, 96), radarMat);
    radar.rotation.x = -Math.PI / 2;
    radar.position.y = 0.012;
    g.add(radar);

    // 扩散扫描环
    for (var s = 0; s < 3; s++) {
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.985, 1.0, 128),
        new THREE.MeshBasicMaterial({
          color: 0x35d8f5, transparent: true, opacity: 0,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      ring.userData.phase = s / 3;
      scanRings.push(ring);
      g.add(ring);
    }

    // 中心核心
    centerCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 1),
      new THREE.MeshBasicMaterial({
        color: 0x7ff2ff, wireframe: true, transparent: true,
        opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      })
    );
    centerCore.position.y = 1.9;
    g.add(centerCore);

    coreRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.028, 8, 96),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee, transparent: true, opacity: 0.62,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      })
    );
    coreRing.position.y = 1.9;
    coreRing.rotation.x = Math.PI / 2.3;
    g.add(coreRing);

    // 中心光柱
    var beamTex = makeGlowTexture(
      'rgba(180,250,255,0.55)',
      'rgba(34,211,238,0.30)',
      'rgba(34,211,238,0.02)'
    );
    var beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 2.0, 3.0, 32, 1, true),
      new THREE.MeshBasicMaterial({
        map: beamTex, color: 0x67e8f9, transparent: true, opacity: 0.10,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false
      })
    );
    beam.position.y = 1.6;
    g.add(beam);

    scene.add(g);
    groundGroup = g;
  }

  // ---------------- 科室柱阵 ----------------
  function buildBars() {
    barGroup = new THREE.Group();
    var n = deptData.length;
    var step = Math.PI * 2 / n;
    var R = CFG.ringRadius;

    var boxGeo = new THREE.BoxGeometry(CFG.barW, 1, CFG.barW);
    boxGeo.translate(0, 0.5, 0);

    var wireGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(CFG.barW * 1.008, 1, CFG.barW * 1.008));
    wireGeo.translate(0, 0.5, 0);

    for (var i = 0; i < n; i++) {
      var a = i * step;
      var x = Math.sin(a) * R;
      var z = Math.cos(a) * R;

      // 颜色：收入越高越偏青白，越靠后越偏紫（HSL 亮度按线性空间压低，避免发灰）
      var rank = i / Math.max(1, n - 1);
      var hue = 0.500 + rank * 0.205;
      var sat = 0.94;
      var lig = 0.325 - rank * 0.085;
      tmpC.setHSL(hue, sat, lig);
      var baseColor = tmpC.clone();

      var mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: baseColor },
          uTime: { value: 0 },
          uHover: { value: 0 },
          uH: { value: 1.0 }
        },
        vertexShader: [
          'varying vec2 vUv;',
          'varying vec3 vNormalW;',
          'varying vec3 vPosW;',
          'void main(){',
          '  vUv = uv;',
          '  vNormalW = normalize(mat3(modelMatrix) * normal);',
          '  vec4 wp = modelMatrix * vec4(position, 1.0);',
          '  vPosW = wp.xyz;',
          '  gl_Position = projectionMatrix * viewMatrix * wp;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform float uTime;',
          'uniform float uHover;',
          'uniform float uH;',
          'varying vec2 vUv;',
          'varying vec3 vNormalW;',
          'varying vec3 vPosW;',
          'void main(){',
          '  vec3 viewDir = normalize(cameraPosition - vPosW);',
          '  float fres = pow(1.0 - abs(dot(normalize(vNormalW), viewDir)), 2.0);',
          '  float grad = clamp(vPosW.y / max(uH, 0.001), 0.0, 1.0);',
          '  float flow = 0.5 + 0.5 * sin(vPosW.y * 1.9 - uTime * 2.6);',
          '  float pulse = 0.5 + 0.5 * sin(uTime * 1.5 + vPosW.y * 0.4);',
          '  vec3 col = uColor * (0.22 + 0.40 * grad) * (0.80 + 0.20 * flow);',
          '  col += uColor * fres * 0.62;',
          '  col += vec3(0.55, 0.94, 1.0) * pow(grad, 20.0) * 0.28;',
          '  col += vec3(0.00, 0.55, 0.88) * pow(1.0 - grad, 12.0) * 0.18;',
          '  col += uColor * fres * pulse * 0.07;',
          '  col *= (1.0 + uHover * 0.60);',
          '  gl_FragColor = vec4(col, 1.0);',
          '}'
        ].join('\n')
      });

      var mesh = new THREE.Mesh(boxGeo, mat);
      mesh.position.set(x, 0, z);
      mesh.rotation.y = 0;
      mesh.scale.y = 0.001;
      mesh.userData.index = i;
      mesh.userData.barIndex = i;

      var wireMat = new THREE.LineBasicMaterial({
        color: 0x9beeff, transparent: true,
        opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      });
      var wire = new THREE.LineSegments(wireGeo, wireMat);
      wire.position.copy(mesh.position);
      wire.rotation.copy(mesh.rotation);
      wire.scale.y = 0.001;

      // 柱顶光点
      var topGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex(), color: 0xbdf4ff, transparent: true,
        opacity: 0.55, blending: THREE.AdditiveBlending,
        depthWrite: false, depthTest: false, fog: false
      }));
      topGlow.scale.set(1.7, 1.7, 1);
      topGlow.position.set(x, 1, z);

      // 地面基座光晕
      var baseDisc = new THREE.Mesh(
        new THREE.CircleGeometry(1.15, 28),
        new THREE.MeshBasicMaterial({
          map: makeGlowTexture('rgba(140,245,255,0.55)', 'rgba(40,180,220,0.22)', 'rgba(10,60,100,0.04)'),
          transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending,
          depthWrite: false, fog: false
        })
      );
      baseDisc.rotation.x = -Math.PI / 2;
      baseDisc.position.set(x, 0.02, z);
      baseDisc.scale.setScalar(1.5);

      // 标签
      var label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeLabelTexture(deptData[i].name),
        transparent: true, opacity: 0.0,
        depthTest: true, depthWrite: false, fog: false
      }));
      label.scale.set(3.15, 0.7875, 1);
      label.position.set(x * 1.17, 1, z * 1.17);

      barGroup.add(mesh);
      barGroup.add(wire);
      barGroup.add(topGlow);
      barGroup.add(baseDisc);
      barGroup.add(label);

      var nl = Math.sqrt(x * x + z * z) || 1;
      bars.push({
        mesh: mesh, wire: wire, mat: mat, topGlow: topGlow,
        baseDisc: baseDisc, label: label,
        x: x, z: z, angle: a, nx: x / nl, nz: z / nl,
        curH: 0.001, targetH: 0.001,
        targetOpacity: 0, delay: i * 28 + 120,
        ranked: i
      });
      barMeshes.push(mesh);
    }

    scene.add(barGroup);
  }

  // ---------------- 时间河流 ----------------
  function buildRiver() {
    var n = dayCount;
    var step = CFG.riverSpan / Math.max(1, n - 1);
    var x0 = -CFG.riverSpan / 2;

    var geo = new THREE.BoxGeometry(CFG.riverBarW, 1, CFG.riverBarW);
    geo.translate(0, 0.5, 0);

    var mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.58,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    });

    riverMesh = new THREE.InstancedMesh(geo, mat, n);
    riverMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    var mx = 1;
    for (var k = 0; k < n; k++) if (dailyIncome[k] > mx) mx = dailyIncome[k];

    riverX = new Array(n);
    riverH = new Array(n);

    for (var i = 0; i < n; i++) {
      var v = dailyIncome[i] || 0;
      var r = Math.pow(clamp(v / mx, 0, 1), 0.72);
      var h = 0.22 + CFG.riverMaxH * r;
      var x = x0 + i * step;
      riverX[i] = x;
      riverH[i] = h;

      tmpM.makeScale(1, h, 1);
      tmpM.setPosition(x, 0, CFG.riverZ);
      riverMesh.setMatrixAt(i, tmpM);

      tmpC.setHSL(0.500 + r * 0.135, 0.86, 0.38 + r * 0.20);
      riverMesh.setColorAt(i, tmpC);
    }
    riverMesh.instanceMatrix.needsUpdate = true;
    if (riverMesh.instanceColor) riverMesh.instanceColor.needsUpdate = true;
    riverMesh.frustumCulled = false;
    scene.add(riverMesh);

    // 基线
    var baseGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x0 - 0.5, 0.01, CFG.riverZ),
      new THREE.Vector3(-x0 + 0.5, 0.01, CFG.riverZ)
    ]);
    scene.add(new THREE.Line(baseGeo, new THREE.LineBasicMaterial({
      color: 0x2aa8cc, transparent: true, opacity: 0.30,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    })));

    // 游标
    riverCursor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      })
    );
    riverCursor.position.set(0, 0, CFG.riverZ);
    riverCursor.scale.y = 0.001;
    riverCursor.visible = false;
    scene.add(riverCursor);

    riverCursorGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex(), color: 0xdfffff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false
    }));
    riverCursorGlow.scale.set(2.0, 2.0, 1);
    riverCursorGlow.visible = false;
    scene.add(riverCursorGlow);
  }

  // ---------------- 医保星云 ----------------
  function buildNebula(ins) {
    var n = CFG.nebulaCount;
    var total = 0, i;
    for (i = 0; i < ins.length; i++) total += ins[i].income;
    if (total <= 0) total = 1;

    // 按金额分簇，但用 sqrt 压缩权重，避免最大一家独占
    var weights = [];
    var wsum = 0;
    for (i = 0; i < ins.length; i++) {
      var w = Math.pow(Math.max(ins[i].income, 0) / total, 0.62);
      weights.push(w);
      wsum += w;
    }

    var pos = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    var size = new Float32Array(n);
    var phase = new Float32Array(n);

    var idx = 0;
    for (var t = 0; t < ins.length && idx < n; t++) {
      var cnt = Math.max(1, Math.round(weights[t] / wsum * n));
      var hue = 0.50 + (t / Math.max(1, ins.length - 1)) * 0.24;
      tmpC.setHSL(hue, 0.85, 0.62);

      // 每个医保类型占据球壳的一个"扇区"，形成分簇
      var secBase = (t / Math.max(1, ins.length)) * Math.PI * 2;

      for (var k = 0; k < cnt && idx < n; k++) {
        var u = Math.random();
        var r = CFG.nebulaR0 + Math.pow(u, 0.85) * (CFG.nebulaR1 - CFG.nebulaR0);

        // 扇区内聚拢 + 少量游离
        var sec = secBase + (Math.random() - 0.5) * (Math.PI * 2 / Math.max(1, ins.length)) * 3.2;
        var phi = Math.acos(clamp(2 * Math.random() - 1, -1, 1));

        var sx = Math.sin(phi) * Math.cos(sec);
        var sy = Math.cos(phi);
        var sz = Math.sin(phi) * Math.sin(sec);

        pos[idx * 3] = sx * r;
        pos[idx * 3 + 1] = sy * r * 0.42 + 7.5 + (Math.random() - 0.5) * 3.0;
        pos[idx * 3 + 2] = sz * r;

        var jitter = 0.82 + Math.random() * 0.36;
        col[idx * 3] = tmpC.r * jitter * 0.85;
        col[idx * 3 + 1] = tmpC.g * jitter * 0.85;
        col[idx * 3 + 2] = tmpC.b * jitter * 0.85;

        size[idx] = 0.5 + Math.pow(weights[t], 0.55) * 1.1 + Math.random() * 0.35;
        phase[idx] = Math.random() * Math.PI * 2;
        idx++;
      }
    }
    // 补齐
    for (; idx < n; idx++) {
      pos[idx * 3] = 0; pos[idx * 3 + 1] = -9999; pos[idx * 3 + 2] = 0;
    }

    nebulaGeo = new THREE.BufferGeometry();
    nebulaGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    nebulaGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    nebulaGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    nebulaGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

    nebulaMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
      },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'attribute float aPhase;',
        'uniform float uTime;',
        'uniform float uPixelRatio;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main(){',
        '  vColor = aColor;',
        '  vec3 p = position;',
        '  p.y += sin(uTime * 0.55 + aPhase) * 0.85;',
        '  p.x += cos(uTime * 0.42 + aPhase * 1.7) * 0.55;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_PointSize = min(aSize * uPixelRatio * (150.0 / max(-mv.z, 1.0)), 22.0);',
        '  gl_Position = projectionMatrix * mv;',
        '  float flick = 0.55 + 0.45 * sin(uTime * 1.6 + aPhase * 2.3);',
        '  float dist = 1.0 - smoothstep(34.0, 130.0, -mv.z);',
        '  vAlpha = flick * dist * 0.82;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main(){',
        '  vec2 d = gl_PointCoord - 0.5;',
        '  float r = length(d);',
        '  float a = smoothstep(0.5, 0.03, r);',
        '  a = pow(a, 1.4);',
        '  gl_FragColor = vec4(vColor * (0.38 + a * 1.15), a * vAlpha);',
        '}'
      ].join('\n')
    });

    nebulaPoints = new THREE.Points(nebulaGeo, nebulaMat);
    nebulaPoints.frustumCulled = false;
    scene.add(nebulaPoints);
  }

  // ---------------- 播放 / 日期切换 ----------------
  function computeTarget(i, idx) {
    var v, ref;
    if (idx === null) {
      v = deptData[i].income;
      ref = cumulativeRef;
    } else {
      v = (series[i] && series[i][idx]) || 0;
      ref = dailyMax[idx] || 1;
    }
    var r = clamp(v / ref, 0, 1);
    return {
      h: CFG.barMinH + (CFG.barMaxH - CFG.barMinH) * Math.pow(r, 0.55),
      r: r
    };
  }

  function setDay(idx) {
    dayIndex = (idx === null || idx === undefined) ? null : idx;
    for (var i = 0; i < bars.length; i++) {
      var tgt = computeTarget(i, dayIndex);
      bars[i].targetH = tgt.h;
      // 播放模式下随时间微调色相，产生流动感
      if (dayIndex !== null) {
        var c0 = new THREE.Color().setHSL(0.505 + bars[i].ranked / (bars.length - 1) * 0.20,
          0.88, 0.44 + tgt.r * 0.30);
        bars[i].mat.uniforms.uColor.value.lerp(c0, 0.18);
      } else {
        var rank = i / Math.max(1, bars.length - 1);
        var c1 = new THREE.Color().setHSL(0.505 + rank * 0.20, 0.88 - rank * 0.12, 0.60 - rank * 0.10);
        bars[i].mat.uniforms.uColor.value.lerp(c1, 0.12);
      }
    }

    // 河流游标
    if (riverCursor) {
      if (dayIndex === null) {
        riverCursor.visible = false;
        riverCursorGlow.visible = false;
      } else {
        riverCursor.visible = true;
        riverCursorGlow.visible = true;
      }
    }
  }

  function setCursor(idx) {
    if (!riverCursor || idx === null) return;
    var x = riverX[idx] || 0;
    var h = riverH[idx] || 0.3;
    var totalH = h + 0.9;
    riverCursor.scale.y = totalH;
    // cylinder 以中心为原点，平移使其底部对齐地面
    riverCursor.position.set(x, totalH / 2 + 0.01, CFG.riverZ);
    riverCursorGlow.position.set(x, totalH, CFG.riverZ);
  }

  // ---------------- 交互 ----------------
  function onPointerMove(e) {
    ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(barMeshes, false);

    var idx = -1;
    if (hits.length > 0) idx = hits[0].object.userData.barIndex;

    if (idx !== hovered) {
      if (hovered >= 0 && bars[hovered]) bars[hovered].mat.uniforms.uHover.value = 0;
      hovered = idx;
      if (hovered >= 0 && bars[hovered]) bars[hovered].mat.uniforms.uHover.value = 0.85;
      if (cbHover) cbHover(hovered, e.clientX, e.clientY);
    } else if (idx >= 0 && cbHover) {
      cbHover(idx, e.clientX, e.clientY);
    }
    renderer.domElement.style.cursor = idx >= 0 ? 'pointer' : 'grab';
  }

  function onPointerLeave() {
    if (hovered >= 0 && bars[hovered]) bars[hovered].mat.uniforms.uHover.value = 0;
    hovered = -1;
    if (cbHover) cbHover(-1, 0, 0);
  }

  function onCanvasClick() {
    if (hovered >= 0 && cbClick) cbClick(hovered);
  }

  function onResize() {
    var w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (composer) composer.setSize(w, h);
    if (bloom) bloom.setSize(w, h);
    if (nebulaMat) nebulaMat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
  }

  // ---------------- 渲染循环 ----------------
  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    t += dt;

    // 自动旋转空闲恢复
    if (idleTimer > 0) {
      idleTimer -= dt;
      if (idleTimer <= 0 && autoRotate) controls.autoRotate = true;
    }

    // 柱子高度插值
    var revealT = performance.now();
    var camLen = Math.sqrt(camera.position.x * camera.position.x + camera.position.z * camera.position.z) || 1;
    var camNX = camera.position.x / camLen, camNZ = camera.position.z / camLen;

    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];

      if (FAST) {
        b.curH = b.targetH;
        b.targetOpacity = 1;
      } else {
        var diff = b.targetH - b.curH;
        b.curH += diff * Math.min(1, dt * 7.5);
        if (Math.abs(diff) < 0.002) b.curH = b.targetH;

        if (revealT > b.delay) {
          b.targetOpacity = Math.min(1, b.targetOpacity + dt * 2.2);
        }
      }

      var h = Math.max(0.001, b.curH);
      b.mesh.scale.y = h;
      b.wire.scale.y = h;
      b.mat.uniforms.uH = h;
      b.mat.uniforms.uTime.value = t;

      // 顶部光点 / 基座 / 标签跟随
      b.topGlow.position.y = h + 0.22;
      b.label.position.y = h + 1.05;

      // 标签只显示朝向相机的一侧，避免环形背面文字堆叠
      var facing = b.nx * camNX + b.nz * camNZ;
      var labelVis = clamp((facing - 0.16) / 0.48, 0, 1);
      b.label.material.opacity = b.targetOpacity * 0.92 * labelVis;

      b.topGlow.material.opacity = b.targetOpacity * 0.26;
      b.baseDisc.material.opacity = b.targetOpacity * 0.18;
      b.wire.material.opacity = b.targetOpacity * 0.22;
      b.mesh.visible = b.targetOpacity > 0.01;
      b.wire.visible = b.mesh.visible;
    }

    // 扫描环
    for (var s = 0; s < scanRings.length; s++) {
      var ring = scanRings[s];
      var p = (t * 0.30 + ring.userData.phase) % 1;
      var sc = 4 + p * 30;
      ring.scale.setScalar(sc);
      ring.material.opacity = Math.max(0, (1 - p)) * 0.30;
    }

    // 中心核心
    if (centerCore) {
      centerCore.rotation.y = t * 0.5;
      centerCore.rotation.x = t * 0.28;
      centerCore.position.y = 1.9 + Math.sin(t * 1.3) * 0.22;
    }
    if (coreRing) {
      coreRing.rotation.z = t * 0.42;
      coreRing.position.y = 1.9 + Math.sin(t * 1.3) * 0.22;
    }

    // 雷达
    if (radar) radar.material.uniforms.uTime.value = t;

    // 星云
    if (nebulaPoints) {
      nebulaPoints.rotation.y = t * 0.018;
      nebulaMat.uniforms.uTime.value = t;
    }
    // 星空
    if (stars) stars.rotation.y = t * 0.006;

    // 游标
    if (dayIndex !== null) setCursor(dayIndex);

    controls.update();
    composer.render();
  }

  // ---------------- 对外接口 ----------------
  return {
    init: init,
    setDay: setDay,
    getDay: function () { return dayIndex; },
    resetView: function () {
      camera.position.set(0, 18.5, 41);
      controls.target.set(0, 6.6, 0);
      controls.autoRotate = autoRotate;
      controls.update();
    },
    setAutoRotate: function (v) {
      autoRotate = !!v;
      controls.autoRotate = autoRotate;
    },
    isAutoRotate: function () { return autoRotate; },
    project: function (i) {
      if (!bars[i]) return null;
      tmpV.set(bars[i].x, bars[i].curH, bars[i].z);
      tmpV.project(camera);
      return {
        x: (tmpV.x * 0.5 + 0.5) * window.innerWidth,
        y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight
      };
    }
  };
})();
