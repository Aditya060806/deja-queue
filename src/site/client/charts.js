// Apache ECharts powers the same kind of interactive charts used by EvilCharts.
// Each chart reads the selected campaign's server-rendered evidence, never a synthetic series.
import './echarts.min.js';

const charts = globalThis.echarts;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const palette = getComputedStyle(document.documentElement);
const color = name => palette.getPropertyValue(`--${name}`).trim();
const tones = ['ok', 'bad', 'wait', 'none'];
const graphics = new Map();

function common() {
  return {
    animation: !reducedMotion,
    animationDuration: 450,
    textStyle: { fontFamily: 'Geist Variable, system-ui, sans-serif', color: color('text-2') },
    tooltip: {
      renderMode: 'richText',
      backgroundColor: color('night-2'),
      borderColor: color('line-strong'),
      textStyle: { color: color('text') },
      confine: true
    }
  };
}

function verdictOption(records) {
  const total = records.reduce((sum, record) => sum + record.value, 0);
  return {
    ...common(),
    title: { text: String(total), subtext: 'cases', left: 'center', top: 'center', textStyle: { color: color('text'), fontSize: 29, fontWeight: 600 }, subtextStyle: { color: color('text-3'), fontSize: 12 } },
    tooltip: { ...common().tooltip, trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    series: [{
      type: 'pie', radius: ['63%', '86%'], center: ['50%', '50%'],
      label: { show: false }, emphasis: { scale: false },
      itemStyle: { borderColor: color('night-1'), borderWidth: 3 },
      data: records.map(record => ({ name: record.name, value: record.value, itemStyle: { color: color(tones.includes(record.tone) ? record.tone : 'none') } }))
    }]
  };
}

function slotOption(records) {
  let completed = 0;
  let failed = 0;
  const successes = [];
  const failures = [];
  for (const record of records) {
    if (record.status.toUpperCase() === 'SUCCEEDED') completed++;
    if (record.status.toUpperCase() === 'FAILED') failed++;
    successes.push(completed);
    failures.push(failed);
  }
  const axis = { axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: color('text-3'), fontSize: 10 } };
  return {
    ...common(),
    grid: { left: 32, right: 20, top: 20, bottom: 32 },
    tooltip: { ...common().tooltip, trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: color('line-strong'), type: 'dashed' } } },
    xAxis: { ...axis, type: 'category', boundaryGap: false, data: records.map(r => r.label), axisLabel: { ...axis.axisLabel, interval: 'auto' } },
    yAxis: { ...axis, type: 'value', minInterval: 1, splitNumber: 4, splitLine: { lineStyle: { color: color('line'), type: 'dashed' } } },
    series: [
      { name: 'Succeeded', type: 'line', data: successes, step: 'end', symbol: 'none', lineStyle: { color: color('ok'), width: 2 }, itemStyle: { color: color('ok') }, areaStyle: { color: color('ok'), opacity: .09 } },
      { name: 'Failed', type: 'line', data: failures, step: 'end', symbol: 'none', lineStyle: { color: color('bad'), width: 2 }, itemStyle: { color: color('bad') } }
    ]
  };
}

function mount(element) {
  if (!charts || graphics.has(element)) return;
  const records = JSON.parse(element.dataset.series || '[]');
  if (!records.length) {
    element.hidden = true;
    return;
  }
  element.classList.add('chart-ready');
  const chart = charts.init(element, null, { renderer: 'canvas' });
  chart.setOption(element.dataset.chart === 'verdicts' ? verdictOption(records) : slotOption(records));
  graphics.set(element, chart);
  new ResizeObserver(() => { if (element.clientWidth) chart.resize(); }).observe(element);
}

function showPanelCharts() {
  for (const element of document.querySelectorAll('[data-chart]')) {
    if (element.closest('[hidden]')) continue;
    if (graphics.has(element)) graphics.get(element).resize();
    else mount(element);
  }
}

showPanelCharts();
document.getElementById('campaign')?.addEventListener('change', () => requestAnimationFrame(showPanelCharts));
