import type { DisplayConfig, FrameConfig, GoSignal, WaveEdge } from './goa-timing'

/**
 * 独立 HTML 导出：把当前时序图打包成单个自包含文件。
 * 文件内嵌帧数据、信号波形与展示设置，复刻右侧预览图的全部交互
 * （缩放 / 平移 / 适应宽度 / 分段控制 / 边沿标注 / 光标测量 / PNG / PDF），
 * 但不提供任何参数编辑入口。离线双击即可使用。
 */

export interface StandaloneLane {
  name: string
  color: string
  kind: string
  startLevel: boolean
  edges: WaveEdge[]
}

export interface StandalonePayload {
  frame: FrameConfig
  display: DisplayConfig
  hWidth: number
  showEdgeAnnotations: boolean
  lanes: StandaloneLane[]
  issues: Array<{ signalName: string; message: string }>
  /** 导出文件名，用于查看器内备注当前打开的文件 */
  fileName: string
}

/** 校验生成环境：算法源文件由构建期内联，此处仅提供类型占位（真实实现见下方脚本字符串） */
export function buildStandaloneHtml(payload: StandalonePayload): string {
  const data = JSON.stringify(payload).replace(/</g, '\\u003c')
  // 用函数形式替换，避免数据中的 $& / $' 等被当作替换模式解析
  const script = STANDALONE_SCRIPT.replace('__GOA_DATA__', () => data)
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>GOA 时序图 · 独立查看器</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; padding: 18px; background: #0b1421; color: #dbe5f5; font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
h1 { margin: 0 0 4px; font-size: 17px; font-weight: 600; }
.file-note { margin-left: 8px; color: #71839d; font-size: 12px; font-weight: 400; }
.meta { margin: 0 0 14px; color: #71839d; font-size: 12px; }
.panel { padding: 14px; margin-bottom: 12px; border: 1px solid #24344b; border-radius: 10px; background: rgba(18, 31, 50, .72); }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
button { padding: 7px 12px; border: 1px solid #2a3b54; border-radius: 7px; color: #dbe5f5; background: #16243a; cursor: pointer; font-size: 12px; }
button:hover { border-color: #6ee7d2; }
button.active { border-color: #6ee7d2; color: #6ee7d2; background: rgba(110, 231, 210, .12); }
button.primary { border-color: #6ee7d2; color: #0d1929; background: #6ee7d2; font-weight: 600; }
.display-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: #98a8bf; font-size: 12px; }
.display-row + .display-row { margin-top: 8px; }
.display-row strong { flex: 0 0 58px; font-size: 12px; font-weight: 500; }
.display-row input { width: 56px; padding: 5px 6px; border: 1px solid #2a3b54; border-radius: 5px; outline: 0; color: #dbe5f5; background: #0d1929; font-size: 11px; }
.display-row input:focus { border-color: #6ee7d2; }
.hint { margin: 10px 0 0; color: #71839d; font-size: 11px; line-height: 1.6; }
.zoom-level { margin-left: 6px; color: #71839d; font-size: 11px; }
.export-group { display: flex; align-items: center; gap: 8px; margin-left: auto; padding-left: 14px; }
.export-label { color: #71839d; font-size: 11px; }
.measure-panel { padding: 9px 12px; margin-bottom: 12px; border: 1px solid #2a3b54; border-radius: 7px; background: rgba(13, 25, 41, .55); color: #71839d; font-size: 11px; line-height: 1.6; }
.measure-panel.active { border-color: rgba(110, 231, 210, .4); background: rgba(110, 231, 210, .05); }
.measure-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; padding-bottom: 9px; border-bottom: 1px solid rgba(42, 59, 84, .8); }
.measure-toolbar button { padding: 5px 10px; font-size: 11px; }
.measure-tip { flex: 1 1 240px; }
.measure-rows { display: flex; flex-direction: column; gap: 5px; }
.measure-row { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 10px; align-items: baseline; }
.measure-row > span { color: #8191aa; }
.measure-row > strong { color: #c8d7ea; font-family: Consolas, monospace; font-size: 11px; font-weight: 500; }
.measure-row.emphasis > span, .measure-row.emphasis > strong { color: #6ee7d2; }
.measure-row.emphasis > strong { font-size: 13px; }
.chart-wrap { overflow-x: auto; overflow-y: hidden; border: 1px solid #2a3b54; border-radius: 7px; background: #0d1929; cursor: grab; user-select: none; touch-action: pan-x; }
.chart-wrap.measuring { cursor: crosshair; }
.chart-wrap.dragging { cursor: grabbing; }
.chart-wrap svg { display: block; max-width: none; }
.issues { margin-top: 12px; padding: 12px; border: 1px solid rgba(242, 200, 121, .45); border-radius: 7px; background: rgba(242, 200, 121, .07); color: #c8b98a; font-size: 11px; }
.issues strong { display: block; margin-bottom: 8px; color: #f2c879; }
.lane-color-pick { cursor: pointer; }
.lane-color-pick:hover { stroke: #6ee7d2; stroke-width: 2; }
.color-popover { position: fixed; z-index: 1000; padding: 11px 12px; border: 1px solid #35496a; border-radius: 9px; background: #17253c; box-shadow: 0 10px 30px rgba(0, 0, 0, .5); color: #98a8bf; font-size: 11px; }
.color-popover[hidden] { display: none; }
.color-popover .cp-title { margin-bottom: 6px; }
.color-popover .cp-matrix { display: flex; gap: 3px; margin-bottom: 10px; }
.color-popover .cp-col { display: flex; flex-direction: column; gap: 3px; }
.color-popover .cp-swatch { width: 18px; height: 18px; padding: 0; border: 1px solid rgba(255, 255, 255, .22); border-radius: 4px; outline: 0; cursor: pointer; }
.color-popover .cp-swatch:hover, .color-popover .cp-swatch:focus-visible { box-shadow: 0 0 0 2px #6ee7d2; }
.color-popover .cp-custom { display: flex; align-items: center; gap: 8px; }
.color-popover input[type="color"] { width: 38px; height: 24px; padding: 0; border: 1px solid #2a3b54; border-radius: 4px; background: transparent; cursor: pointer; }
@media print {
  body { padding: 0; background: #fff; }
  .no-print { display: none !important; }
  .chart-wrap { border: 0; overflow: visible; }
  @page { size: A4 landscape; margin: 8mm; }
}
</style>
</head>
<body>
<h1 class="no-print">GOA 时序图 · 独立查看器<span class="file-note" id="fileNameNote"></span></h1>
<p class="meta" id="metaLine"></p>
<div class="color-popover no-print" id="colorPopover" hidden></div>
<div class="panel no-print" id="displayBar"></div>
<div class="panel no-print">
  <div class="row" id="viewBar"></div>
</div>
<div class="measure-panel no-print" id="measurePanel"></div>
<div class="chart-wrap" id="chartWrap"></div>
<div class="issues" id="issues" hidden></div>
<script>
${script}
</script>
</body>
</html>`
}

/**
 * 独立查看器的脚本源码。所有算法均为纯函数实现，与工具内算法保持一致。
 * 数据通过 __GOA_DATA__ 占位符在生成时注入。
 */
const STANDALONE_SCRIPT = `(function () {
'use strict';
var DATA = __GOA_DATA__;
var frame = DATA.frame, display = DATA.display;
// 导出数据里的 lane 为扁平结构，这里统一成带 wave 子对象的形态，供下方算法复用
var lanes = DATA.lanes.map(function (l) { return { name: l.name, color: l.color, kind: l.kind, wave: { startLevel: l.startLevel, edges: l.edges } }; });
var hWidth = DATA.hWidth, showEdgeAnnotations = DATA.showEdgeAnnotations;
var padL = 96, padR = 24, bandTop = 22, bandH = 24, labelBandH = 20;
var waveTop = bandTop + bandH + labelBandH, laneH = 34, axisH = 62;
var MIN_H_WIDTH = 6, MAX_H_WIDTH = 220, LABEL_THRESHOLD = 40;
var regions = [
  { key: 'vbp', label: 'VBP', color: '#6ee7d2' },
  { key: 'active', label: 'Vactive', color: '#8bb8ff' },
  { key: 'vfp', label: 'VFP', color: '#f2c879' }
];
var fills = { vbp: 'rgba(110, 231, 210, 0.06)', active: 'rgba(139, 184, 255, 0.09)', vfp: 'rgba(242, 200, 121, 0.07)' };
function tint(hex, ratio) {
  var v = hex.replace('#', '');
  var m = function (off) { return Math.round(parseInt(v.slice(off, off + 2), 16) * (1 - ratio) + 255 * ratio).toString(16).padStart(2, '0'); };
  return '#' + m(0) + m(2) + m(4);
}
var THEME_COLOR_GROUPS = [
  ['蓝色', '#1F6FC4'], ['橙色', '#D9772B'], ['灰色', '#6E7C8C'], ['金色', '#C8A028'],
  ['深蓝', '#2E6E9E'], ['绿色', '#3A9E73'], ['紫色', '#8159B8'], ['红色', '#C0504D'],
].map(function (item) {
  return { name: item[0], swatches: [
    { label: item[0], color: item[1] },
    { label: item[0] + '·淡色20%', color: tint(item[1], 0.2) },
    { label: item[0] + '·淡色40%', color: tint(item[1], 0.4) },
    { label: item[0] + '·淡色60%', color: tint(item[1], 0.6) },
    { label: item[0] + '·淡色80%', color: tint(item[1], 0.8) },
  ] };
});
var colorPopover = document.getElementById('colorPopover');
var popoverLane = -1;
var wrap = document.getElementById('chartWrap');
var displayBar = document.getElementById('displayBar');
var viewBar = document.getElementById('viewBar');
var measurePanel = document.getElementById('measurePanel');
var issuesEl = document.getElementById('issues');
function nz(v) { var x = Number(v); return isFinite(x) ? x : 0; }
function totalLines(cfg) { return Math.max(1, Math.round(nz(cfg.vbp) + nz(cfg.resV) + nz(cfg.vfp))); }
function lineTimeUs(cfg) { var r = nz(cfg.refreshRate); return r > 0 ? 1e6 / (r * totalLines(cfg)) : 0; }
function frameTimeUs(cfg) { var r = nz(cfg.refreshRate); return r > 0 ? 1e6 / r : 0; }
function levelAt(wave, t) {
  var lo = 0, hi = wave.edges.length;
  while (lo < hi) { var mid = (lo + hi) >> 1; if (wave.edges[mid].timeUs <= t) lo = mid + 1; else hi = mid; }
  return lo > 0 ? wave.edges[lo - 1].toHigh : wave.startLevel;
}
function edgesBetween(wave, t0, t1) {
  var lo = 0, hi = wave.edges.length;
  while (lo < hi) { var mid = (lo + hi) >> 1; if (wave.edges[mid].timeUs <= t0) lo = mid + 1; else hi = mid; }
  var out = [];
  for (var i = lo; i < wave.edges.length && wave.edges[i].timeUs < t1; i++) out.push(wave.edges[i]);
  return out;
}
function hsyncBounds(t, hUs) {
  if (!(hUs > 0)) return { h: 0, leftUs: 0, rightUs: 0 };
  var h = Math.floor(t / hUs + 1e-9);
  return { h: h, leftUs: h * hUs, rightUs: (h + 1) * hUs };
}
function nextOppositeEdge(wave, t, toHigh) {
  for (var i = 0; i < wave.edges.length; i++) {
    var e = wave.edges[i];
    if (e.timeUs > t + 1e-9 && e.toHigh === !toHigh) return e;
  }
  return null;
}
function buildColumns(cfg, display) {
  var vbp = Math.max(0, Math.round(nz(cfg.vbp)));
  var active = Math.max(1, Math.round(nz(cfg.resV)));
  var vfp = Math.max(0, Math.round(nz(cfg.vfp)));
  var defs = [
    { key: 'vbp', startH: 0, count: vbp, setting: display.vbp },
    { key: 'active', startH: vbp, count: active, setting: display.active },
    { key: 'vfp', startH: vbp + active, count: vfp, setting: display.vfp }
  ];
  var cols = [];
  var labelFor = function (key, index) { return key === 'active' ? 'Row ' + index : 'blank ' + index; };
  var pushH = function (region, index) {
    cols.push({ key: cols.length, type: 'h', region: region.key, h: region.startH + index - 1, regionIndex: index, label: labelFor(region.key, index) });
  };
  var pushGap = function (region, fromIndex, count) {
    cols.push({ key: cols.length, type: 'gap', region: region.key, omitted: count, gapStartH: region.startH + fromIndex - 1 });
  };
  defs.forEach(function (region) {
    if (region.count <= 0) return;
    var headStart = Math.max(1, Math.min(region.count, Math.round(nz(region.setting.headStart)) || 1));
    var headCount = Math.max(0, Math.min(60, Math.round(nz(region.setting.headCount))));
    var tailCount = Math.max(0, Math.min(60, Math.round(nz(region.setting.tailCount))));
    var visible = [];
    for (var i = headStart; i <= Math.min(region.count, headStart + headCount - 1); i++) visible.push(i);
    var desiredTail = Math.max(0, Math.min(tailCount, region.count));
    var tailStart = region.count - desiredTail + 1;
    if (visible.length > 0 && tailStart <= visible[visible.length - 1]) tailStart = visible[visible.length - 1] + 1;
    for (var j = tailStart; j <= region.count; j++) visible.push(j);
    if (visible.length === 0) visible.push(1);
    if (visible[0] > 1) pushGap(region, 1, visible[0] - 1);
    visible.forEach(function (index, position) {
      if (position > 0 && index - visible[position - 1] > 1) pushGap(region, visible[position - 1] + 1, index - visible[position - 1] - 1);
      pushH(region, index);
    });
  });
  return cols;
}
var S = {};
function recompute() {
  var hUs = lineTimeUs(frame), frameUs = frameTimeUs(frame);
  S.hUs = hUs; S.frameUs = frameUs; S.frameMs = frameUs / 1000; S.totalH = totalLines(frame);
  S.gapWidth = Math.max(26, Math.min(70, hWidth * 0.9));
  S.showLabels = hWidth >= LABEL_THRESHOLD;
  var x = padL;
  S.positioned = buildColumns(frame, display).map(function (col) {
    var w = col.type === 'h' ? hWidth : S.gapWidth;
    var item = { key: col.key, type: col.type, region: col.region, h: col.h, regionIndex: col.regionIndex, label: col.label, omitted: col.omitted, gapStartH: col.gapStartH, x: x, w: w };
    x += w;
    return item;
  });
  S.hColumns = S.positioned.filter(function (c) { return c.type === 'h'; });
  S.gapColumns = S.positioned.filter(function (c) { return c.type === 'gap'; });
  S.chartWidth = padL + S.positioned.reduce(function (sum, c) { return sum + c.w; }, 0) + padR;
  S.lanesBottom = waveTop + lanes.length * laneH;
  S.chartHeight = S.lanesBottom + axisH;
  S.bands = regions.map(function (region) {
    var cols = S.positioned.filter(function (c) { return c.region === region.key; });
    if (!cols.length) return null;
    var first = cols[0], last = cols[cols.length - 1];
    var count = region.key === 'active' ? Math.round(nz(frame.resV)) : region.key === 'vbp' ? Math.round(nz(frame.vbp)) : Math.round(nz(frame.vfp));
    return { key: region.key, color: region.color, x: first.x, w: last.x + last.w - first.x, label: region.label + '（' + count + 'H）', fill: fills[region.key] };
  }).filter(Boolean);
  var activeCol = S.positioned.find(function (c) { return c.region === 'active'; });
  S.activeBoundary = activeCol ? activeCol.x : null;
  var step = S.showLabels ? 1 : Math.max(1, Math.ceil(58 / hWidth));
  S.ticks = S.hColumns.filter(function (_, i) { return i % step === 0 || i === S.hColumns.length - 1; }).map(function (col) {
    return { x: col.x + col.w / 2, text: (((col.h || 0) * hUs) / 1000).toFixed(4) };
  });
  var hsyncMap = {};
  function put(line) { var key = Math.round(line.timeUs * 1000); if (!hsyncMap[key]) hsyncMap[key] = line; }
  S.positioned.forEach(function (col) {
    var startH = col.type === 'h' ? (col.h || 0) : (col.gapStartH || 0);
    var spanH = col.type === 'h' ? 1 : (col.omitted || 0);
    put({ x: col.x, h: startH, timeUs: startH * hUs });
    put({ x: col.x + col.w, h: startH + spanH, timeUs: (startH + spanH) * hUs });
  });
  S.hsyncLines = Object.keys(hsyncMap).map(function (k) { return hsyncMap[k]; }).sort(function (a, b) { return a.x - b.x; });
  S.visibleEdges = [];
  lanes.forEach(function (lane, laneIndex) {
    lane.wave.edges.forEach(function (edge) {
      var loc = locateTime(edge.timeUs);
      if (!loc || loc.column.type !== 'h') return;
      S.visibleEdges.push({ timeUs: edge.timeUs, x: loc.x, toHigh: edge.toHigh, signalName: lane.name, laneIndex: laneIndex, color: lane.color, yTop: laneTop(laneIndex), yBottom: laneTop(laneIndex) + laneH });
    });
  });
  S.annotations = [];
  if (showEdgeAnnotations && S.showLabels) {
    lanes.forEach(function (lane, laneIndex) {
      var periodic = lane.kind === 'clk' || lane.kind === 'estv';
      var candidates = periodic ? lane.wave.edges.slice(0, 2) : lane.wave.edges;
      var lastX = -Infinity;
      candidates.forEach(function (edge) {
        var loc = locateTime(edge.timeUs);
        if (!loc || loc.column.type !== 'h') return;
        var bounds = hsyncBounds(edge.timeUs, hUs);
        if (loc.x - lastX < 34) return;
        lastX = loc.x;
        S.annotations.push({ x: loc.x, y: laneTop(laneIndex) + 4, text: 'H' + bounds.h + '+' + (edge.timeUs - bounds.leftUs).toFixed(2), color: lane.color });
      });
    });
  }
  updateMeasureVisuals();
}
function laneTop(index) { return waveTop + index * laneH; }
function yFor(index, high) { return high ? laneTop(index) + 7 : laneTop(index) + laneH - 9; }
function columnSpan(col) {
  var startH = col.type === 'h' ? (col.h || 0) : (col.gapStartH || 0);
  var spanH = col.type === 'h' ? 1 : (col.omitted || 0);
  return { t0: startH * S.hUs, t1: (startH + spanH) * S.hUs };
}
function locateTime(t) {
  for (var i = 0; i < S.positioned.length; i++) {
    var col = S.positioned[i], span = columnSpan(col);
    if (t >= span.t0 - 1e-6 && t <= span.t1 + 1e-6) {
      var clamped = Math.max(span.t0, Math.min(span.t1, t));
      var ratio = span.t1 > span.t0 ? (clamped - span.t0) / (span.t1 - span.t0) : 0;
      return { column: col, x: col.x + ratio * col.w, t0: span.t0, t1: span.t1 };
    }
  }
  return null;
}
function xForTime(t) { var loc = locateTime(t); return loc ? loc.x : null; }
function laneSolidPath(lane, index) {
  var d = '';
  S.hColumns.forEach(function (col) {
    var t0 = (col.h || 0) * S.hUs, t1 = t0 + S.hUs;
    var level = levelAt(lane.wave, t0);
    d += ' M ' + col.x.toFixed(2) + ' ' + yFor(index, level).toFixed(2);
    edgesBetween(lane.wave, t0, t1 + 1e-6).forEach(function (edge) {
      var t = Math.min(Math.max(edge.timeUs, t0), t1);
      var ex = col.x + ((t - t0) / S.hUs) * col.w;
      d += ' L ' + ex.toFixed(2) + ' ' + yFor(index, level).toFixed(2) + ' L ' + ex.toFixed(2) + ' ' + yFor(index, !level).toFixed(2);
      level = !level;
    });
    d += ' L ' + (col.x + col.w).toFixed(2) + ' ' + yFor(index, level).toFixed(2);
  });
  return d;
}
function laneGapPath(lane, index) {
  var d = '';
  S.gapColumns.forEach(function (col) {
    var level = levelAt(lane.wave, (col.gapStartH || 0) * S.hUs);
    d += ' M ' + col.x.toFixed(2) + ' ' + yFor(index, level).toFixed(2) + ' L ' + (col.x + col.w).toFixed(2) + ' ' + yFor(index, level).toFixed(2);
  });
  return d;
}
function laneEdgePoints(lane, index) {
  var pts = [];
  S.hColumns.forEach(function (col) {
    var t0 = (col.h || 0) * S.hUs, t1 = t0 + S.hUs;
    edgesBetween(lane.wave, t0, t1 + 1e-6).forEach(function (edge) {
      var t = Math.min(Math.max(edge.timeUs, t0), t1);
      pts.push({ x: col.x + ((t - t0) / S.hUs) * col.w, y: yFor(index, edge.toHigh) });
    });
  });
  return pts;
}
/* 测量 */
var measureOn = false, cursorA = null, cursorB = null, hoverAnchor = null;
function snapRadius() { return Math.min(11, Math.max(3, hWidth * 0.25)); }
function makeHsyncAnchor(t, h) { return { kind: 'hsync', timeUs: t, h: h, label: 'Hsync H ' + h, color: '#6ee7d2' }; }
function makeEdgeAnchor(e) { return { kind: e.toHigh ? 'rising' : 'falling', timeUs: e.timeUs, label: e.signalName + ' ' + (e.toHigh ? '上升沿' : '下降沿'), signalName: e.signalName, laneIndex: e.laneIndex, color: e.color }; }
function findSnap(px, py) {
  var radius = snapRadius(), best = null;
  S.visibleEdges.forEach(function (edge) {
    var d = Math.abs(px - edge.x);
    if (d > radius || py < edge.yTop - 6 || py > edge.yBottom + 6) return;
    if (!best || d < best.d) best = { d: d, anchor: makeEdgeAnchor(edge) };
  });
  S.hsyncLines.forEach(function (line) {
    var d = Math.abs(px - line.x);
    if (d > radius) return;
    if (!best || d < best.d) best = { d: d, anchor: makeHsyncAnchor(line.timeUs, line.h) };
  });
  return best ? best.anchor : null;
}
function labelForH(h) {
  if (h >= S.totalH) return '帧尾';
  var col = S.hColumns.find(function (c) { return (c.h || -1) === h; });
  return col ? col.label : '';
}
function anchorText(a) {
  var abs = a.timeUs.toFixed(3) + ' us · ' + (a.timeUs / 1000).toFixed(4) + ' ms';
  if (a.kind === 'hsync') {
    var name = labelForH(a.h || 0);
    return 'Hsync 虚线 H ' + a.h + (name ? '（' + name + ' 起点）' : '') + ' · ' + abs;
  }
  var bounds = hsyncBounds(a.timeUs, S.hUs), name2 = labelForH(bounds.h);
  return a.label + ' · H ' + bounds.h + (name2 ? '（' + name2 + '）' : '') + ' +' + (a.timeUs - bounds.leftUs).toFixed(3) + ' us · ' + abs;
}
function pairedEdgeUs(a) {
  if (a.kind === 'hsync' || a.laneIndex === undefined) return null;
  var lane = lanes[a.laneIndex];
  if (!lane) return null;
  var next = nextOppositeEdge(lane.wave, a.timeUs, a.kind === 'rising');
  return next ? next.timeUs - a.timeUs : null;
}
function deltaLabel(a, b, delta) {
  var first = a.timeUs <= b.timeUs ? a : b, second = a.timeUs <= b.timeUs ? b : a;
  if (first.kind === 'hsync' && second.kind === 'hsync') {
    return S.hUs > 0 && Math.abs(delta / S.hUs - 1) < 1e-6 ? '1H 时间（相邻 Hsync 虚线）' : 'Hsync 虚线间距';
  }
  if (first.kind !== 'hsync' && second.kind !== 'hsync') {
    if (first.kind === 'rising' && second.kind === 'falling') return '上升沿 → 下降沿（脉宽）';
    if (first.kind === 'falling' && second.kind === 'rising') return '下降沿 → 上升沿（间隔）';
    return '边沿间距';
  }
  return '边沿 ↔ Hsync 虚线（H 内偏移）';
}
function measureRows() {
  var rows = [];
  if (!cursorA) {
    rows.push({ label: '操作提示', value: '放大预览图后，点上升 / 下降沿 = 读脉宽 + 到左右 Hsync 虚线的距离；点 Hsync 虚线 = 定标尺；再点一次 = 两点时间差' });
    return rows;
  }
  var pushEdge = function (a, tag) {
    var bounds = hsyncBounds(a.timeUs, S.hUs);
    rows.push({ label: tag + ' 距左 Hsync 虚线（本 H 起点）', value: (a.timeUs - bounds.leftUs).toFixed(3) + ' us' });
    rows.push({ label: tag + ' 距右 Hsync 虚线（下一条 H）', value: (bounds.rightUs - a.timeUs).toFixed(3) + ' us' });
    var paired = pairedEdgeUs(a);
    if (paired !== null) rows.push({ label: tag + ' → 相邻' + (a.kind === 'rising' ? '下降沿（脉宽）' : '上升沿（间隔）'), value: paired.toFixed(3) + ' us' });
  };
  if (cursorB) {
    var delta = Math.abs(cursorB.timeUs - cursorA.timeUs);
    var spanH = S.hUs > 0 ? delta / S.hUs : 0;
    var extra = cursorA.kind === 'hsync' && cursorB.kind === 'hsync' ? ' · ' + spanH.toFixed(3) + ' H' : '';
    rows.push({ label: deltaLabel(cursorA, cursorB, delta), value: delta.toFixed(3) + ' us（' + (delta / 1000).toFixed(4) + ' ms）' + extra, emphasis: true });
  }
  rows.push({ label: '标尺 A', value: anchorText(cursorA) });
  if (cursorA.kind !== 'hsync') pushEdge(cursorA, 'A');
  if (cursorB) {
    rows.push({ label: '标尺 B', value: anchorText(cursorB) });
    if (cursorB.kind !== 'hsync') pushEdge(cursorB, 'B');
  } else {
    rows.push({ label: '下一步', value: '再点一次放置标尺 B，即可读出两点之间的时间' });
  }
  return rows;
}
function updateMeasureVisuals() {
  S.cursors = [];
  [['A', '#6ee7d2', cursorA], ['B', '#ffa46e', cursorB]].forEach(function (item) {
    if (!item[2]) return;
    var x = xForTime(item[2].timeUs);
    if (x !== null) S.cursors.push({ tag: item[0], x: x, color: item[1] });
  });
  S.span = null;
  if (S.cursors.length === 2) {
    var x1 = Math.min(S.cursors[0].x, S.cursors[1].x), x2 = Math.max(S.cursors[0].x, S.cursors[1].x);
    S.span = { x1: x1, x2: x2, w: Math.max(1, x2 - x1), cx: (x1 + x2) / 2 };
  }
  S.hover = null;
  if (measureOn && hoverAnchor) {
    var xh = xForTime(hoverAnchor.timeUs);
    if (xh !== null) {
      var isEdge = hoverAnchor.kind !== 'hsync';
      S.hover = { x: xh, y: isEdge && hoverAnchor.laneIndex !== undefined ? laneTop(hoverAnchor.laneIndex) + laneH / 2 : null, color: isEdge ? hoverAnchor.color : '#6ee7d2', label: hoverAnchor.label, isEdge: isEdge };
    }
  }
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function renderSvg() {
  var o = [];
  o.push('<svg viewBox="0 0 ' + S.chartWidth + ' ' + S.chartHeight + '" width="' + S.chartWidth + '" height="' + S.chartHeight + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GOA 时序图">');
  o.push('<rect x="0" y="0" width="' + S.chartWidth + '" height="' + S.chartHeight + '" fill="#0d1929"/>');
  S.bands.forEach(function (b) {
    o.push('<rect x="' + b.x + '" y="' + bandTop + '" width="' + b.w + '" height="' + bandH + '" fill="' + b.fill + '"/>');
    if (b.w > 70) o.push('<text x="' + (b.x + b.w / 2) + '" y="' + (bandTop + 16) + '" text-anchor="middle" fill="' + b.color + '" font-size="12">' + esc(b.label) + '</text>');
  });
  S.gapColumns.forEach(function (col) {
    o.push('<rect x="' + col.x + '" y="' + (bandTop + bandH) + '" width="' + col.w + '" height="' + (S.chartHeight - axisH - bandTop - bandH) + '" fill="rgba(242, 200, 121, 0.06)"/>');
    o.push('<line x1="' + col.x + '" x2="' + col.x + '" y1="' + bandTop + '" y2="' + S.lanesBottom + '" stroke="#3a4a63" stroke-width="1" stroke-dasharray="3 3"/>');
    o.push('<line x1="' + (col.x + col.w) + '" x2="' + (col.x + col.w) + '" y1="' + bandTop + '" y2="' + S.lanesBottom + '" stroke="#3a4a63" stroke-width="1" stroke-dasharray="3 3"/>');
    o.push('<text x="' + (col.x + col.w / 2) + '" y="' + (bandTop + bandH + 15) + '" text-anchor="middle" fill="#f2c879" font-size="15">⋯</text>');
    if (col.w >= 46) o.push('<text x="' + (col.x + col.w / 2) + '" y="' + (waveTop + 11) + '" text-anchor="middle" fill="#8c7a52" font-size="10">省略 ' + col.omitted + 'H</text>');
  });
  S.hColumns.forEach(function (col) {
    o.push('<line x1="' + col.x + '" x2="' + col.x + '" y1="' + (bandTop + bandH) + '" y2="' + S.lanesBottom + '" stroke="#223149" stroke-width="1" stroke-dasharray="3 4"/>');
    o.push('<line x1="' + (col.x + col.w) + '" x2="' + (col.x + col.w) + '" y1="' + (bandTop + bandH) + '" y2="' + S.lanesBottom + '" stroke="#223149" stroke-width="1" stroke-dasharray="3 4"/>');
    if (S.showLabels) o.push('<text x="' + (col.x + col.w / 2) + '" y="' + (bandTop + bandH + 15) + '" text-anchor="middle" fill="#98a8bf" font-size="11">' + esc(col.label) + '</text>');
  });
  if (S.activeBoundary !== null) o.push('<line x1="' + S.activeBoundary + '" x2="' + S.activeBoundary + '" y1="' + bandTop + '" y2="' + S.lanesBottom + '" stroke="#f2c879" stroke-width="1.2" opacity="0.5"/>');
  lanes.forEach(function (lane, i) {
    o.push('<rect class="lane-color-pick" data-lane="' + i + '" x="4" y="' + (laneTop(i) + laneH / 2 - 7) + '" width="16" height="16" rx="3" fill="' + lane.color + '" stroke="#2a3b54" stroke-width="1"/>');
    o.push('<text x="' + (padL - 10) + '" y="' + (laneTop(i) + laneH / 2 + 4) + '" text-anchor="end" fill="' + lane.color + '" font-size="12">' + esc(lane.name) + '</text>');
    o.push('<line x1="' + padL + '" x2="' + (S.chartWidth - padR) + '" y1="' + (laneTop(i) + laneH - 4) + '" y2="' + (laneTop(i) + laneH - 4) + '" stroke="#1b2c42" stroke-width="1"/>');
    o.push('<path d="' + laneSolidPath(lane, i) + '" fill="none" stroke="' + lane.color + '" stroke-width="1.8" stroke-linejoin="round"/>');
    o.push('<path d="' + laneGapPath(lane, i) + '" fill="none" stroke="' + lane.color + '" stroke-width="1.4" stroke-dasharray="4 4" opacity="0.4"/>');
    laneEdgePoints(lane, i).forEach(function (p) { o.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="2.3" fill="' + lane.color + '"/>'); });
  });
  S.annotations.forEach(function (a) {
    o.push('<text x="' + a.x + '" y="' + a.y + '" text-anchor="middle" fill="' + a.color + '" font-size="9" font-family="Consolas, monospace" opacity="0.95">' + esc(a.text) + '</text>');
  });
  S.ticks.forEach(function (t) { o.push('<text x="' + t.x + '" y="' + (S.chartHeight - 20) + '" text-anchor="middle" fill="#71839d" font-size="10">' + t.text + '</text>'); });
  o.push('<text x="' + (padL / 2) + '" y="' + (S.chartHeight - 20) + '" text-anchor="middle" fill="#8191aa" font-size="10">t / ms</text>');
  o.push('<text x="' + ((S.chartWidth + padL) / 2) + '" y="' + (S.chartHeight - 5) + '" text-anchor="middle" fill="#8191aa" font-size="11">帧时间 ' + S.frameMs.toFixed(3) + ' ms · 1H = ' + S.hUs.toFixed(3) + ' us · 竖直虚线 = Hsync（H 分界）· ⋯ 为折叠的 H</text>');
  if (measureOn) {
    if (S.span) {
      o.push('<rect x="' + S.span.x1 + '" y="' + (bandTop + bandH) + '" width="' + S.span.w + '" height="' + (S.lanesBottom - bandTop - bandH) + '" fill="rgba(110, 231, 210, 0.06)"/>');
      o.push('<text x="' + S.span.cx + '" y="' + (S.lanesBottom + 12) + '" text-anchor="middle" fill="#9be9dc" font-size="11" font-family="Consolas, monospace">Δ ' + Math.abs(cursorB.timeUs - cursorA.timeUs).toFixed(3) + ' us</text>');
      o.push('<line x1="' + S.span.x1 + '" x2="' + S.span.x2 + '" y1="' + (S.lanesBottom + 22) + '" y2="' + (S.lanesBottom + 22) + '" stroke="#6ee7d2" stroke-width="1" opacity="0.75"/>');
      o.push('<polygon points="' + S.span.x1 + ',' + (S.lanesBottom + 22) + ' ' + (S.span.x1 + 7) + ',' + (S.lanesBottom + 18) + ' ' + (S.span.x1 + 7) + ',' + (S.lanesBottom + 26) + '" fill="#6ee7d2" opacity="0.9"/>');
      o.push('<polygon points="' + S.span.x2 + ',' + (S.lanesBottom + 22) + ' ' + (S.span.x2 - 7) + ',' + (S.lanesBottom + 18) + ' ' + (S.span.x2 - 7) + ',' + (S.lanesBottom + 26) + '" fill="#6ee7d2" opacity="0.9"/>');
    }
    S.cursors.forEach(function (c) {
      o.push('<line x1="' + c.x + '" x2="' + c.x + '" y1="16" y2="' + S.lanesBottom + '" stroke="' + c.color + '" stroke-width="1.3" opacity="0.9"/>');
      o.push('<rect x="' + (c.x - 9) + '" y="1" width="18" height="15" rx="3" fill="' + c.color + '"/>');
      o.push('<text x="' + c.x + '" y="12" text-anchor="middle" fill="#0d1929" font-size="10" font-weight="700">' + c.tag + '</text>');
    });
    if (S.hover) {
      if (!S.hover.isEdge) o.push('<line x1="' + S.hover.x + '" x2="' + S.hover.x + '" y1="' + bandTop + '" y2="' + S.lanesBottom + '" stroke="' + S.hover.color + '" stroke-width="1.4" stroke-dasharray="4 3" opacity="0.9"/>');
      else {
        o.push('<circle cx="' + S.hover.x + '" cy="' + S.hover.y + '" r="6" fill="none" stroke="' + S.hover.color + '" stroke-width="1.6"/>');
        o.push('<rect x="' + (S.hover.x + 7) + '" y="' + (S.hover.y - 20) + '" width="' + (S.hover.label.length * 7 + 10) + '" height="15" rx="3" fill="#0d1929" opacity="0.92"/>');
        o.push('<text x="' + (S.hover.x + 12) + '" y="' + (S.hover.y - 9) + '" fill="' + S.hover.color + '" font-size="10">' + esc(S.hover.label) + '</text>');
      }
    }
  }
  o.push('</svg>');
  return o.join('');
}
function render() {
  recompute();
  wrap.innerHTML = renderSvg();
  wrap.className = 'chart-wrap' + (measureOn ? ' measuring' : '') + (dragging ? ' dragging' : '');
  document.getElementById('zoomLevel').textContent = '每 H ' + hWidth.toFixed(1) + ' px · ' + (S.showLabels ? '已显示行号' : '放大后显示行号');
  bindLaneColors();
  renderMeasurePanel();
}
function bindLaneColors() {
  Array.prototype.forEach.call(wrap.querySelectorAll('.lane-color-pick'), function (rect) {
    rect.onclick = function (e) { e.stopPropagation(); openColorPopover(Number(rect.getAttribute('data-lane')), rect); };
  });
}
function openColorPopover(laneIndex, anchor) {
  popoverLane = laneIndex;
  var html = '<div class="cp-title">主题色</div><div class="cp-matrix">';
  THEME_COLOR_GROUPS.forEach(function (group) {
    html += '<div class="cp-col">';
    group.swatches.forEach(function (s) { html += '<button type="button" class="cp-swatch" data-color="' + s.color + '" title="' + s.label + '" style="background:' + s.color + '"></button>'; });
    html += '</div>';
  });
  html += '</div><div class="cp-custom"><span>自定义</span><input type="color" id="cpCustom" value="' + lanes[laneIndex].color + '"/></div>';
  colorPopover.innerHTML = html;
  var r = anchor.getBoundingClientRect();
  colorPopover.hidden = false;
  colorPopover.style.left = Math.max(8, Math.min(window.innerWidth - 262, r.left)) + 'px';
  colorPopover.style.top = Math.min(window.innerHeight - 230, r.bottom + 6) + 'px';
  Array.prototype.forEach.call(colorPopover.querySelectorAll('.cp-swatch'), function (btn) {
    btn.onclick = function () { setLaneColor(btn.getAttribute('data-color')); };
  });
  document.getElementById('cpCustom').oninput = function (e) { setLaneColor(e.target.value); };
}
function setLaneColor(color) {
  if (popoverLane < 0) return;
  lanes[popoverLane].color = color;
  colorPopover.hidden = true;
  render();
}
document.addEventListener('click', function (e) {
  if (!colorPopover.hidden && !colorPopover.contains(e.target) && !(e.target.classList && e.target.classList.contains('lane-color-pick'))) colorPopover.hidden = true;
});
function renderMeasurePanel() {
  if (!measureOn) {
    measurePanel.innerHTML = '<span>竖直虚线 = Hsync（H 分界）。开启「测量工具」并放大预览图后，可吸附上升 / 下降沿与 Hsync 虚线，读取脉宽、边沿间距及边沿到左右虚线的距离。</span>';
    return;
  }
  var html = '<div class="measure-toolbar"><button id="clearCursors">清除标尺</button><span class="measure-tip">点上升 / 下降沿 = 读脉宽 + 到左右 Hsync 虚线的距离；点虚线 = 定标尺；再点一次 = 两点时间差。</span></div><div class="measure-rows">';
  measureRows().forEach(function (row) { html += '<div class="measure-row' + (row.emphasis ? ' emphasis' : '') + '"><span>' + esc(row.label) + '</span><strong>' + esc(row.value) + '</strong></div>'; });
  html += '</div>';
  measurePanel.innerHTML = html;
  document.getElementById('clearCursors').onclick = function () { cursorA = null; cursorB = null; hoverAnchor = null; render(); };
}
function renderDisplayBar() {
  var html = '';
  regions.forEach(function (region) {
    var cfg = display[region.key];
    html += '<div class="display-row"><strong style="color:' + region.color + '">' + region.label + '</strong><span>从第</span><input type="number" min="1" step="1" data-key="' + region.key + '" data-field="headStart" value="' + cfg.headStart + '"/><span>H 起显示</span><input type="number" min="0" max="60" step="1" data-key="' + region.key + '" data-field="headCount" value="' + cfg.headCount + '"/><span>H，末尾再加</span><input type="number" min="0" max="60" step="1" data-key="' + region.key + '" data-field="tailCount" value="' + cfg.tailCount + '"/><span>H</span></div>';
  });
  html += '<p class="hint">其余 H 折叠为省略列（⋯）；图中每 H 两侧的竖直虚线即 Hsync（H 分界）。滚轮以鼠标为中心缩放，按住拖动可平移，放大后每列自动标 blank / Row 编号。</p>';
  displayBar.innerHTML = html;
  Array.prototype.forEach.call(displayBar.querySelectorAll('input'), function (input) {
    input.addEventListener('input', function () {
      var key = input.getAttribute('data-key'), field = input.getAttribute('data-field');
      var n = Number(input.value);
      display[key][field] = isFinite(n) ? n : 0;
      render();
    });
  });
}
function renderViewBar() {
  viewBar.innerHTML =
    '<button data-act="zoomOut">− 缩小</button>' +
    '<button data-act="zoomIn">+ 放大</button>' +
    '<button data-act="fit">适应宽度</button>' +
    '<button data-act="restore">恢复默认分段</button>' +
    '<button data-act="measure">' + (measureOn ? '退出测量' : '测量工具') + '</button>' +
    '<button data-act="edges">' + (showEdgeAnnotations ? '隐藏边沿偏移' : '显示边沿偏移') + '</button>' +
    '<span class="zoom-level" id="zoomLevel"></span>' +
    '<span class="export-group"><span class="export-label">导出</span>' +
    '<button data-act="png">PNG</button><button data-act="pdf" title="在打印窗口选择「另存为 PDF」">PDF</button></span>';
  Array.prototype.forEach.call(viewBar.querySelectorAll('button'), function (btn) {
    btn.onclick = function () { handleAction(btn.getAttribute('data-act')); };
  });
}
function handleAction(act) {
  if (act === 'zoomOut') { hWidth = Math.max(MIN_H_WIDTH, hWidth / 1.25); render(); }
  else if (act === 'zoomIn') { hWidth = Math.min(MAX_H_WIDTH, hWidth * 1.25); render(); }
  else if (act === 'fit') { fitToWidth(); }
  else if (act === 'restore') { display = JSON.parse(JSON.stringify(DEFAULT_DISPLAY)); hWidth = Math.max(MIN_H_WIDTH, Math.min(MAX_H_WIDTH, (wrap.clientWidth - padL - padR - 10) / (S.hColumns.length + S.gapColumns.length * 0.9))); renderDisplayBar(); wrap.scrollLeft = 0; render(); }
  else if (act === 'measure') { measureOn = !measureOn; if (!measureOn) { cursorA = null; cursorB = null; hoverAnchor = null; } renderViewBar(); render(); }
  else if (act === 'edges') { showEdgeAnnotations = !showEdgeAnnotations; renderViewBar(); render(); }
  else if (act === 'png') { exportPng(); }
  else if (act === 'pdf') { exportPdf(); }
}
function fitToWidth() {
  var count = Math.max(1, S.hColumns.length + S.gapColumns.length * 0.9);
  hWidth = Math.max(MIN_H_WIDTH, Math.min(MAX_H_WIDTH, (wrap.clientWidth - padL - padR - 10) / count));
  wrap.scrollLeft = 0;
  render();
}
function svgPoint(clientX, clientY) {
  var svg = wrap.querySelector('svg');
  if (!svg) return null;
  var rect = svg.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}
var dragging = false, dragStartX = 0, dragStartScroll = 0, pointerMoved = false;
wrap.addEventListener('wheel', function (e) {
  e.preventDefault();
  var svg = wrap.querySelector('svg');
  if (!svg) return;
  var rect = svg.getBoundingClientRect();
  var mouseX = e.clientX - rect.left;
  var index = -1;
  for (var i = 0; i < S.positioned.length; i++) {
    var c = S.positioned[i];
    if (mouseX >= c.x && mouseX < c.x + c.w) { index = i; break; }
  }
  var anchor = index >= 0 ? S.positioned[index] : null;
  var frac = anchor ? (mouseX - anchor.x) / anchor.w : 0.5;
  var viewportX = e.clientX - wrap.getBoundingClientRect().left;
  hWidth = Math.max(MIN_H_WIDTH, Math.min(MAX_H_WIDTH, hWidth * (e.deltaY < 0 ? 1.18 : 1 / 1.18)));
  render();
  if (anchor) {
    var newAnchor = S.positioned[index];
    if (newAnchor) wrap.scrollLeft = newAnchor.x + frac * newAnchor.w - viewportX;
  }
  if (measureOn) updateHover(e.clientX, e.clientY);
}, { passive: false });
wrap.addEventListener('pointerdown', function (e) {
  if (e.button !== 0) return;
  if (e.target && e.target.classList && e.target.classList.contains('lane-color-pick')) {
    openColorPopover(Number(e.target.getAttribute('data-lane')), e.target);
    return;
  }
  if (!colorPopover.hidden) colorPopover.hidden = true;
  dragging = true; pointerMoved = false; dragStartX = e.clientX; dragStartScroll = wrap.scrollLeft;
  wrap.setPointerCapture(e.pointerId);
  render();
});
wrap.addEventListener('pointermove', function (e) {
  if (dragging) {
    var dx = e.clientX - dragStartX;
    if (Math.abs(dx) > 3) { pointerMoved = true; wrap.scrollLeft = dragStartScroll - dx; hoverAnchor = null; return; }
  }
  if (measureOn && !dragging) updateHover(e.clientX, e.clientY);
});
function updateHover(clientX, clientY) {
  var p = svgPoint(clientX, clientY);
  if (!p) return;
  if (p.y < bandTop || p.y > S.lanesBottom + 28) { hoverAnchor = null; }
  else hoverAnchor = findSnap(p.x, p.y);
  updateMeasureVisuals();
  renderMeasurePanel();
}
wrap.addEventListener('pointerup', function (e) {
  if (dragging && !pointerMoved && measureOn) {
    var p = svgPoint(e.clientX, e.clientY);
    if (p) {
      var anchor = findSnap(p.x, p.y);
      if (anchor) {
        if (!cursorA || cursorB) { cursorA = anchor; cursorB = null; }
        else cursorB = anchor;
      }
    }
  }
  dragging = false;
  render();
});
wrap.addEventListener('pointercancel', function () { dragging = false; render(); });
wrap.addEventListener('pointerleave', function () { hoverAnchor = null; if (measureOn) { updateMeasureVisuals(); renderMeasurePanel(); } });
function cloneSvg() {
  var svg = wrap.querySelector('svg');
  if (!svg) return null;
  var clone = svg.cloneNode(true);
  clone.setAttribute('width', String(S.chartWidth));
  clone.setAttribute('height', String(S.chartHeight));
  return new XMLSerializer().serializeToString(clone);
}
function exportPng() {
  var xml = cloneSvg();
  if (!xml) return;
  var url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
  var img = new Image();
  img.onload = function () {
    var scale = Math.max(1, Math.min(2, 8000 / S.chartWidth));
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(S.chartWidth * scale); canvas.height = Math.round(S.chartHeight * scale);
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0d1929'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob(function (blob) { if (!blob) return; saveBlob(blob, fileName() + '.png'); });
  };
  img.src = url;
}
function exportPdf() {
  var xml = cloneSvg();
  if (!xml) return;
  var html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>GOA 时序图</title><style>@page{size:A4 landscape;margin:8mm}body{margin:0}svg{width:100%;height:auto;display:block}@media print{@page{size:A4 landscape;margin:8mm}}</style></head><body>' + xml + '<scr' + 'ipt>window.onload=function(){setTimeout(function(){window.print()},350)}</scr' + 'ipt></body></html>';
  var win = window.open('', '_blank');
  if (!win) { alert('请允许弹出窗口以导出 PDF'); return; }
  win.document.open(); win.document.write(html); win.document.close();
}
function fileName() {
  return 'GOA时序图_' + Math.round(nz(frame.resH)) + 'x' + Math.round(nz(frame.resV)) + '_' + Math.round(nz(frame.refreshRate)) + 'Hz';
}
function download(href, name) {
  var a = document.createElement('a'); a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(href); }, 10000);
}
function saveBlob(blob, name) {
  if (window.showSaveFilePicker) {
    var dot = name.lastIndexOf('.');
    var ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
    var mime = (blob.type || 'application/octet-stream').split(';')[0].trim();
    var accept = {}; accept[mime] = [ext];
    window.showSaveFilePicker({ suggestedName: name, types: [{ description: ext + ' 文件', accept: accept }] })
      .then(function (handle) { return handle.createWritable().then(function (w) { return w.write(blob).then(function () { return w.close(); }); }); })
      .catch(function (e) { if (!e || e.name !== 'AbortError') download(URL.createObjectURL(blob), name); });
  } else {
    download(URL.createObjectURL(blob), name);
  }
}
var DEFAULT_DISPLAY = JSON.parse(JSON.stringify(display));
document.getElementById('fileNameNote').textContent = DATA.fileName ? ' · 文件：' + DATA.fileName : '';
document.getElementById('metaLine').textContent = '分辨率 ' + nz(frame.resH) + '×' + nz(frame.resV) + ' · ' + nz(frame.refreshRate) + ' Hz · VBP ' + nz(frame.vbp) + 'H / Vactive ' + nz(frame.resV) + 'H / VFP ' + nz(frame.vfp) + 'H · 1H = ' + lineTimeUs(frame).toFixed(3) + ' us · 帧时间 ' + (frameTimeUs(frame) / 1000).toFixed(3) + ' ms · 本文件为只读查看器，参数不可修改';
if (DATA.issues && DATA.issues.length) {
  issuesEl.hidden = false;
  issuesEl.innerHTML = '<strong>参数提示</strong>' + DATA.issues.map(function (i) { return '<p>' + esc(i.signalName) + '：' + esc(i.message) + '</p>'; }).join('');
}
renderDisplayBar();
renderViewBar();
render();
})();`
