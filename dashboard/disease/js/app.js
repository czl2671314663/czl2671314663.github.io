/* ============================================================
   疾病与 DRG 经营分析报表 · 渲染层
   ============================================================ */
(function () {
  'use strict';

  var D = window.REPORT_DATA;
  if (!D) {
    document.body.innerHTML = '<div style="padding:60px;color:#fb7185">缺少数据：请先运行 build_report_data.py</div>';
    return;
  }

  var charts = [];

  // ---------------- 格式化 ----------------
  function moneyParts(v) {
    var a = Math.abs(v);
    if (a >= 1e8) return { n: (v / 1e8).toFixed(2), u: '亿元' };
    if (a >= 1e4) return { n: (v / 1e4).toFixed(0), u: '万元' };
    return { n: Math.round(v).toLocaleString('en-US'), u: '元' };
  }
  function fmtMoney(v) {
    var p = moneyParts(v);
    return p.n + ' ' + p.u;
  }
  function fmtWan(v) { return (v / 1e4).toFixed(0); }
  function fmtInt(v) { return Math.round(v).toLocaleString('en-US'); }
  function fmtPct(v, d) { return v.toFixed(d === undefined ? 1 : d) + '%'; }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---------------- ECharts 基础 ----------------
  var BASE = {
    backgroundColor: 'transparent',
    textStyle: {
      color: '#7d93ad',
      fontFamily: '"Bahnschrift","DIN Alternate","Microsoft YaHei",sans-serif'
    },
    tooltip: {
      backgroundColor: 'rgba(6,14,26,.96)',
      borderColor: 'rgba(56,189,248,.35)',
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: '#d6e6f5', fontSize: 12 },
      extraCssText: 'box-shadow:0 10px 30px rgba(0,0,0,.65);border-radius:8px;'
    },
    animationDuration: 700,
    animationEasing: 'cubicOut'
  };

  var AXIS_X = {
    axisLine: { lineStyle: { color: 'rgba(56,189,248,.2)' } },
    axisTick: { show: false },
    axisLabel: { color: '#7d93ad', fontSize: 10 },
    splitLine: { show: false }
  };
  var AXIS_Y = {
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: '#7d93ad', fontSize: 10 },
    splitLine: { lineStyle: { color: 'rgba(56,189,248,.07)' } }
  };

  var COLORS = {
    drug: '#f472b6', material: '#818cf8', exam: '#22d3ee', service: '#a78bfa', other: '#64748b',
    cyan: '#22d3ee', indigo: '#818cf8', violet: '#a78bfa', amber: '#fbbf24',
    green: '#34d399', red: '#fb7185', pink: '#f472b6', slate: '#64748b'
  };

  function mkChart(id, option) {
    var el = document.getElementById(id);
    if (!el) return null;
    var c = echarts.init(el, null, { renderer: 'canvas' });
    c.setOption(Object.assign({}, BASE, option));
    charts.push(c);
    return c;
  }

  // ---------------- 总览 KPI ----------------
  function renderKpi() {
    var k = D.kpi;
    var months = D.monthly.length;
    var inc = moneyParts(k.income);
    var prof = moneyParts(k.profitHeal);
    var heal = moneyParts(k.heal);
    var items = [
      { label: '住院病例数', n: fmtInt(k.cases), u: '例', foot: months + ' 个月累计' },
      { label: '病种收入', n: inc.n, u: inc.u, foot: '月均 ' + fmtMoney(k.income / months) },
      { label: '例均费用', n: fmtInt(k.avgFee), u: '元', foot: '住院日 ' + k.days.toFixed(1) + ' 天' },
      { label: '加权 CMI', n: k.cmi.toFixed(2), u: '', foot: D.meta.drgs + ' 个 DRG 组' },
      { label: '药占比', n: k.ratio.drug.toFixed(1), u: '%', foot: '耗占比 ' + k.ratio.material.toFixed(1) + '%' },
      { label: '医保盈亏', n: prof.n, u: prof.u, foot: '基金 ' + heal.n + ' ' + heal.u, cls: 'up' }
    ];

    var box = document.getElementById('kpiGrid');
    box.innerHTML = items.map(function (it) {
      return '<div class="kpi">' +
        '<div class="kpi-label">' + it.label + '</div>' +
        '<div class="kpi-value"><b>' + it.n + '</b>' + (it.u ? '<em>' + it.u + '</em>' : '') + '</div>' +
        '<div class="kpi-foot ' + (it.cls || '') + '">' + it.foot + '</div>' +
        '</div>';
    }).join('');

    document.getElementById('hmCases').textContent = fmtInt(k.cases);
    document.getElementById('hmIncome').textContent = fmtMoney(k.income);
    document.getElementById('hmDrg').textContent = D.meta.drgs;
    document.getElementById('hmDept').textContent = D.meta.depts;
    document.getElementById('genTime').textContent = D.meta.generatedAt;
  }

  // ---------------- 五大类总览 ----------------
  function renderMixOverview() {
    var m = D.kpi.mix, r = D.kpi.ratio;
    var sub = document.getElementById('mixSub');
    if (sub) sub.textContent = '22 项明细合计 ' + fmtMoney(D.kpi.incomeMixTotal);
    var data = [
      { name: '药品', value: m.drug, pct: r.drug, color: COLORS.drug },
      { name: '卫生材料', value: m.material, pct: r.material, color: COLORS.material },
      { name: '检查检验', value: m.exam, pct: r.exam, color: COLORS.exam },
      { name: '医疗服务', value: m.service, pct: r.service, color: COLORS.service }
    ];
    mkChart('chartKpiMix', {
      grid: { left: 10, right: 10, top: 42, bottom: 14, containLabel: true },
      xAxis: { type: 'value', max: D.kpi.incomeMixTotal, show: false },
      yAxis: { type: 'category', data: ['收入构成'], show: false },
      series: data.map(function (d, i) {
        return {
          name: d.name, type: 'bar', stack: 'total', barWidth: 34,
          itemStyle: { color: d.color },
          label: {
            show: true, color: '#04101c', fontSize: 11, fontWeight: 600,
            formatter: d.pct > 6 ? d.pct.toFixed(1) + '%' : ''
          },
          data: [d.value]
        };
      }).concat([{
        // 顶部图例
        type: 'custom', renderItem: function () { return { type: 'group', children: [] }; },
        data: []
      }]),
      legend: {
        show: true, top: 6, left: 'center', icon: 'roundRect',
        itemWidth: 10, itemHeight: 10, itemGap: 22,
        textStyle: { color: '#a9c6dd', fontSize: 11 },
        data: data.map(function (d) { return d.name; })
      },
      tooltip: {
        trigger: 'item',
        formatter: function (p) {
          var d = data[p.dataIndex];
          if (!d) return '';
          return d.name + '<br/>金额 ' + fmtMoney(d.value) + '（' + d.pct.toFixed(1) + '%）';
        }
      }
    });
  }

  // ---------------- 科室 ----------------
  function renderDept() {
    var ds = D.depts;
    var avgCmi = D.kpi.cmi;
    var avgFee = D.kpi.avgFee;

    var pts = ds.map(function (d) {
      return [d.avgFee, d.cmi, d.cases, d.name, d.income];
    });
    var topNames = {};
    ds.slice(0, 10).forEach(function (d) { topNames[d.name] = 1; });

    mkChart('chartDeptScatter', {
      grid: { left: 10, right: 24, top: 30, bottom: 34, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value', name: '例均费用（元）', nameLocation: 'middle', nameGap: 24,
        nameTextStyle: { color: '#6b8299', fontSize: 10 },
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(0) + '万'; } }
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'value', name: 'CMI', nameTextStyle: { color: '#6b8299', fontSize: 10 },
        scale: true
      }),
      tooltip: {
        trigger: 'item',
        formatter: function (p) {
          var d = p.value;
          return '<b>' + esc(d[3]) + '</b><br/>例均 ' + fmtInt(d[0]) + ' 元<br/>CMI ' +
            d[1].toFixed(2) + '<br/>病例 ' + fmtInt(d[2]) + '<br/>收入 ' + fmtMoney(d[4]);
        }
      },
      series: [{
        type: 'scatter',
        data: pts,
        symbolSize: function (v) { return Math.max(8, Math.min(30, Math.sqrt(v[2]) * 0.6)); },
        itemStyle: {
          color: new echarts.graphic.RadialGradient(0.5, 0.5, 1, [
            { offset: 0, color: 'rgba(34,211,238,.95)' },
            { offset: 1, color: 'rgba(129,140,248,.55)' }
          ]),
          borderColor: 'rgba(190,245,255,.75)', borderWidth: 1,
          shadowBlur: 10, shadowColor: 'rgba(34,211,238,.45)'
        },
        label: {
          show: true, position: 'right', color: '#a9c6dd', fontSize: 9.5,
          formatter: function (p) { return topNames[p.value[3]] ? p.value[3] : ''; }
        },
        labelLayout: { hideOverlap: true },
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: 'rgba(251,191,36,.42)', type: 'dashed', width: 1 },
          label: { show: false },
          data: [
            { xAxis: avgFee },
            { yAxis: avgCmi }
          ]
        }
      }]
    });

    // 科室收入堆叠（Top 12）
    var top = ds.slice(0, 12);
    var cats = top.map(function (d) { return d.name; });
    var seriesDef = [
      { name: '药品', idx: 0, color: COLORS.drug },
      { name: '卫生材料', idx: 1, color: COLORS.material },
      { name: '检查检验', idx: 2, color: COLORS.exam },
      { name: '医疗服务', idx: 3, color: COLORS.service },
      { name: '其他', idx: 4, color: COLORS.other }
    ];

    mkChart('chartDeptMix', {
      grid: { left: 10, right: 20, top: 40, bottom: 10, containLabel: true },
      legend: {
        top: 6, left: 'center', icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        itemGap: 16, textStyle: { color: '#a9c6dd', fontSize: 10 }
      },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value',
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(0) + '万'; } }
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true, data: cats,
        axisLabel: { color: '#a9c6dd', fontSize: 10 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var s = '<b>' + esc(ps[0].name) + '</b><br/>';
          var tot = 0;
          ps.forEach(function (p) { tot += p.value || 0; });
          ps.forEach(function (p) {
            if (!p.value) return;
            s += p.marker + p.seriesName + ' ' + fmtMoney(p.value) +
              '（' + (p.value / tot * 100).toFixed(1) + '%）<br/>';
          });
          return s + '合计 ' + fmtMoney(tot);
        }
      },
      series: seriesDef.map(function (sd) {
        return {
          name: sd.name, type: 'bar', stack: 'mix', barWidth: 15,
          itemStyle: { color: sd.color },
          data: top.map(function (d) { return d.mix[sd.idx] || 0; })
        };
      })
    });

    // 明细表
    var rows = ds.map(function (d, i) {
      return '<tr>' +
        '<td><span class="rank">' + (i + 1) + '</span>' + esc(d.name) + '</td>' +
        '<td class="num">' + fmtInt(d.cases) + '</td>' +
        '<td class="num">' + fmtMoney(d.income) + '</td>' +
        '<td class="num">' + fmtInt(d.avgFee) + '</td>' +
        '<td class="num">' + d.cmi.toFixed(2) + '</td>' +
        '<td class="num">' + d.days.toFixed(1) + '</td>' +
        '<td class="num">' + d.drugPct.toFixed(1) + '%</td>' +
        '<td class="num">' + d.matPct.toFixed(1) + '%</td>' +
        '<td class="num ' + (d.profitHeal >= 0 ? 'pos' : 'neg') + '">' + fmtMoney(d.profitHeal) + '</td>' +
        '</tr>';
    }).join('');

    document.getElementById('deptTable').innerHTML =
      '<table><thead><tr>' +
      '<th>科室</th><th>病例</th><th>收入</th><th>例均(元)</th><th>CMI</th><th>住院日</th>' +
      '<th>药占比</th><th>耗占比</th><th>医保盈亏</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // ---------------- DRG ----------------
  function renderDrg() {
    var top = D.drgTop.slice(0, 25);
    var cats = top.map(function (d) { return d.name.length > 14 ? d.name.slice(0, 14) + '…' : d.name; });

    mkChart('chartDrgTop', {
      grid: { left: 10, right: 70, top: 16, bottom: 10, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value',
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(0) + '万'; } }
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true, data: cats,
        axisLabel: { color: '#a9c6dd', fontSize: 10 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var d = top[ps[0].dataIndex];
          return '<b>' + esc(d.name) + '</b><br/>DRG ' + d.code +
            '<br/>收入 ' + fmtMoney(d.income) + '<br/>病例 ' + fmtInt(d.cases) +
            '<br/>例均 ' + fmtInt(d.avgFee) + ' 元<br/>CMI ' + d.cmi.toFixed(2);
        }
      },
      series: [{
        type: 'bar', barWidth: 13,
        itemStyle: {
          borderRadius: [0, 4, 4, 0],
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: 'rgba(34,211,238,.35)' },
            { offset: 1, color: 'rgba(129,140,248,.95)' }
          ])
        },
        label: {
          show: true, position: 'right', color: '#9fd3ef', fontSize: 10,
          formatter: function (p) { return fmtMoney(p.value); }
        },
        data: top.map(function (d) { return d.income; })
      }]
    });

    // CMI - 例均散点
    var sc = D.drgScatter;
    mkChart('chartDrgScatter', {
      grid: { left: 10, right: 24, top: 30, bottom: 34, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value', name: 'CMI', nameLocation: 'middle', nameGap: 24,
        nameTextStyle: { color: '#6b8299', fontSize: 10 }, scale: true
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'value', name: '例均费用（元）', nameTextStyle: { color: '#6b8299', fontSize: 10 },
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(0) + '万'; } }
      }),
      tooltip: {
        trigger: 'item',
        formatter: function (p) {
          var d = p.value;
          return '<b>' + esc(d[4]) + '</b><br/>DRG ' + d[3] +
            '<br/>CMI ' + d[0].toFixed(2) + '<br/>例均 ' + fmtInt(d[1]) + ' 元' +
            '<br/>病例 ' + fmtInt(d[2]);
        }
      },
      series: [{
        type: 'scatter',
        data: sc.map(function (x) { return [x.cmi, x.avgFee, x.cases, x.code, x.name]; }),
        symbolSize: function (v) { return Math.max(6, Math.min(26, Math.sqrt(v[2]) * 1.5)); },
        itemStyle: {
          color: 'rgba(129,140,248,.55)',
          borderColor: 'rgba(190,245,255,.35)', borderWidth: .6
        }
      }]
    });

    // 盈亏
    var pf = D.drgProfit.slice().sort(function (a, b) { return a.profitHeal - b.profitHeal; });
    mkChart('chartDrgProfit', {
      grid: { left: 10, right: 80, top: 14, bottom: 10, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value',
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(0) + '万'; } }
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', data: pf.map(function (x) { return x.name.length > 14 ? x.name.slice(0, 14) + '…' : x.name; }),
        axisLabel: { color: '#a9c6dd', fontSize: 9.5 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var d = pf[ps[0].dataIndex];
          return '<b>' + esc(d.name) + '</b><br/>DRG ' + d.code +
            '<br/>医保盈亏 ' + fmtMoney(d.profitHeal) +
            '<br/>病例 ' + fmtInt(d.cases) + '<br/>例均 ' + fmtInt(d.avgFee);
        }
      },
      series: [{
        type: 'bar', barWidth: 12,
        itemStyle: {
          borderRadius: function (p) { return p.value >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4]; },
          color: function (p) { return p.value >= 0 ? 'rgba(52,211,153,.85)' : 'rgba(251,113,133,.85)'; }
        },
        label: {
          show: true, position: 'right', color: '#a9c6dd', fontSize: 9,
          formatter: function (p) { return fmtMoney(p.value); }
        },
        data: pf.map(function (x) { return x.profitHeal; })
      }]
    });
  }

  // ---------------- 跨科室 ----------------
  function renderCross() {
    var box = document.getElementById('crossGrid');
    box.innerHTML = '';
    var pal = ['#22d3ee', '#818cf8', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#60a5fa', '#fb923c'];

    D.crossDept.forEach(function (g, gi) {
      var id = 'crossChart' + gi;
      var el = document.createElement('div');
      el.className = 'cross-card';
      el.innerHTML =
        '<div class="cross-head">' +
          '<span class="cross-code">' + esc(g.code) + '</span>' +
          '<span class="cross-name" title="' + esc(g.name) + '">' + esc(g.name) + '</span>' +
          '<span class="cross-ratio">' + g.ratio.toFixed(1) + '<small>×</small></span>' +
        '</div>' +
        '<div class="cross-chart" id="' + id + '"></div>';
      box.appendChild(el);

      var items = g.items.slice().sort(function (a, b) { return a.avgFee - b.avgFee; });
      mkChart(id, {
        grid: { left: 4, right: 56, top: 6, bottom: 4, containLabel: true },
        xAxis: Object.assign({}, AXIS_X, {
          type: 'value', show: false
        }),
        yAxis: Object.assign({}, AXIS_Y, {
          type: 'category', data: items.map(function (x) { return x.dept; }),
          axisLabel: { color: '#93b3ca', fontSize: 9.5 },
          axisLine: { show: false }
        }),
        tooltip: {
          trigger: 'axis', axisPointer: { type: 'shadow' },
          formatter: function (ps) {
            var it = items[ps[0].dataIndex];
            return '<b>' + esc(it.dept) + '</b><br/>例均 ' + fmtInt(it.avgFee) + ' 元' +
              '<br/>病例 ' + fmtInt(it.cases) +
              '<br/>较最低 ' + ((it.avgFee / g.min - 1) * 100).toFixed(0) + '%';
          }
        },
        series: [{
          type: 'bar', barWidth: 10,
          itemStyle: {
            borderRadius: [0, 3, 3, 0],
            color: function (p) {
              var t = items.length > 1 ? p.dataIndex / (items.length - 1) : 1;
              return t > 0.65 ? 'rgba(251,113,133,.9)' : 'rgba(34,211,238,.75)';
            }
          },
          label: {
            show: true, position: 'right', color: '#9fd3ef', fontSize: 9.5,
            formatter: function (p) { return fmtInt(p.value); }
          },
          data: items.map(function (x) { return x.avgFee; })
        }]
      });
    });
  }

  // ---------------- 收入结构 ----------------
  function renderIncome() {
    var mix = D.incomeMix;
    var maxV = mix[0].value;

    mkChart('chartIncomePie', {
      grid: { left: 10, right: 96, top: 12, bottom: 8, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, { type: 'value', show: false, max: maxV * 1.02 }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true,
        data: mix.map(function (x) { return x.name; }),
        axisLabel: { color: '#a9c6dd', fontSize: 10 },
        axisLine: { show: false }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var x = mix[ps[0].dataIndex];
          return '<b>' + esc(x.name) + '</b><br/>' + fmtMoney(x.value) +
            '<br/>占比 ' + x.pct.toFixed(2) + '%';
        }
      },
      series: [{
        type: 'bar', barWidth: 12,
        itemStyle: {
          borderRadius: [0, 4, 4, 0],
          color: function (p) {
            var t = p.dataIndex / Math.max(1, mix.length - 1);
            return new echarts.graphic.LinearGradient(0, 0, 1, 0, [
              { offset: 0, color: 'rgba(34,211,238,.35)' },
              { offset: 1, color: t < 0.18 ? 'rgba(244,114,182,.95)' : (t < 0.45 ? 'rgba(129,140,248,.9)' : 'rgba(34,211,238,.7)') }
            ]);
          }
        },
        label: {
          show: true, position: 'right', color: '#9fd3ef', fontSize: 9.5,
          formatter: function (p) {
            var x = mix[p.dataIndex];
            return fmtMoney(x.value) + '  ' + x.pct.toFixed(1) + '%';
          }
        },
        data: mix.map(function (x) { return x.value; })
      }]
    });

    // 科室药占比/耗占比
    var ds = D.depts.slice(0, 15);
    mkChart('chartDeptRatio', {
      grid: { left: 10, right: 46, top: 34, bottom: 10, containLabel: true },
      legend: {
        top: 4, left: 'center', icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        itemGap: 18, textStyle: { color: '#a9c6dd', fontSize: 10 }
      },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'value', max: 100,
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: '{value}%' }
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true, data: ds.map(function (d) { return d.name; }),
        axisLabel: { color: '#a9c6dd', fontSize: 9.5 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var s = '<b>' + esc(ps[0].name) + '</b><br/>';
          ps.forEach(function (p) { s += p.marker + p.seriesName + ' ' + p.value.toFixed(1) + '%<br/>'; });
          return s;
        }
      },
      series: [
        {
          name: '药占比', type: 'bar', barWidth: 9, barGap: '30%',
          itemStyle: { color: 'rgba(244,114,182,.85)', borderRadius: [0, 3, 3, 0] },
          data: ds.map(function (d) { return d.drugPct; })
        },
        {
          name: '耗占比', type: 'bar', barWidth: 9,
          itemStyle: { color: 'rgba(129,140,248,.85)', borderRadius: [0, 3, 3, 0] },
          data: ds.map(function (d) { return d.matPct; })
        }
      ]
    });

    // 明细表
    var rows = mix.map(function (x, i) {
      return '<tr><td><span class="rank">' + (i + 1) + '</span>' + esc(x.name) + '</td>' +
        '<td class="num">' + fmtMoney(x.value) + '</td>' +
        '<td class="num">' + x.pct.toFixed(2) + '%</td></tr>';
    }).join('');
    document.getElementById('incomeTable').innerHTML =
      '<table><thead><tr><th>收入项目</th><th>金额</th><th>占比</th></tr></thead><tbody>' +
      rows + '</tbody></table>';
  }

  // ---------------- 医保 ----------------
  function renderInsurance() {
    var ins = D.insurance;
    var total = ins.reduce(function (a, b) { return a + b.income; }, 0);
    var top = ins.slice(0, 6);
    var rest = ins.slice(6);
    var restVal = rest.reduce(function (a, b) { return a + b.income; }, 0);
    var insRows = top.map(function (x) { return { name: x.name, value: x.income }; });
    if (restVal > 0) insRows.push({ name: '其他 ' + rest.length + ' 类', value: restVal });
    var insTotal = insRows.reduce(function (a, b) { return a + b.value; }, 0);
    var insMax = insRows[0].value;

    mkChart('chartInsPie', {
      grid: { left: 10, right: 110, top: 12, bottom: 8, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, { type: 'value', show: false, max: insMax * 1.02 }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true,
        data: insRows.map(function (x) { return x.name; }),
        axisLabel: { color: '#a9c6dd', fontSize: 10 },
        axisLine: { show: false }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var x = insRows[ps[0].dataIndex];
          return '<b>' + esc(x.name) + '</b><br/>' + fmtMoney(x.value) +
            '<br/>占比 ' + (x.value / insTotal * 100).toFixed(1) + '%';
        }
      },
      series: [{
        type: 'bar', barWidth: 14,
        itemStyle: {
          borderRadius: [0, 4, 4, 0],
          color: function (p) {
            var t = p.dataIndex / Math.max(1, insRows.length - 1);
            return new echarts.graphic.LinearGradient(0, 0, 1, 0, [
              { offset: 0, color: 'rgba(34,211,238,.3)' },
              { offset: 1, color: t < 0.5 ? 'rgba(34,211,238,.9)' : 'rgba(129,140,248,.75)' }
            ]);
          }
        },
        label: {
          show: true, position: 'right', color: '#9fd3ef', fontSize: 9.5,
          formatter: function (p) {
            var x = insRows[p.dataIndex];
            return fmtMoney(x.value) + '  ' + (x.value / insTotal * 100).toFixed(1) + '%';
          }
        },
        data: insRows.map(function (x) { return x.value; })
      }]
    });

    var k = D.kpi;
    mkChart('chartInsBar', {
      grid: { left: 10, right: 20, top: 30, bottom: 10, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'category', data: ['医保基金', '医保记账', '医保盈亏']
      }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'value',
        axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e8).toFixed(1) + '亿'; } }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) {
          var p = ps[0];
          return p.name + '<br/>' + fmtMoney(p.value) + ' 元';
        }
      },
      series: [{
        type: 'bar', barWidth: 42,
        itemStyle: {
          borderRadius: [5, 5, 0, 0],
          color: function (p) {
            return ['rgba(34,211,238,.85)', 'rgba(129,140,248,.85)', 'rgba(52,211,153,.85)'][p.dataIndex];
          }
        },
        label: {
          show: true, position: 'top', color: '#b8d8ec', fontSize: 11,
          formatter: function (p) { return fmtMoney(p.value); }
        },
        data: [k.heal, k.costHeal, k.profitHeal]
      }]
    });
  }

  // ---------------- 患者 ----------------
  function renderPatient() {
    var age = D.age;
    mkChart('chartAge', {
      grid: { left: 10, right: 46, top: 34, bottom: 10, containLabel: true },
      legend: {
        top: 4, left: 'center', icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        itemGap: 18, textStyle: { color: '#a9c6dd', fontSize: 10 }
      },
      xAxis: Object.assign({}, AXIS_X, { type: 'category', data: age.map(function (x) { return x.band; }) }),
      yAxis: [
        Object.assign({}, AXIS_Y, {
          type: 'value', name: '病例', nameTextStyle: { color: '#6b8299', fontSize: 9.5 },
          axisLabel: { color: '#7d93ad', fontSize: 10 }
        }),
        Object.assign({}, AXIS_Y, {
          type: 'value', name: '例均(元)', nameTextStyle: { color: '#6b8299', fontSize: 9.5 },
          axisLabel: { color: '#7d93ad', fontSize: 10, formatter: function (v) { return (v / 1e4).toFixed(1) + '万'; } },
          splitLine: { show: false }
        })
      ],
      tooltip: {
        trigger: 'axis',
        formatter: function (ps) {
          var i = ps[0].dataIndex;
          var a = age[i];
          return '<b>' + a.band + ' 岁</b><br/>病例 ' + fmtInt(a.cases) +
            '<br/>例均 ' + fmtInt(a.avgFee) + ' 元<br/>住院 ' + (a.days || 0).toFixed(1) + ' 天';
        }
      },
      series: [
        {
          name: '病例数', type: 'bar', barWidth: 22,
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(34,211,238,.9)' },
              { offset: 1, color: 'rgba(34,211,238,.18)' }
            ])
          },
          data: age.map(function (x) { return x.cases; })
        },
        {
          name: '例均费用', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 6,
          lineStyle: { color: COLORS.amber, width: 2 },
          itemStyle: { color: COLORS.amber },
          data: age.map(function (x) { return x.avgFee; })
        }
      ]
    });

    var zz = D.zzqk;
    var ZZ_NAME = { '1': '本院', '2': '转入', '3': '转出', '4': '死亡', '5': '其他', '9': '未知' };
    mkChart('chartZzqk', {
      grid: { left: 10, right: 50, top: 12, bottom: 8, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, { type: 'value', show: false }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true,
        data: zz.map(function (x) { return ZZ_NAME[x.code] || x.code; }),
        axisLabel: { color: '#a9c6dd', fontSize: 10 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) { return ps[0].name + '：' + fmtInt(ps[0].value) + ' 例'; }
      },
      series: [{
        type: 'bar', barWidth: 12,
        itemStyle: {
          borderRadius: [0, 4, 4, 0],
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: 'rgba(34,211,238,.3)' },
            { offset: 1, color: 'rgba(34,211,238,.95)' }
          ])
        },
        label: {
          show: true, position: 'right', color: '#9fd3ef', fontSize: 9.5,
          formatter: function (p) { return fmtInt(p.value); }
        },
        data: zz.map(function (x) { return x.cases; })
      }]
    });

    var rg = D.region;
    mkChart('chartRegion', {
      grid: { left: 10, right: 50, top: 12, bottom: 8, containLabel: true },
      xAxis: Object.assign({}, AXIS_X, { type: 'value', show: false }),
      yAxis: Object.assign({}, AXIS_Y, {
        type: 'category', inverse: true, data: rg.map(function (x) { return x.name; }),
        axisLabel: { color: '#a9c6dd', fontSize: 10 }
      }),
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function (ps) { return ps[0].name + '：' + fmtInt(ps[0].value) + ' 例'; }
      },
      series: [{
        type: 'bar', barWidth: 11,
        itemStyle: {
          borderRadius: [0, 4, 4, 0],
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: 'rgba(129,140,248,.3)' },
            { offset: 1, color: 'rgba(129,140,248,.95)' }
          ])
        },
        label: {
          show: true, position: 'right', color: '#a9c6dd', fontSize: 9,
          formatter: function (p) { return fmtInt(p.value); }
        },
        data: rg.map(function (x) { return x.cases; })
      }]
    });
  }

  // ---------------- 医生 ----------------
  function renderDoctor() {
    var ds = D.doctors;
    var rows = ds.map(function (d, i) {
      return '<tr>' +
        '<td><span class="rank">' + (i + 1) + '</span>' + esc(d.name) + '</td>' +
        '<td class="num">' + fmtInt(d.cases) + '</td>' +
        '<td class="num">' + fmtMoney(d.income) + '</td>' +
        '<td class="num">' + fmtInt(d.avgFee) + '</td>' +
        '<td class="num">' + d.cmi.toFixed(2) + '</td>' +
        '</tr>';
    }).join('');
    document.getElementById('doctorTable').innerHTML =
      '<table><thead><tr><th>管床医生</th><th>病例</th><th>收入</th><th>例均(元)</th><th>CMI</th></tr></thead><tbody>' +
      rows + '</tbody></table>';
  }

  // ---------------- 趋势 ----------------
  function renderTrend() {
    var m = D.monthly;
    mkChart('chartTrend', {
      grid: { left: 10, right: 56, top: 40, bottom: 30, containLabel: true },
      legend: {
        top: 6, left: 'center', icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        itemGap: 20, textStyle: { color: '#a9c6dd', fontSize: 10.5 }
      },
      xAxis: Object.assign({}, AXIS_X, {
        type: 'category', data: m.map(function (x) { return x.ym; }),
        axisLabel: { color: '#7d93ad', fontSize: 9.5, rotate: 40 }
      }),
      yAxis: [
        Object.assign({}, AXIS_Y, {
          type: 'value', name: '病例', nameTextStyle: { color: '#6b8299', fontSize: 9.5 },
          axisLabel: { color: '#7d93ad', fontSize: 9.5 }
        }),
        Object.assign({}, AXIS_Y, {
          type: 'value', name: '收入(万)', nameTextStyle: { color: '#6b8299', fontSize: 9.5 },
          axisLabel: { color: '#7d93ad', fontSize: 9.5, formatter: function (v) { return (v / 1e4) | 0; } },
          splitLine: { show: false }
        })
      ],
      tooltip: {
        trigger: 'axis',
        formatter: function (ps) {
          var i = ps[0].dataIndex;
          var a = m[i];
          return '<b>' + a.ym + '</b><br/>病例 ' + fmtInt(a.cases) +
            '<br/>收入 ' + fmtMoney(a.income) +
            '<br/>例均 ' + fmtInt(a.avgFee) + ' 元' +
            '<br/>CMI ' + a.cmi.toFixed(2) + '<br/>住院 ' + a.days.toFixed(1) + ' 天';
        }
      },
      series: [
        {
          name: '病例数', type: 'bar', barWidth: '34%',
          itemStyle: {
            borderRadius: [3, 3, 0, 0],
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(34,211,238,.75)' },
              { offset: 1, color: 'rgba(34,211,238,.10)' }
            ])
          },
          data: m.map(function (x) { return x.cases; })
        },
        {
          name: '收入', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 5,
          lineStyle: { color: COLORS.indigo, width: 2 },
          itemStyle: { color: COLORS.indigo },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(129,140,248,.25)' },
              { offset: 1, color: 'rgba(129,140,248,0)' }
            ])
          },
          data: m.map(function (x) { return x.income; })
        },
        {
          name: '例均费用', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 5,
          lineStyle: { color: COLORS.amber, width: 1.6, type: 'dashed' },
          itemStyle: { color: COLORS.amber },
          data: m.map(function (x) { return x.avgFee; })
        }
      ]
    });
  }

  // ---------------- 说明 ----------------
  function renderNotes() {
    var notes = [
      { t: '区间', v: '2025-01-02 ~ 2026-08-31（20 个月），已剔除 2026-09 仅 1 例的不完整数据。' },
      { t: '口径', v: 'KPI、科室、DRG、月度均用 <code>INCOME_AMT</code>（LVL1 口径，合计 4.59 亿）；「收入结构」页用 LVL2 的 22 项明细（合计 4.65 亿）。两者相差 611 万（1.3%），是源数据本身不闭合所致，非计算错误。', warn: true },
      { t: '口径', v: '盈亏用医保口径 <code>PROFIT_HEAL = INCOME_HEAL - COST_HEAL</code>，非真实成本毛利（<code>COST_AMT</code> 为空）。' },
      { t: '病例', v: 'LVL1 汇总 <code>NUM_DISEASE</code> 合计 23,503；LVL3 病例级 21,925 例（差 1,578 例为未入 DRG 组）。' },
      { t: '风险', v: '2026-07/08 收入异常偏高（8 月例均 5.9 万，为其他月份 2–3 倍），疑为高值病例集中或补录，趋势分析时建议单独标注。', warn: true },
      { t: '风险', v: '<code>COST_AMT</code>、<code>PROFIT_AMT</code>、<code>DIP_GRP_CODE</code>、<code>SQZYR</code>、<code>ACTUAL_SCORE</code>、<code>OPERATE_FLG</code> 全为空，相关分析（真实成本、DIP 分值、术前住院日、手术分组）无法开展。', warn: true },
      { t: '风险', v: '<code>REIM_RATIO</code>（实际报销比例）取值 0–11.73%，疑似少乘 100，本报表未使用。', warn: true },
      { t: '风险', v: 'DRG <code>XR21</code>/<code>XR23</code>（神经骨骼肌肉康复）RW = 0.00，与 CMI 5.62 矛盾，做 RW 加权时需剔除。', warn: true },
      { t: '患者', v: '年龄缺失 22.5%（4,949 例）；省份缺失 28%。性别未做分析——脱敏后的身份证第 17 位已随机化，无法还原真实性别。' },
      { t: '医生', v: '姓名已脱敏（伪名），仅保留编码与病例关联，可用于相对排名，不能对应真实人员。' }
    ];
    document.getElementById('notesBox').innerHTML = notes.map(function (n) {
      return '<div class="nt ' + (n.warn ? 'warn' : '') + '"><b>' + n.t + '</b><span>' + n.v + '</span></div>';
    }).join('');
  }

  // ---------------- 导航 ----------------
  function initNav() {
    var links = Array.prototype.slice.call(document.querySelectorAll('#nav a'));
    var secs = links.map(function (a) {
      return document.querySelector(a.getAttribute('href'));
    });

    function onScroll() {
      var y = window.scrollY + 120;
      var idx = 0;
      for (var i = 0; i < secs.length; i++) {
        if (secs[i] && secs[i].offsetTop <= y) idx = i;
      }
      links.forEach(function (a, i) { a.classList.toggle('active', i === idx); });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------------- 启动 ----------------
  function boot() {
    renderKpi();
    renderMixOverview();
    renderDept();
    renderDrg();
    renderCross();
    renderIncome();
    renderInsurance();
    renderPatient();
    renderDoctor();
    renderTrend();
    renderNotes();
    initNav();

    var timer = null;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        charts.forEach(function (c) { try { c.resize(); } catch (e) {} });
      }, 160);
    });

    // 调试参数：?scroll=2600 直接定位到指定滚动位置（截图/自动化用）
    var m = /[?&]scroll=(\d+)/.exec(location.search);
    if (m) {
      setTimeout(function () {
        document.documentElement.style.scrollBehavior = 'auto';
        document.title = 'H=' + document.documentElement.scrollHeight;
        window.scrollTo(0, parseInt(m[1], 10));
      }, 350);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.__REPORT__ = { charts: charts, data: D };
})();
