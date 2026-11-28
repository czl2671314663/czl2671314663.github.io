/* ============================================================
   医疗经营驾驶舱 · 应用层
   数据聚合 / HUD 渲染 / 时间轴播放 / 钻取 / 交互
   ============================================================ */
(function () {
  'use strict';

  var D = window.DASH_DATA;
  if (!D) {
    document.getElementById('loader').innerHTML =
      '<div class="loader-text" style="color:#fb7185">缺少数据：请先运行 build_data.py</div>';
    return;
  }

  var meta = D.meta, kpi = D.kpi, daily = D.daily, depts = D.depts,
      deptDaily = D.deptDaily, insurance = D.insurance;

  var N_DAYS = daily.dates.length;
  var TOP_N = 28;
  var FAST = /[?&]shot/.test(location.search);

  // ---------------- 聚合 Top N + 其他 ----------------
  var groups = [];
  var series = [];
  var seriesVisits = [];
  for (var i = 0; i < Math.min(TOP_N, depts.length); i++) {
    groups.push({
      code: depts[i].code, name: depts[i].name,
      income: depts[i].income, visits: depts[i].visits,
      mz: depts[i].mz, zy: depts[i].zy,
      drug: depts[i].drug, material: depts[i].material,
      examtest: depts[i].examtest, service: depts[i].service
    });
    series.push(deptDaily.matrix[i].slice());
    seriesVisits.push((deptDaily.visits[i] || []).slice());
  }
  if (depts.length > TOP_N) {
    var rest = depts.slice(TOP_N);
    var other = {
      code: 'OTHER', name: '其他 ' + rest.length + ' 科室',
      income: 0, visits: 0, mz: 0, zy: 0,
      drug: 0, material: 0, examtest: 0, service: 0
    };
    var otherSeries = new Array(N_DAYS);
    var otherVisits = new Array(N_DAYS);
    for (var d0 = 0; d0 < N_DAYS; d0++) { otherSeries[d0] = 0; otherVisits[d0] = 0; }
    for (var r = 0; r < rest.length; r++) {
      var o = rest[r];
      other.income += o.income; other.visits += o.visits;
      other.mz += o.mz; other.zy += o.zy;
      other.drug += o.drug; other.material += o.material;
      other.examtest += o.examtest; other.service += o.service;
      var row = deptDaily.matrix[TOP_N + r];
      var vrow = deptDaily.visits[TOP_N + r] || [];
      for (var d1 = 0; d1 < N_DAYS; d1++) {
        otherSeries[d1] += row[d1];
        otherVisits[d1] += vrow[d1] || 0;
      }
    }
    groups.push(other);
    series.push(otherSeries);
    seriesVisits.push(otherVisits);
  }

  // ---------------- 格式化 ----------------
  function moneyParts(v) {
    var a = Math.abs(v);
    if (a >= 1e8) return { n: v / 1e8, d: 2, u: '亿' };
    if (a >= 1e4) return { n: v / 1e4, d: 1, u: '万' };
    return { n: v, d: 0, u: '元' };
  }
  function fmtMoney(v) {
    var p = moneyParts(v);
    return p.n.toFixed(p.d) + p.u;
  }
  function fmtInt(v) {
    return Math.round(v).toLocaleString('en-US');
  }
  function fmtPct(v, d) {
    return (v >= 0 ? '+' : '') + v.toFixed(d === undefined ? 1 : d) + '%';
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // ---------------- 数字滚动 ----------------
  function rollNumber(el, target, decimals, dur) {
    if (FAST) { el.textContent = target.toFixed(decimals); return; }
    var t0 = performance.now();
    dur = dur || 1500;
    function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * e).toFixed(decimals);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ---------------- 数据口径说明 ----------------
  function renderNote() {
    var box = document.getElementById('noteList');
    var rows = [
      { k: '数据源', v: 'ADS_DEPT_INCOME_DAY', cls: '' },
      { k: '覆盖区间', v: meta.start + ' ~ ' + meta.end, cls: '' },
      { k: '数据规模', v: '94.2 万行 · ' + meta.days + ' 天 · ' + meta.deptCount + ' 科室', cls: '' },
      { k: '收入口径', v: '药品 + 卫生材料 + 检查检验 + 医疗服务', cls: '' },
      { k: '注意', v: '2023-2024 收入字段为 0，未纳入', cls: 'warn' },
      { k: '注意', v: '2026-10-24 起数据可能仍在补录', cls: 'warn' }
    ];
    box.innerHTML = rows.map(function (r) {
      return '<div class="nt ' + r.cls + '"><b>' + r.k + '</b><span class="v">' + r.v + '</span></div>';
    }).join('');
  }

  // ---------------- KPI ----------------
  function renderKpi() {
    var s = kpi.structure;
    var zyPct = kpi.total.income > 0 ? s.zy / kpi.total.income * 100 : 0;

    var cards = [
      { label: '近一年总收入', value: kpi.total.income, unit: 'money', note: '365 天累计' },
      { label: '近一年总人次', value: kpi.total.visits, unit: 'int', note: '日均 ' + fmtInt(kpi.total.visits / 365) + ' 人次' },
      { label: '次均费用', value: kpi.total.perVisit, unit: 'yuan', note: '住院占比 ' + zyPct.toFixed(1) + '%' },
      { label: '日均收入', value: kpi.total.avgDaily, unit: 'money', note: '单日峰值 ' + fmtMoney(kpi.total.maxDaily) }
    ];

    var grid = document.getElementById('kpiGrid');
    grid.innerHTML = '';

    cards.forEach(function (c, idx) {
      var el = document.createElement('div');
      el.className = 'kpi';

      var unitText, dec, target;
      if (c.unit === 'money') {
        var mp = moneyParts(c.value);
        target = mp.n; dec = mp.d; unitText = mp.u;
      } else if (c.unit === 'yuan') {
        target = c.value; dec = 0; unitText = '元';
      } else {
        // 人次用"万"
        target = c.value / 1e4; dec = 1; unitText = '万';
      }

      el.innerHTML =
        '<div class="kpi-label">' + c.label + '</div>' +
        '<div class="kpi-value"><b>0</b><em>' + unitText + '</em></div>' +
        '<div class="kpi-delta"><span>' + c.note + '</span></div>';

      grid.appendChild(el);

      var b = el.querySelector('b');
      if (FAST) {
        rollNumber(b, target, dec, 0);
      } else {
        setTimeout(function () { rollNumber(b, target, dec, 1400 + idx * 120); }, 260 + idx * 110);
      }
    });

    document.getElementById('dataRange').textContent =
      meta.start.replace(/-/g, '.') + ' — ' + meta.end.replace(/-/g, '.');
    document.getElementById('dayCount').textContent = meta.days;
    document.getElementById('deptCount').textContent = meta.deptCount;

    var rs = document.getElementById('rankSub');
    if (rs) {
      rs.textContent = '近一年 · ' + meta.start.slice(0, 7).replace('-', '.') + '—' + meta.end.slice(0, 7).replace('-', '.');
    }
  }

  // ---------------- 排行榜 ----------------
  function renderRank() {
    var list = document.getElementById('rankList');
    var top = depts.slice(0, 10);
    var maxI = top[0].income || 1;
    list.innerHTML = '';

    top.forEach(function (d, i) {
      var el = document.createElement('div');
      el.className = 'rank-item';
      el.dataset.i = i;
      var p = moneyParts(d.income);
      el.innerHTML =
        '<span class="rk">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="rname" title="' + d.name + '">' + d.name + '</span>' +
        '<span class="rbar"><i></i></span>' +
        '<span class="rval">' + p.n.toFixed(p.d) + '<small>' + p.u + '</small></span>';
      list.appendChild(el);

      if (FAST) {
        el.querySelector('.rbar i').style.width = clamp(d.income / maxI * 100, 2, 100) + '%';
      } else {
        setTimeout(function () {
          el.querySelector('.rbar i').style.width = clamp(d.income / maxI * 100, 2, 100) + '%';
        }, 420 + i * 55);
      }

      el.addEventListener('click', function () { openDrill(i); });
    });
  }

  // ---------------- 甜甜圈 ----------------
  var donutState = { p: 0, target: 1, segs: [] };

  function initDonut() {
    var mz = kpi.structure.mz, zy = kpi.structure.zy, em = kpi.structure.em;
    var total = mz + zy;
    donutState.segs = [
      { name: '住院', value: zy, color: '#22d3ee', glow: 'rgba(34,211,238,.85)' },
      { name: '门诊', value: mz - em, color: '#818cf8', glow: 'rgba(129,140,248,.85)' },
      { name: '急诊', value: em, color: '#f472b6', glow: 'rgba(244,114,182,.85)' }
    ];
    donutState.total = total;

    var legend = document.getElementById('donutLegend');
    legend.innerHTML = donutState.segs.map(function (s) {
      return '<div class="dl-item">' +
        '<span class="dl-dot" style="background:' + s.color + ';box-shadow:0 0 10px ' + s.glow + '"></span>' +
        '<span class="dl-name">' + s.name + '</span>' +
        '<span class="dl-val">' + fmtMoney(s.value) + '</span>' +
        '<span class="dl-pct">' + (s.value / total * 100).toFixed(1) + '%</span>' +
        '</div>';
    }).join('');

    document.getElementById('donutTotal').textContent = fmtMoney(total);

    if (FAST) {
      donutState.p = 1;
      drawDonut(1);
      return;
    }

    var t0 = performance.now();
    (function anim() {
      var p = Math.min(1, (performance.now() - t0) / 1500);
      donutState.p = 1 - Math.pow(1 - p, 3);
      drawDonut(donutState.p);
      if (p < 1) requestAnimationFrame(anim);
    })();
  }

  function drawDonut(p) {
    var cv = document.getElementById('donut');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);

    var cx = W / 2, cy = H / 2;
    var R = W * 0.40, r = W * 0.285;
    var mid = (R + r) / 2;
    var lw = R - r;

    var total = donutState.total || 1;
    var a0 = -Math.PI / 2;

    // 轨道
    ctx.beginPath();
    ctx.arc(cx, cy, mid, 0, Math.PI * 2);
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(125,211,252,0.055)';
    ctx.stroke();

    donutState.segs.forEach(function (s) {
      var sweep = (s.value / total) * Math.PI * 2 * p;
      if (sweep <= 0.0005) { a0 += sweep; return; }
      var gap = 0.02;
      ctx.beginPath();
      ctx.arc(cx, cy, mid, a0 + gap / 2, a0 + sweep - gap / 2, false);
      ctx.lineWidth = lw;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = s.color;
      ctx.shadowColor = s.glow;
      ctx.shadowBlur = 24;
      ctx.stroke();
      a0 += sweep;
    });
    ctx.shadowBlur = 0;

    // 外圈刻度
    var ticks = 72;
    ctx.save();
    ctx.translate(cx, cy);
    for (var k = 0; k < ticks; k++) {
      var ang = k / ticks * Math.PI * 2;
      var on = k / ticks < p;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * (R + 10), Math.sin(ang) * (R + 10));
      ctx.lineTo(Math.cos(ang) * (R + (k % 6 === 0 ? 22 : 16)), Math.sin(ang) * (R + (k % 6 === 0 ? 22 : 16)));
      ctx.strokeStyle = on ? 'rgba(103,232,249,0.55)' : 'rgba(103,232,249,0.10)';
      ctx.lineWidth = k % 6 === 0 ? 1.6 : 1;
      ctx.stroke();
    }
    ctx.restore();

    // 内圈细环
    ctx.beginPath();
    ctx.arc(cx, cy, r - 8, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(34,211,238,0.22)';
    ctx.stroke();
  }

  // ---------------- 收入构成 ----------------
  function renderMix() {
    var s = kpi.structure;
    var items = [
      { key: 'drug', name: '药品', value: s.drug, cls: 'mix-drug' },
      { key: 'material', name: '卫生材料', value: s.material, cls: 'mix-material' },
      { key: 'examtest', name: '检查检验', value: s.examtest, cls: 'mix-examtest' },
      { key: 'service', name: '医疗服务', value: s.service, cls: 'mix-service' }
    ];
    var maxV = Math.max.apply(null, items.map(function (x) { return x.value; }));

    var box = document.getElementById('mixList');
    box.innerHTML = '';

    items.forEach(function (it, i) {
      var pct = kpi.ratio[it.key];
      var el = document.createElement('div');
      el.className = 'mix-item ' + it.cls;
      el.innerHTML =
        '<div class="mix-top"><span>' + it.name + '</span>' +
        '<span class="mval">' + fmtMoney(it.value) + '<small>' + pct.toFixed(1) + '%</small></span></div>' +
        '<div class="mbar"><i></i></div>';
      box.appendChild(el);

      if (FAST) {
        el.querySelector('.mbar i').style.width = clamp(it.value / maxV * 100, 3, 100) + '%';
      } else {
        setTimeout(function () {
          el.querySelector('.mbar i').style.width = clamp(it.value / maxV * 100, 3, 100) + '%';
        }, 500 + i * 90);
      }
    });
  }

  // ---------------- 医保 ----------------
  function renderInsurance() {
    var list = document.getElementById('insList');
    var total = insurance.reduce(function (a, b) { return a + b.income; }, 0);
    var top = insurance.slice(0, 8);

    list.innerHTML = top.map(function (x) {
      return '<div class="ins-item" title="' + x.name + ' · ' + fmtInt(x.visits) + ' 人次">' +
        '<span class="iname">' + x.name + '</span>' +
        '<span class="ival">' + fmtMoney(x.income) + '</span>' +
        '<span class="ipct">' + (x.income / total * 100).toFixed(1) + '%</span>' +
        '</div>';
    }).join('');

    var rest = insurance.slice(8);
    if (rest.length) {
      var restIncome = rest.reduce(function (a, b) { return a + b.income; }, 0);
      var el = document.createElement('div');
      el.className = 'ins-item';
      el.innerHTML = '<span class="iname">其他 ' + rest.length + ' 类</span>' +
        '<span class="ival">' + fmtMoney(restIncome) + '</span>' +
        '<span class="ipct">' + (restIncome / total * 100).toFixed(1) + '%</span>';
      list.appendChild(el);
    }
  }

  // ---------------- 时间轴 ----------------
  var playBtn = document.getElementById('playBtn');
  var tlTrack = document.getElementById('tlTrack');
  var tlFill = document.getElementById('tlFill');
  var tlHead = document.getElementById('tlHead');
  var tlDate = document.getElementById('tlDate');
  var tlIncome = document.getElementById('tlIncome');
  var tlVisits = document.getElementById('tlVisits');
  var tlDrugRatio = document.getElementById('tlDrugRatio');

  var playing = false;
  var playT0 = 0;
  var PLAY_DUR = 36000;   // 365 天播完约 36 秒，每天约 100ms，便于观察
  var curIdx = -1;
  var dragging = false;

  function setHeadPos(p) {
    tlFill.style.width = (p * 100) + '%';
    tlHead.style.left = (p * 100) + '%';
  }

  function updateForDay(idx) {
    if (idx < 0) {
      // 累计模式
      tlDate.textContent = '全期累计';
      setHeadPos(1);
      tlIncome.textContent = fmtMoney(kpi.total.income);
      tlVisits.textContent = fmtInt(kpi.total.visits);
      tlDrugRatio.textContent = kpi.ratio.drug.toFixed(1) + '%';
      refreshDrillDay();
      return;
    }
    var d = daily.dates[idx];
    tlDate.textContent = d;
    setHeadPos(idx / Math.max(1, N_DAYS - 1));
    var inc = daily.income[idx] || 0;
    tlIncome.textContent = fmtMoney(inc);
    tlVisits.textContent = fmtInt(daily.visits[idx] || 0);
    var dr = inc > 0 ? (daily.drug[idx] || 0) / inc * 100 : 0;
    tlDrugRatio.textContent = dr.toFixed(1) + '%';
    refreshDrillDay();
  }

  function goDay(idx) {
    curIdx = idx;
    Scene3D.setDay(idx >= 0 ? idx : null);
    updateForDay(idx);
  }

  function play() {
    if (playing) return;
    playing = true;
    playBtn.classList.add('playing');
    if (curIdx < 0 || curIdx >= N_DAYS - 1) curIdx = 0;
    playT0 = performance.now() - (curIdx / Math.max(1, N_DAYS - 1)) * PLAY_DUR;
    // 立即生效，避免首帧 rAF 延迟
    Scene3D.setDay(curIdx);
    updateForDay(curIdx);
    loop();
  }

  function pause() {
    playing = false;
    playBtn.classList.remove('playing');
  }

  function loop() {
    if (!playing) return;
    var p = ((performance.now() - playT0) / PLAY_DUR);
    p = p - Math.floor(p); // 循环
    var idx = Math.min(N_DAYS - 1, Math.floor(p * (N_DAYS - 1)));
    if (idx !== curIdx) { curIdx = idx; Scene3D.setDay(idx); updateForDay(idx); }
    requestAnimationFrame(loop);
  }

  playBtn.addEventListener('click', function () {
    if (playing) pause(); else play();
  });

  function seek(clientX) {
    var rect = tlTrack.getBoundingClientRect();
    var p = clamp((clientX - rect.left) / rect.width, 0, 1);
    var idx = Math.round(p * (N_DAYS - 1));
    pause();
    goDay(idx);
  }

  tlTrack.addEventListener('pointerdown', function (e) {
    dragging = true;
    tlTrack.setPointerCapture(e.pointerId);
    seek(e.clientX);
  });
  tlTrack.addEventListener('pointermove', function (e) {
    if (dragging) seek(e.clientX);
  });
  tlTrack.addEventListener('pointerup', function (e) {
    dragging = false;
    try { tlTrack.releasePointerCapture(e.pointerId); } catch (err) {}
  });
  tlTrack.addEventListener('pointercancel', function () { dragging = false; });

  function renderTicks() {
    var box = document.getElementById('tlTicks');
    box.innerHTML = '';
    var marks = [];
    daily.dates.forEach(function (d, i) {
      if (d.slice(4) === '-01-01' || d.slice(4) === '-07-01') {
        marks.push({ i: i, label: d.slice(0, 7).replace('-', '.') });
      }
    });
    marks.forEach(function (m) {
      var el = document.createElement('div');
      el.className = 'tl-tick';
      el.style.left = (m.i / (N_DAYS - 1) * 100) + '%';
      el.innerHTML = '<span>' + m.label + '</span>';
      box.appendChild(el);
    });
  }

  // ---------------- 钻取 ----------------
  var drillEl = document.getElementById('drill');
  var drillIndex = -1;

  // 当前所选日期的该科室数据（随播放/拖动实时刷新）
  function refreshDrillDay() {
    if (drillIndex < 0) return;
    var el = document.getElementById('drillDay');
    if (!el) return;

    if (curIdx < 0) {
      el.innerHTML = '<span class="dd-tag">当日</span>' +
        '<span class="dd-off">当前为累计视角，点击播放或拖动时间轴查看单日数据</span>';
      return;
    }

    var dayInc = series[drillIndex][curIdx] || 0;
    var dayVis = (seriesVisits[drillIndex] || [])[curIdx] || 0;
    var totalDay = daily.income[curIdx] || 0;
    var pct = totalDay > 0 ? dayInc / totalDay * 100 : 0;

    // 当日科室排名
    var rank = 1;
    for (var k = 0; k < series.length; k++) {
      if (k !== drillIndex && (series[k][curIdx] || 0) > dayInc) rank++;
    }

    el.innerHTML =
      '<span class="dd-tag">当日</span>' +
      '<span class="dd-date">' + daily.dates[curIdx] + '</span>' +
      '<span>收入 <b>' + fmtMoney(dayInc) + '</b></span>' +
      '<span>人次 <b>' + fmtInt(dayVis) + '</b></span>' +
      '<span>占全院 <b>' + pct.toFixed(2) + '%</b></span>' +
      '<span>排名 <b>#' + rank + '</b></span>';
  }

  function openDrill(i) {
    var d = groups[i];
    if (!d) return;
    drillIndex = i;

    document.getElementById('drillName').textContent = d.name;
    var mzPct = d.income > 0 ? d.mz / d.income * 100 : 0;
    document.getElementById('drillMeta').textContent =
      (d.code === 'OTHER' ? '长尾科室汇总' : d.code) +
      ' · 门诊 ' + mzPct.toFixed(1) + '% / 住院 ' + (100 - mzPct).toFixed(1) + '%' +
      ' · 占全院 ' + (d.income / kpi.total.income * 100).toFixed(2) + '%';

    var perVisit = d.visits > 0 ? d.income / d.visits : 0;
    var drugPct = d.income > 0 ? d.drug / d.income * 100 : 0;
    document.getElementById('drillKpis').innerHTML =
      '<div class="dk"><div class="k">累计收入</div><div class="v">' + fmtMoney(d.income) + '</div></div>' +
      '<div class="dk"><div class="k">累计人次</div><div class="v">' + fmtInt(d.visits) + '</div></div>' +
      '<div class="dk"><div class="k">次均费用</div><div class="v">' + perVisit.toFixed(0) + ' 元</div></div>' +
      '<div class="dk"><div class="k">药占比</div><div class="v">' + drugPct.toFixed(1) + '%</div></div>';

    refreshDrillDay();

    document.getElementById('drillFoot').innerHTML =
      '<span>药品 <b>' + fmtMoney(d.drug) + '</b></span>' +
      '<span>材料 <b>' + fmtMoney(d.material) + '</b></span>' +
      '<span>检查检验 <b>' + fmtMoney(d.examtest) + '</b></span>' +
      '<span>医疗服务 <b>' + fmtMoney(d.service) + '</b></span>';

    drawDrillChart(series[i]);
    drillEl.classList.add('show');
  }

  document.getElementById('drillClose').addEventListener('click', function () {
    drillEl.classList.remove('show');
    drillIndex = -1;
  });

  function drawDrillChart(sr) {
    var cv = document.getElementById('drillChart');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);

    // 按月聚合
    var months = [], mvals = {}, morder = [];
    for (var i = 0; i < N_DAYS; i++) {
      var m = daily.dates[i].slice(0, 7);
      if (!mvals[m]) { mvals[m] = 0; morder.push(m); }
      mvals[m] += sr[i];
    }
    months = morder;
    var vals = months.map(function (m) { return mvals[m]; });
    var maxV = Math.max.apply(null, vals) || 1;

    var padL = 8, padR = 8, padT = 18, padB = 26;
    var w = W - padL - padR, h = H - padT - padB;
    var stepX = w / Math.max(1, vals.length - 1);

    function X(i) { return padL + i * stepX; }
    function Y(v) { return padT + h - (v / maxV) * h; }

    // 网格
    ctx.strokeStyle = 'rgba(125,211,252,0.09)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 3; g++) {
      var gy = padT + h * g / 3;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(W - padR, gy);
      ctx.stroke();
    }

    // 面积
    var grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, 'rgba(34,211,238,0.36)');
    grad.addColorStop(1, 'rgba(34,211,238,0.01)');
    ctx.beginPath();
    ctx.moveTo(X(0), padT + h);
    vals.forEach(function (v, i) { ctx.lineTo(X(i), Y(v)); });
    ctx.lineTo(X(vals.length - 1), padT + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 折线
    ctx.beginPath();
    vals.forEach(function (v, i) {
      if (i === 0) ctx.moveTo(X(i), Y(v)); else ctx.lineTo(X(i), Y(v));
    });
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(94,234,212,0.85)';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 点
    vals.forEach(function (v, i) {
      ctx.beginPath();
      ctx.arc(X(i), Y(v), 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#e0fbff';
      ctx.fill();
    });

    // x 轴标签（每 3 个月）
    ctx.fillStyle = 'rgba(125,211,252,0.45)';
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'center';
    vals.forEach(function (v, i) {
      if (i % 3 !== 0 && i !== vals.length - 1) return;
      ctx.fillText(months[i].slice(2).replace('-', '/'), X(i), H - 8);
    });
  }

  // ---------------- 提示 ----------------
  var tipEl = document.getElementById('tip');
  var tipName = document.getElementById('tipName');
  var tipVal = document.getElementById('tipVal');

  function onHover(i, x, y) {
    if (i < 0) {
      tipEl.classList.remove('show');
      return;
    }
    var d = groups[i];
    if (!d) { tipEl.classList.remove('show'); return; }
    tipName.textContent = d.name;
    tipVal.textContent = fmtMoney(d.income) + ' · ' + fmtInt(d.visits) + ' 人次';
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
    tipEl.classList.add('show');
  }

  function onClickBar(i) {
    openDrill(i);
  }

  // ---------------- 视图按钮 ----------------
  document.getElementById('viewReset').addEventListener('click', function () {
    Scene3D.resetView();
  });
  var autoBtn = document.getElementById('toggleAuto');
  autoBtn.classList.add('on');
  autoBtn.addEventListener('click', function () {
    var v = !Scene3D.isAutoRotate();
    Scene3D.setAutoRotate(v);
    autoBtn.classList.toggle('on', v);
  });

  // ---------------- 时钟 ----------------
  (function clockTick() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    var el = document.getElementById('clock');
    if (el) el.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    setTimeout(clockTick, 1000);
  })();

  // ---------------- 启动 ----------------
  function boot() {
    renderKpi();
    renderRank();
    renderNote();
    initDonut();
    renderMix();
    renderInsurance();
    renderTicks();

    Scene3D.init(document.getElementById('gl'), {
      depts: groups,
      series: series,
      daily: daily.income,
      insurance: insurance,
      onHover: onHover,
      onClick: onClickBar
    });

    goDay(-1);

    // 调试参数：?shot=1&day=400  或  ?shot=1&drill=0
    try {
      var qs = new URLSearchParams(location.search);
      if (qs.has('day')) {
        var di = parseInt(qs.get('day'), 10);
        if (!isNaN(di)) goDay(clamp(di, 0, N_DAYS - 1));
      }
      if (qs.has('drill')) {
        openDrill(clamp(parseInt(qs.get('drill'), 10) || 0, 0, groups.length - 1));
      }
    } catch (e) {}

    setTimeout(function () {
      var ld = document.getElementById('loader');
      ld.classList.add('hide');
      setTimeout(function () { ld.style.display = 'none'; }, 900);
    }, 650);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(boot, 0);
  } else {
    document.addEventListener('DOMContentLoaded', boot);
  }

  // 全局暴露便于调试
  window.__DASH__ = {
    groups: groups, series: series, daily: daily, kpi: kpi,
    goDay: goDay, openDrill: openDrill, play: play, pause: pause
  };

  // ---------------- 自检（?selftest=1） ----------------
  function runSelfTest() {
    var out = [];
    function ok(name, cond, extra) {
      out.push((cond ? 'PASS' : 'FAIL') + ' | ' + name + (extra !== undefined ? ' | ' + extra : ''));
    }

    // 1. 数据完整性
    ok('科室分组数 = 29 (Top28 + 其他)', groups.length === 29, groups.length);
    ok('日序列长度 = 365', daily.dates.length === 365, daily.dates.length);
    ok('矩阵行数 = 29', series.length === 29, series.length);
    var sumInc = groups.reduce(function (a, g) { return a + g.income; }, 0);
    ok('科室收入加和 = 总收入', Math.abs(sumInc - kpi.total.income) < 1, sumInc.toFixed(2));
    var sumDaily = daily.income.reduce(function (a, b) { return a + b; }, 0);
    ok('日收入加和 = 总收入', Math.abs(sumDaily - kpi.total.income) < 1, sumDaily.toFixed(2));
    var s = kpi.structure;
    var sumMix = s.drug + s.material + s.examtest + s.service;
    ok('四类收入加和 = 总收入(舍入容差)', Math.abs(sumMix - kpi.total.income) < 1000, sumMix.toFixed(2));
    ok('门诊+住院 = 总收入', Math.abs((s.mz + s.zy) - kpi.total.income) < 1, (s.mz + s.zy).toFixed(2));

    // 2. 时间轴 seek
    goDay(100);
    ok('时间轴 seek 到第 100 天', document.getElementById('tlDate').textContent === daily.dates[100],
      document.getElementById('tlDate').textContent);
    ok('累计模式日期文案', (goDay(-1), document.getElementById('tlDate').textContent === '全期累计'),
      document.getElementById('tlDate').textContent);

    // 3. 钻取
    openDrill(0);
    var drill = document.getElementById('drill');
    ok('钻取面板打开', drill.classList.contains('show'));
    ok('钻取标题正确', document.getElementById('drillName').textContent === groups[0].name,
      document.getElementById('drillName').textContent);
    ok('钻取 KPI 已填充', document.getElementById('drillKpis').children.length === 4,
      document.getElementById('drillKpis').children.length);

    // 3b. 当日数据行随日期刷新
    var dayEl = document.getElementById('drillDay');
    goDay(100);
    var row1 = dayEl.textContent;
    ok('当日行显示第 100 天', row1.indexOf(daily.dates[100]) >= 0, row1.replace(/\s+/g, ' ').trim());
    goDay(200);
    var row2 = dayEl.textContent;
    ok('切换日期后当日行刷新', row1 !== row2 && row2.indexOf(daily.dates[200]) >= 0,
      row2.replace(/\s+/g, ' ').trim());
    ok('当日行含收入/人次/排名', row2.indexOf('收入') >= 0 && row2.indexOf('人次') >= 0 && row2.indexOf('排名') >= 0);
    goDay(-1);
    ok('累计模式当日行显示提示', dayEl.textContent.indexOf('累计视角') >= 0,
      dayEl.textContent.replace(/\s+/g, ' ').trim());

    document.getElementById('drillClose').click();

    // 4. 悬停提示
    onHover(0, 400, 300);
    ok('悬停提示显示', document.getElementById('tip').classList.contains('show'));
    onHover(-1, 0, 0);
    ok('移出后提示隐藏', !document.getElementById('tip').classList.contains('show'));

    // 5. 排行榜 / 图例渲染
    ok('排行榜 10 条', document.querySelectorAll('#rankList .rank-item').length === 10);
    ok('甜甜圈图例 3 条', document.querySelectorAll('#donutLegend .dl-item').length === 3);
    ok('收入构成 4 条', document.querySelectorAll('#mixList .mix-item').length === 4);
    ok('医保列表 9 条 (Top8+其他)', document.querySelectorAll('#insList .ins-item').length === 9,
      document.querySelectorAll('#insList .ins-item').length);

    // 6. 播放推进
    var before = Scene3D.getDay();
    play();
    setTimeout(function () {
      var after = Scene3D.getDay();
      ok('播放推进日期', after !== null && after !== before, before + ' -> ' + after);
      pause();

      var pre = document.createElement('pre');
      pre.id = 'selftest';
      pre.textContent = out.join('\n');
      pre.style.cssText = 'position:fixed;left:0;bottom:0;z-index:9999;color:#0f0;font:12px monospace;background:rgba(0,0,0,.85);padding:10px;max-height:50vh;overflow:auto;';
      document.body.appendChild(pre);
      console.log('SELFTEST\n' + out.join('\n'));
    }, 500);
  }

  if (/[?&]selftest/.test(location.search)) {
    setTimeout(runSelfTest, 1400);
  }
})();
