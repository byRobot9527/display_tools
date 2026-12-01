<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  type DisplayColumn,
  type FrameConfig,
  type GoSignal,
  type GoaProject,
  type RegionKey,
  type SignalKind,
  type Waveform,
  KIND_LABELS,
  SIGNAL_COLORS,
  STANDARD_COLORS,
  THEME_COLORS,
  buildColumns,
  buildWaveform,
  createSignal,
  defaultDisplayConfig,
  edgesBetween,
  frameTimeUs,
  hsyncBounds,
  levelAt,
  lineTimeUs,
  makeProject,
  nextOppositeEdge,
  normalizeProject,
  presetSignals,
  totalLines,
} from './goa-timing'
import { buildStandaloneHtml, type StandaloneLane } from './goa-standalone'

const STORAGE_KEY = 'goa-timing-config-v1'
const STASH_KEY = 'goa-timing-stash-v1'
const MAX_SIGNALS = 40

const frame = ref<FrameConfig>({ resH: 1290, resV: 2772, refreshRate: 120, vbp: 20, vfp: 664 })
const signals = ref<GoSignal[]>(presetSignals())
const display = ref(defaultDisplayConfig())
const expandedIds = ref<number[]>([])
const colorFocusId = ref<number | null>(null)
const nextId = ref(presetSignals().length + 1)
const newSignalName = ref('')
const newSignalKind = ref<SignalKind>('stv')
const projectName = ref('GOA 时序项目')
const projectMessage = ref('')
const stashTime = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
let messageTimer: ReturnType<typeof setTimeout> | undefined

const hUs = computed(() => lineTimeUs(frame.value))
const frameUs = computed(() => frameTimeUs(frame.value))
const frameMs = computed(() => frameUs.value / 1000)
const totalH = computed(() => totalLines(frame.value))

const padL = 96
const padR = 24
const bandTop = 22
const bandH = 24
const labelBandH = 20
const waveTop = bandTop + bandH + labelBandH
const laneH = 34
const axisH = 62

const hWidth = ref(36)
const MIN_H_WIDTH = 6
const MAX_H_WIDTH = 220
const LABEL_THRESHOLD = 40
/** 是否处于「适应宽度」状态：手动缩放后关闭，容器尺寸变化时不再覆盖用户设定的比例 */
const autoFit = ref(true)
let resizeObserver: ResizeObserver | null = null
/** 左列高度跟随右侧时序图卡片，使信号列表底部与预览图底部始终平齐 */
const chartCardEl = ref<HTMLElement | null>(null)
const controlsEl = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const controlsHeight = ref<number | null>(null)
let heightObserver: ResizeObserver | null = null
const LIST_MIN_HEIGHT = 120
let leftFixedHeight = 0

/**
 * 两列用 grid stretch 天然等高：左列给确定高度，右列被拉伸时底部留白在卡片内。
 * 右卡片的「内容高度」由最后一个子元素的位置算出，不受拉伸影响，因此不会形成观察循环。
 * 左列同时保底（固定面板 + 列表最小高度），信号极少时也不会把添加行挤出面板。
 */
function syncHeights() {
  if (window.matchMedia('(max-width: 1100px)').matches) return
  const controls = controlsEl.value
  const list = listEl.value
  const card = chartCardEl.value
  if (!controls || !list || !card) return
  const controlsH = controls.getBoundingClientRect().height
  const listH = list.getBoundingClientRect().height
  leftFixedHeight = Math.max(leftFixedHeight, Math.round(controlsH - listH))
  const leftMin = leftFixedHeight + LIST_MIN_HEIGHT
  const last = card.lastElementChild
  const natural = last
    ? Math.round(last.getBoundingClientRect().bottom - card.getBoundingClientRect().top + 23)
    : Math.round(controlsH)
  const next = Math.max(natural, leftMin)
  if (next > 0 && next !== controlsHeight.value) controlsHeight.value = next
}
const gapWidth = computed(() => Math.max(26, Math.min(70, hWidth.value * 0.9)))
const showLabels = computed(() => hWidth.value >= LABEL_THRESHOLD)

const displayRegions: Array<{ key: RegionKey; label: string; color: string }> = [
  { key: 'vbp', label: 'VBP', color: '#6ee7d2' },
  { key: 'active', label: 'Vactive', color: '#8bb8ff' },
  { key: 'vfp', label: 'VFP', color: '#f2c879' },
]

interface PositionedColumn extends DisplayColumn {
  x: number
  w: number
}

const columns = computed(() => buildColumns(frame.value, display.value))
const positioned = computed<PositionedColumn[]>(() => {
  let x = padL
  return columns.value.map((column) => {
    const w = column.type === 'h' ? hWidth.value : gapWidth.value
    const item = { ...column, x, w }
    x += w
    return item
  })
})
const chartWidth = computed(() => padL + positioned.value.reduce((sum, column) => sum + column.w, 0) + padR)
const hColumns = computed(() => positioned.value.filter((column) => column.type === 'h'))
const gapColumns = computed(() => positioned.value.filter((column) => column.type === 'gap'))

const lanes = computed(() => signals.value
  .filter((signal) => signal.enabled)
  .map((signal) => ({ signal, index: 0, wave: buildWaveform(signal, frame.value).wave }))
  .map((lane, index) => ({ ...lane, index })))

const lanesBottom = computed(() => waveTop + lanes.value.length * laneH)
const chartHeight = computed(() => lanesBottom.value + axisH)
const laneTop = (index: number) => waveTop + index * laneH
const yFor = (index: number, high: boolean) => (high ? laneTop(index) + 7 : laneTop(index) + laneH - 9)

const regionBands = computed(() => {
  const cfg = frame.value
  const counts: Record<RegionKey, number> = {
    vbp: Math.round(Number(cfg.vbp) || 0),
    active: Math.round(Number(cfg.resV) || 0),
    vfp: Math.round(Number(cfg.vfp) || 0),
  }
  const fills: Record<RegionKey, string> = {
    vbp: 'rgba(110, 231, 210, 0.06)',
    active: 'rgba(139, 184, 255, 0.09)',
    vfp: 'rgba(242, 200, 121, 0.07)',
  }
  return displayRegions.map((region) => {
    const cols = positioned.value.filter((column) => column.region === region.key)
    if (cols.length === 0) return null
    const first = cols[0]
    const last = cols[cols.length - 1]
    return {
      key: region.key,
      color: region.color,
      x: first.x,
      w: last.x + last.w - first.x,
      label: `${region.label}（${counts[region.key]}H）`,
      fill: fills[region.key],
    }
  }).filter((band): band is NonNullable<typeof band> => band !== null)
})

const activeBoundary = computed(() => {
  const first = positioned.value.find((column) => column.region === 'active')
  return first ? first.x : null
})

const timeTicks = computed(() => {
  const step = showLabels.value ? 1 : Math.max(1, Math.ceil(58 / hWidth.value))
  return hColumns.value
    .filter((_, index) => index % step === 0 || index === hColumns.value.length - 1)
    .map((column) => ({
      x: column.x + column.w / 2,
      text: (((column.h ?? 0) * hUs.value) / 1000).toFixed(4),
    }))
})

/** 把某时刻定位到图上的 x 坐标（含 H 列与省略列） */
interface TimeLocation {
  column: PositionedColumn
  x: number
  t0: number
  t1: number
}

function columnTimeSpan(column: PositionedColumn): { t0: number; t1: number } {
  const startH = column.type === 'h' ? (column.h ?? 0) : (column.gapStartH ?? 0)
  const spanH = column.type === 'h' ? 1 : (column.omitted ?? 0)
  return { t0: startH * hUs.value, t1: (startH + spanH) * hUs.value }
}

function locateTime(timeUs: number): TimeLocation | null {
  for (const column of positioned.value) {
    const { t0, t1 } = columnTimeSpan(column)
    if (timeUs >= t0 - 1e-6 && timeUs <= t1 + 1e-6) {
      const clamped = Math.max(t0, Math.min(t1, timeUs))
      const ratio = t1 > t0 ? (clamped - t0) / (t1 - t0) : 0
      return { column, x: column.x + ratio * column.w, t0, t1 }
    }
  }
  return null
}

function xForTime(timeUs: number): number | null {
  return locateTime(timeUs)?.x ?? null
}

/** 图上所有 Hsync（竖直虚线 = H 分界）的位置 */
interface HsyncLine {
  x: number
  h: number
  timeUs: number
}

const hsyncLines = computed<HsyncLine[]>(() => {
  const map = new Map<number, HsyncLine>()
  const put = (line: HsyncLine) => {
    const key = Math.round(line.timeUs * 1000)
    if (!map.has(key)) map.set(key, line)
  }
  for (const column of positioned.value) {
    const { t0, t1 } = columnTimeSpan(column)
    const startH = column.type === 'h' ? (column.h ?? 0) : (column.gapStartH ?? 0)
    const spanH = column.type === 'h' ? 1 : (column.omitted ?? 0)
    put({ x: column.x, h: startH, timeUs: t0 })
    put({ x: column.x + column.w, h: startH + spanH, timeUs: t1 })
  }
  return [...map.values()].sort((a, b) => a.x - b.x)
})

/** 图内可见的所有信号边沿（省略列内不绘制边沿，不参与吸附） */
interface VisibleEdge {
  timeUs: number
  x: number
  toHigh: boolean
  signalName: string
  laneIndex: number
  color: string
  yTop: number
  yBottom: number
}

const visibleEdges = computed<VisibleEdge[]>(() => {
  const list: VisibleEdge[] = []
  for (const lane of lanes.value) {
    for (const edge of lane.wave.edges) {
      const loc = locateTime(edge.timeUs)
      if (!loc || loc.column.type !== 'h') continue
      list.push({
        timeUs: edge.timeUs,
        x: loc.x,
        toHigh: edge.toHigh,
        signalName: lane.signal.name,
        laneIndex: lane.index,
        color: lane.signal.color,
        yTop: laneTop(lane.index),
        yBottom: laneTop(lane.index) + laneH,
      })
    }
  }
  return list
})

/** 边沿偏移量标注：H 内偏移 us；周期信号只标第一个周期；统一画在每条波形上方 */
interface EdgeAnnotation {
  x: number
  y: number
  text: string
  color: string
}

const showEdgeAnnotations = ref(true)
const edgeAnnotations = computed<EdgeAnnotation[]>(() => {
  if (!showEdgeAnnotations.value || !showLabels.value) return []
  const result: EdgeAnnotation[] = []
  for (const lane of lanes.value) {
    const periodic = lane.signal.kind === 'clk' || lane.signal.kind === 'estv'
    // 周期信号只标帧内最早的两条边沿（一个代表性周期），非周期 STV 标全部
    const candidates = periodic ? lane.wave.edges.slice(0, 2) : lane.wave.edges
    // 所有标注统一放在波形上方同一行；横向过密时跳过，避免文字重叠
    let lastX = -Infinity
    for (const edge of candidates) {
      const loc = locateTime(edge.timeUs)
      if (!loc || loc.column.type !== 'h') continue
      const bounds = hsyncBounds(edge.timeUs, hUs.value)
      const offsetUs = edge.timeUs - bounds.leftUs
      const dx = loc.x - lastX
      if (dx < 34) continue // 太密则跳过，避免文字重叠
      lastX = loc.x
      result.push({
        x: loc.x,
        y: laneTop(lane.index) + 4,
        text: `H${bounds.h}+${offsetUs.toFixed(2)}`,
        color: lane.signal.color,
      })
    }
  }
  return result
})

/** 测量标尺的锚点：Hsync 虚线，或某个信号的上升 / 下降沿 */
type AnchorKind = 'hsync' | 'rising' | 'falling'

interface MeasureAnchor {
  kind: AnchorKind
  timeUs: number
  /** Hsync 对应的帧内 H 序号 */
  h?: number
  label: string
  signalName?: string
  laneIndex?: number
  color: string
}

function makeHsyncAnchor(timeUs: number, h: number): MeasureAnchor {
  return { kind: 'hsync', timeUs, h, label: `Hsync H ${h}`, color: '#6ee7d2' }
}

function makeEdgeAnchor(edge: VisibleEdge): MeasureAnchor {
  return {
    kind: edge.toHigh ? 'rising' : 'falling',
    timeUs: edge.timeUs,
    label: `${edge.signalName} ${edge.toHigh ? '上升沿' : '下降沿'}`,
    signalName: edge.signalName,
    laneIndex: edge.laneIndex,
    color: edge.color,
  }
}

/* 测量工具：单一模式，边沿优先 + Hsync 虚线均可吸附 */
const measureOn = ref(false)
const cursorA = ref<MeasureAnchor | null>(null)
const cursorB = ref<MeasureAnchor | null>(null)
const hoverAnchor = ref<MeasureAnchor | null>(null)

function snapRadius(): number {
  return Math.min(11, Math.max(3, hWidth.value * 0.25))
}

function findSnap(px: number, py: number): MeasureAnchor | null {
  const radius = snapRadius()
  let best: { d: number; anchor: MeasureAnchor } | null = null
  // 边沿优先：距离相同时不会被 Hsync 虚线抢走
  for (const edge of visibleEdges.value) {
    const d = Math.abs(px - edge.x)
    if (d > radius || py < edge.yTop - 6 || py > edge.yBottom + 6) continue
    if (!best || d < best.d) best = { d, anchor: makeEdgeAnchor(edge) }
  }
  for (const line of hsyncLines.value) {
    const d = Math.abs(px - line.x)
    if (d > radius) continue
    if (!best || d < best.d) best = { d, anchor: makeHsyncAnchor(line.timeUs, line.h) }
  }
  return best?.anchor ?? null
}

function updateMeasureHover(clientX: number, clientY: number) {
  const svg = svgEl.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const px = clientX - rect.left
  const py = clientY - rect.top
  if (py < bandTop || py > lanesBottom.value + 28) {
    hoverAnchor.value = null
    return
  }
  hoverAnchor.value = findSnap(px, py)
}

function placeMeasure(clientX: number, clientY: number) {
  const svg = svgEl.value
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  const anchor = findSnap(clientX - rect.left, clientY - rect.top)
  if (!anchor) return
  if (!cursorA.value || cursorB.value) {
    cursorA.value = anchor
    cursorB.value = null
  } else {
    cursorB.value = anchor
  }
}

function toggleMeasure() {
  measureOn.value = !measureOn.value
  if (!measureOn.value) {
    cursorA.value = null
    cursorB.value = null
    hoverAnchor.value = null
  }
}

function clearCursors() {
  cursorA.value = null
  cursorB.value = null
}

function labelForH(h: number): string {
  if (h >= totalH.value) return '帧尾'
  return hColumns.value.find((column) => (column.h ?? -1) === h)?.label ?? ''
}

function anchorText(anchor: MeasureAnchor): string {
  const absolute = `${anchor.timeUs.toFixed(3)} us · ${(anchor.timeUs / 1000).toFixed(4)} ms`
  if (anchor.kind === 'hsync') {
    const name = labelForH(anchor.h ?? 0)
    return `Hsync 虚线 H ${anchor.h}${name ? `（${name} 起点）` : ''} · ${absolute}`
  }
  const bounds = hsyncBounds(anchor.timeUs, hUs.value)
  const name = labelForH(bounds.h)
  return `${anchor.label} · H ${bounds.h}${name ? `（${name}）` : ''} +${(anchor.timeUs - bounds.leftUs).toFixed(3)} us · ${absolute}`
}

function pairedEdgeUs(anchor: MeasureAnchor): number | null {
  if (anchor.kind === 'hsync' || anchor.laneIndex === undefined) return null
  const lane = lanes.value[anchor.laneIndex]
  if (!lane) return null
  const next = nextOppositeEdge(lane.wave, anchor.timeUs, anchor.kind === 'rising')
  return next ? next.timeUs - anchor.timeUs : null
}

interface MeasureRow {
  label: string
  value: string
  emphasis?: boolean
}

function pushEdgeRows(rows: MeasureRow[], anchor: MeasureAnchor, tag: string) {
  const bounds = hsyncBounds(anchor.timeUs, hUs.value)
  rows.push({ label: `${tag} 距左 Hsync 虚线（本 H 起点）`, value: `${(anchor.timeUs - bounds.leftUs).toFixed(3)} us` })
  rows.push({ label: `${tag} 距右 Hsync 虚线（下一条 H）`, value: `${(bounds.rightUs - anchor.timeUs).toFixed(3)} us` })
  const paired = pairedEdgeUs(anchor)
  if (paired !== null) {
    rows.push({
      label: `${tag} → 相邻${anchor.kind === 'rising' ? '下降沿（脉宽）' : '上升沿（间隔）'}`,
      value: `${paired.toFixed(3)} us`,
    })
  }
}

const deltaUs = computed(() => cursorA.value && cursorB.value
  ? Math.abs(cursorB.value.timeUs - cursorA.value.timeUs)
  : 0)

function deltaLabel(): string {
  const a = cursorA.value
  const b = cursorB.value
  if (!a || !b) return '两点时间差'
  const first = a.timeUs <= b.timeUs ? a : b
  const second = a.timeUs <= b.timeUs ? b : a
  if (first.kind === 'hsync' && second.kind === 'hsync') {
    return hUs.value > 0 && Math.abs(deltaUs.value / hUs.value - 1) < 1e-6
      ? '1H 时间（相邻 Hsync 虚线）'
      : 'Hsync 虚线间距'
  }
  if (first.kind !== 'hsync' && second.kind !== 'hsync') {
    if (first.kind === 'rising' && second.kind === 'falling') return '上升沿 → 下降沿（脉宽）'
    if (first.kind === 'falling' && second.kind === 'rising') return '下降沿 → 上升沿（间隔）'
    return '边沿间距'
  }
  return '边沿 ↔ Hsync 虚线（H 内偏移）'
}

const measureRows = computed<MeasureRow[]>(() => {
  const rows: MeasureRow[] = []
  const a = cursorA.value
  const b = cursorB.value
  if (!a) {
    rows.push({
      label: '操作提示',
      value: '放大预览图后，点上升 / 下降沿 = 读脉宽 + 到左右 Hsync 虚线的距离；点 Hsync 虚线 = 定标尺；再点一次 = 两点时间差',
    })
    return rows
  }
  if (b) {
    const spanH = hUs.value > 0 ? deltaUs.value / hUs.value : 0
    const extra = a.kind === 'hsync' && b.kind === 'hsync' ? ` · ${spanH.toFixed(3)} H` : ''
    rows.push({
      label: deltaLabel(),
      value: `${deltaUs.value.toFixed(3)} us（${(deltaUs.value / 1000).toFixed(4)} ms）${extra}`,
      emphasis: true,
    })
  }
  rows.push({ label: '标尺 A', value: anchorText(a) })
  if (a.kind !== 'hsync') pushEdgeRows(rows, a, 'A')
  if (b) {
    rows.push({ label: '标尺 B', value: anchorText(b) })
    if (b.kind !== 'hsync') pushEdgeRows(rows, b, 'B')
  } else {
    rows.push({ label: '下一步', value: '再点一次放置标尺 B，即可读出两点之间的时间' })
  }
  return rows
})

interface CursorVisual {
  tag: string
  x: number
  color: string
}

const cursorVisuals = computed<CursorVisual[]>(() => {
  const list: CursorVisual[] = []
  const push = (tag: string, color: string, anchor: MeasureAnchor | null) => {
    if (!anchor) return
    const x = xForTime(anchor.timeUs)
    if (x !== null) list.push({ tag, x, color })
  }
  push('A', '#6ee7d2', cursorA.value)
  push('B', '#ffa46e', cursorB.value)
  return list
})

const span = computed(() => {
  if (cursorVisuals.value.length < 2) return null
  const x1 = Math.min(cursorVisuals.value[0].x, cursorVisuals.value[1].x)
  const x2 = Math.max(cursorVisuals.value[0].x, cursorVisuals.value[1].x)
  return { x1, x2, w: Math.max(1, x2 - x1), cx: (x1 + x2) / 2 }
})

const hoverSnapVisual = computed(() => {
  const anchor = hoverAnchor.value
  if (!measureOn.value || !anchor) return null
  const x = xForTime(anchor.timeUs)
  if (x === null) return null
  const isEdge = anchor.kind !== 'hsync'
  return {
    x,
    y: isEdge && anchor.laneIndex !== undefined ? laneTop(anchor.laneIndex) + laneH / 2 : null,
    color: isEdge ? anchor.color : '#6ee7d2',
    label: anchor.label,
    isEdge,
  }
})

function arrowLeftPoints(x: number): string {
  const y = lanesBottom.value + 22
  return `${x},${y} ${x + 7},${y - 4} ${x + 7},${y + 4}`
}

function arrowRightPoints(x: number): string {
  const y = lanesBottom.value + 22
  return `${x},${y} ${x - 7},${y - 4} ${x - 7},${y + 4}`
}

function laneSolidPath(lane: { index: number; wave: Waveform }): string {
  let d = ''
  for (const column of hColumns.value) {
    const t0 = (column.h ?? 0) * hUs.value
    const t1 = t0 + hUs.value
    let level = levelAt(lane.wave, t0)
    d += ` M ${column.x.toFixed(2)} ${yFor(lane.index, level).toFixed(2)}`
    for (const edge of edgesBetween(lane.wave, t0, t1 + 1e-6)) {
      const t = Math.min(Math.max(edge.timeUs, t0), t1)
      const ex = column.x + ((t - t0) / hUs.value) * column.w
      d += ` L ${ex.toFixed(2)} ${yFor(lane.index, level).toFixed(2)} L ${ex.toFixed(2)} ${yFor(lane.index, !level).toFixed(2)}`
      level = !level
    }
    d += ` L ${(column.x + column.w).toFixed(2)} ${yFor(lane.index, level).toFixed(2)}`
  }
  return d
}

function laneGapPath(lane: { index: number; wave: Waveform }): string {
  let d = ''
  for (const column of gapColumns.value) {
    const level = levelAt(lane.wave, (column.gapStartH ?? 0) * hUs.value)
    d += ` M ${column.x.toFixed(2)} ${yFor(lane.index, level).toFixed(2)} L ${(column.x + column.w).toFixed(2)} ${yFor(lane.index, level).toFixed(2)}`
  }
  return d
}

function laneEdgePoints(lane: { index: number; wave: Waveform }): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = []
  for (const column of hColumns.value) {
    const t0 = (column.h ?? 0) * hUs.value
    const t1 = t0 + hUs.value
    for (const edge of edgesBetween(lane.wave, t0, t1 + 1e-6)) {
      const t = Math.min(Math.max(edge.timeUs, t0), t1)
      points.push({
        x: column.x + ((t - t0) / hUs.value) * column.w,
        y: yFor(lane.index, edge.toHigh),
      })
    }
  }
  return points
}

const issues = computed(() => signals.value
  .filter((signal) => signal.enabled)
  .flatMap((signal) => buildWaveform(signal, frame.value).issues))

const chartWrap = ref<HTMLDivElement | null>(null)
const svgEl = ref<SVGSVGElement | null>(null)
const dragging = ref(false)
let dragStartX = 0
let dragStartScroll = 0
let pointerMoved = false

const clampWidth = (value: number) => Math.max(MIN_H_WIDTH, Math.min(MAX_H_WIDTH, value))

function fitToWidth() {
  const wrap = chartWrap.value
  if (!wrap) return
  const hCount = Math.max(1, hColumns.value.length)
  const gapCount = gapColumns.value.length
  const available = Math.max(240, wrap.clientWidth - padL - padR - 10)
  hWidth.value = clampWidth(available / (hCount + gapCount * 0.9))
  autoFit.value = true
  wrap.scrollLeft = 0
}

function zoom(factor: number) {
  autoFit.value = false
  hWidth.value = clampWidth(hWidth.value * factor)
}

async function onWheel(event: WheelEvent) {
  const wrap = chartWrap.value
  const svg = svgEl.value
  if (!wrap || !svg) return
  const mouseInSvg = event.clientX - svg.getBoundingClientRect().left
  const columnIndex = positioned.value.findIndex((column) => mouseInSvg >= column.x && mouseInSvg < column.x + column.w)
  const anchor = columnIndex >= 0 ? positioned.value[columnIndex] : null
  const frac = anchor ? (mouseInSvg - anchor.x) / anchor.w : 0.5
  const viewportX = event.clientX - wrap.getBoundingClientRect().left
  autoFit.value = false
  hWidth.value = clampWidth(hWidth.value * (event.deltaY < 0 ? 1.18 : 1 / 1.18))
  await nextTick()
  const newAnchor = columnIndex >= 0 ? positioned.value[columnIndex] : null
  if (anchor && newAnchor) {
    wrap.scrollLeft = newAnchor.x + frac * newAnchor.w - viewportX
  }
  if (measureOn.value) updateMeasureHover(event.clientX, event.clientY)
  else hoverAnchor.value = null
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !chartWrap.value) return
  dragging.value = true
  pointerMoved = false
  dragStartX = event.clientX
  dragStartScroll = chartWrap.value.scrollLeft
  chartWrap.value.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (dragging.value && chartWrap.value) {
    const dx = event.clientX - dragStartX
    if (Math.abs(dx) > 3) {
      pointerMoved = true
      chartWrap.value.scrollLeft = dragStartScroll - dx
      hoverAnchor.value = null
      return
    }
  }
  if (measureOn.value && !dragging.value) updateMeasureHover(event.clientX, event.clientY)
  else if (!measureOn.value) hoverAnchor.value = null
}

function onPointerUp(event: PointerEvent) {
  if (dragging.value && !pointerMoved && measureOn.value) placeMeasure(event.clientX, event.clientY)
  dragging.value = false
}

function onPointerLeave() {
  hoverAnchor.value = null
}

function restoreDisplay() {
  display.value = defaultDisplayConfig()
  fitToWidth()
}

function exportPng() {
  const svg = svgEl.value
  if (!svg) return
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.removeAttribute('class')
  clone.setAttribute('width', String(chartWidth.value))
  clone.setAttribute('height', String(chartHeight.value))
  const hoverLayer = clone.querySelector('.goa-hover-preview')
  if (hoverLayer) hoverLayer.remove()
  const xml = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }))
  const image = new Image()
  image.onload = () => {
    const scale = Math.max(1, Math.min(2, 8000 / chartWidth.value))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(chartWidth.value * scale)
    canvas.height = Math.round(chartHeight.value * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#0d1929'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(url)
    canvas.toBlob((blob) => {
      if (!blob) return
      void saveBlob(blob, `${exportFileName()}.png`)
    })
  }
  image.src = url
}

function exportFileName(): string {
  return `GOA时序图_${Math.round(Number(frame.value.resH) || 0)}x${Math.round(Number(frame.value.resV) || 0)}_${Math.round(Number(frame.value.refreshRate) || 0)}Hz`
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** 优先弹出系统文件选择框让用户指定保存位置；不支持时回退为浏览器下载 */
async function saveBlob(blob: Blob, filename: string): Promise<void> {
  type Writable = { write: (data: Blob) => Promise<void>; close: () => Promise<void> }
  type Picker = (options: {
    suggestedName: string
    types: Array<{ description: string; accept: Record<string, string[]> }>
  }) => Promise<{ createWritable: () => Promise<Writable> }>
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker
  if (typeof picker === 'function') {
    const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase()
    const mime = blob.type || 'application/octet-stream'
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: `${ext} 文件`, accept: { [mime]: [ext] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return
    } catch (error) {
      const name = error instanceof Error ? error.name : ''
      if (name === 'AbortError') return // 用户主动取消，不再额外下载
      // 其他异常回退到浏览器下载
    }
  }
  downloadBlob(blob, filename)
}

/** 导出单文件 HTML 查看器：完整保留预览图交互，参数只读，离线可用 */
function exportHtml() {
  const standaloneLanes: StandaloneLane[] = lanes.value.map((lane) => ({
    name: lane.signal.name,
    color: lane.signal.color,
    kind: lane.signal.kind,
    startLevel: lane.wave.startLevel,
    edges: lane.wave.edges.map((edge) => ({ timeUs: edge.timeUs, toHigh: edge.toHigh, cycle: edge.cycle })),
  }))
  const htmlFileName = `${exportFileName()}.html`
  const html = buildStandaloneHtml({
    frame: { ...frame.value },
    display: JSON.parse(JSON.stringify(display.value)),
    hWidth: hWidth.value,
    showEdgeAnnotations: showEdgeAnnotations.value,
    lanes: standaloneLanes,
    issues: issues.value.map((issue) => ({ signalName: issue.signalName, message: issue.message })),
    fileName: htmlFileName,
  })
  void saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), htmlFileName)
  showProjectMessage('已导出独立 HTML 查看器：双击即可离线查看，缩放 / 分段 / 测量功能完整保留，参数不可修改')
}

/** 导出矢量 PDF：打开打印页，由浏览器「另存为 PDF」输出矢量图形 */
function exportPdf() {
  const svg = svgEl.value
  if (!svg) return
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.removeAttribute('class')
  clone.setAttribute('width', String(chartWidth.value))
  clone.setAttribute('height', String(chartHeight.value))
  const hoverLayer = clone.querySelector('.goa-hover-preview')
  if (hoverLayer) hoverLayer.remove()
  const measureLayer = clone.querySelector('.goa-measure-layer')
  if (measureLayer) measureLayer.remove()
  const xml = new XMLSerializer().serializeToString(clone)
  const title = exportFileName()
  const printHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>${title}</title><style>@page{size:A4 landscape;margin:8mm}body{margin:0}svg{width:100%;height:auto;display:block}@media print{@page{size:A4 landscape;margin:8mm}}</style></head><body>${xml}<scr` + `ipt>window.onload=function(){setTimeout(function(){window.print()},350)}</scr` + `ipt></body></html>`
  const win = window.open('', '_blank')
  if (!win) {
    showProjectMessage('导出 PDF 失败：请允许弹出窗口')
    return
  }
  win.document.open()
  win.document.write(printHtml)
  win.document.close()
  showProjectMessage('已打开打印页，选择「另存为 PDF」即可得到矢量 PDF')
}

/* ---------------- 项目时序文件 ---------------- */

function showProjectMessage(text: string) {
  projectMessage.value = text
  if (messageTimer) clearTimeout(messageTimer)
  messageTimer = setTimeout(() => { projectMessage.value = '' }, 6000)
}

function formatStashTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
}

function loadStashTime() {
  try {
    const raw = localStorage.getItem(STASH_KEY)
    if (!raw) { stashTime.value = ''; return }
    const parsed = JSON.parse(raw) as { savedAt?: string }
    stashTime.value = typeof parsed.savedAt === 'string' ? formatStashTime(parsed.savedAt) : ''
  } catch {
    stashTime.value = ''
  }
}

/** 手动暂存：把当前参数写入独立快照，刷新后即使自动保存被清也能据此恢复 */
function stashParams() {
  try {
    const snapshot = makeProject(projectName.value, frame.value, signals.value, display.value, hWidth.value)
    localStorage.setItem(STASH_KEY, JSON.stringify(snapshot))
    stashTime.value = formatStashTime(snapshot.savedAt)
    showProjectMessage(`已暂存 ${stashTime.value}，刷新页面后点「恢复暂存」即可还原`)
  } catch {
    showProjectMessage('暂存失败：浏览器拒绝写入本地存储')
  }
}

/** 恢复手动暂存的快照 */
function restoreStash() {
  try {
    const raw = localStorage.getItem(STASH_KEY)
    if (!raw) { showProjectMessage('暂无暂存记录'); return }
    const project = normalizeProject(JSON.parse(raw))
    if (!project) { showProjectMessage('暂存记录已损坏，无法恢复'); return }
    applyProject(project, false)
    showProjectMessage(`已恢复 ${stashTime.value || '暂存'}的参数`)
  } catch {
    showProjectMessage('恢复暂存失败：暂存记录无法解析')
  }
}

async function saveProject() {
  const project = makeProject(projectName.value, frame.value, signals.value, display.value, hWidth.value)
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json;charset=utf-8' })
  const now = new Date()
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  const safeName = project.name.replace(/[\\/:*?"<>|]/g, '_')
  const filename = `${safeName}_${stamp}.json`
  await saveBlob(blob, filename)
  showProjectMessage(`已保存 ${filename}（${project.signals.length} 个信号）`)
}

function openProjectFile() {
  fileInput.value?.click()
}

async function onProjectFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const project = normalizeProject(JSON.parse(await file.text()))
    if (!project) throw new Error('不是有效的 GOA 时序项目文件')
    applyProject(project, true)
    projectName.value = file.name.replace(/\.json$/i, '')
    showProjectMessage(`已加载 ${file.name} · ${project.signals.length} 个信号`)
  } catch (error) {
    showProjectMessage(`加载失败：${error instanceof Error ? error.message : '文件解析失败'}`)
  } finally {
    input.value = ''
  }
}

function applyProject(project: GoaProject, restoreView: boolean) {
  frame.value = project.frame
  signals.value = project.signals
  display.value = project.display
  projectName.value = project.name
  nextId.value = Math.max(0, ...project.signals.map((signal) => signal.id)) + 1
  expandedIds.value = []
  clearCursors()
  hoverAnchor.value = null
  if (restoreView) {
    hWidth.value = clampWidth(project.view.hWidth)
    autoFit.value = false
  }
  nextTick(() => {
    if (chartWrap.value) chartWrap.value.scrollLeft = 0
  })
}

/* ---------------- 信号列表：增删 / 极性 / 颜色 / 排序 ---------------- */

function toggleExpand(id: number) {
  expandedIds.value = expandedIds.value.includes(id)
    ? expandedIds.value.filter((value) => value !== id)
    : [...expandedIds.value, id]
}

/** 点击信号色块：展开该信号并聚焦颜色选择区 */
function focusColor(id: number) {
  if (!expandedIds.value.includes(id)) expandedIds.value = [...expandedIds.value, id]
  colorFocusId.value = id
}

function addPulse(signal: GoSignal) {
  if (!signal.pulses) return
  const last = signal.pulses[signal.pulses.length - 1]
  const firstH = last ? last.secondH + 1 : 0
  signal.pulses.push({ firstH, firstUs: 0.5, secondH: firstH + 1, secondUs: 0.5 })
}

function addSignal() {
  if (signals.value.length >= MAX_SIGNALS) return
  const kind = newSignalKind.value
  const fallback = kind === 'stv' ? 'STV' : kind === 'estv' ? 'ESTV' : kind === 'vgh' ? 'VGH' : kind === 'vgl' ? 'VGL' : 'CLK'
  const name = newSignalName.value.trim() || `${fallback}-${signals.value.length + 1}`
  const color = SIGNAL_COLORS[signals.value.length % SIGNAL_COLORS.length]
  const signal = createSignal(nextId.value++, kind, name, color)
  signals.value.push(signal)
  newSignalName.value = ''
  expandedIds.value = [...expandedIds.value, signal.id]
}

function removeSignal(id: number) {
  signals.value = signals.value.filter((signal) => signal.id !== id)
}

function restorePresets() {
  signals.value = presetSignals()
  nextId.value = signals.value.length + 1
  expandedIds.value = []
  clearCursors()
}

function moveSignal(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= signals.value.length) return
  const list = signals.value.slice()
  const [item] = list.splice(index, 1)
  list.splice(target, 0, item)
  signals.value = list
  clearCursors()
}

const dragId = ref<number | null>(null)
const dropTargetId = ref<number | null>(null)
const dropAfter = ref(false)

function resetDragState() {
  dragId.value = null
  dropTargetId.value = null
  dropAfter.value = false
}

function onDragStart(id: number, event: DragEvent) {
  dragId.value = id
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(id))
  }
}

function onDragOver(id: number, event: DragEvent) {
  if (dragId.value === null || dragId.value === id) return
  dropTargetId.value = id
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropAfter.value = event.clientY > rect.top + rect.height / 2
}

function onDrop(id: number) {
  const from = dragId.value
  if (from === null || from === id) {
    resetDragState()
    return
  }
  const fromIndex = signals.value.findIndex((signal) => signal.id === from)
  if (fromIndex < 0) {
    resetDragState()
    return
  }
  const [item] = signals.value.splice(fromIndex, 1)
  const targetIndex = signals.value.findIndex((signal) => signal.id === id)
  const insertAt = (targetIndex < 0 ? signals.value.length : targetIndex) + (dropAfter.value ? 1 : 0)
  signals.value.splice(insertAt, 0, item)
  clearCursors()
  resetDragState()
}

onMounted(() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const data = JSON.parse(raw)
      const project = normalizeProject(data)
      if (project) {
        applyProject(project, false)
        projectName.value = typeof data?.name === 'string' && data.name.trim() ? data.name : 'GOA 时序项目'
      }
    }
  } catch {
    /* 忽略本地配置读取失败 */
  }
  loadStashTime()
  fitToWidth()
  // 容器宽度随浏览器窗口 / 页面宽度模式变化时，自动重新适应宽度（手动缩放过则不覆盖）
  if (chartWrap.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (autoFit.value) fitToWidth()
    })
    resizeObserver.observe(chartWrap.value)
  }
  // 右侧卡片高度变化（信号增减、测量面板展开等）时，同步左列高度
  if (typeof ResizeObserver !== 'undefined') {
    heightObserver = new ResizeObserver(() => syncHeights())
    if (chartCardEl.value) heightObserver.observe(chartCardEl.value)
    if (controlsEl.value) heightObserver.observe(controlsEl.value)
    // 卡片被 stretch 时盒子高度不变，必须同时观察内容层才能感知信号增减
    if (chartWrap.value) heightObserver.observe(chartWrap.value)
  }
  window.addEventListener('resize', syncHeights)
  syncHeights()
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  heightObserver?.disconnect()
  heightObserver = null
  window.removeEventListener('resize', syncHeights)
})

watch([frame, signals, display, projectName], () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      format: 'goa-timing-project',
      version: 2,
      name: projectName.value,
      frame: frame.value,
      signals: signals.value,
      display: display.value,
      view: { hWidth: hWidth.value },
    }))
  } catch {
    /* 忽略本地配置写入失败 */
  }
}, { deep: true })

/** 信号顺序 / 数量变化时，测量锚点里的 laneIndex 会失效，清掉标尺 */
watch(() => signals.value.map((signal) => signal.id).join(','), () => clearCursors())
</script>

<template>
  <section class="tool-page goa-page">
    <RouterLink class="back-link" to="/">← 返回工具中心</RouterLink>
    <div class="tool-page-header">
      <p class="eyebrow">DISPLAY ENGINEERING</p>
      <h1>GOA时序<span>生成器</span></h1>
      <p>输入分辨率、刷新率与 VBP/VFP 自动计算 1H 时间，配置 STV / ESTV / CLK 信号参数，生成整帧 GOA 时序图。</p>
    </div>

    <div class="goa-layout">
      <div ref="controlsEl" class="goa-controls" :style="controlsHeight ? { height: controlsHeight + 'px' } : null">
        <div class="goa-panel goa-project-panel">
          <div class="goa-panel-heading">
            <h3>项目时序文件</h3>
            <span class="goa-project-status" :class="{ 'is-message': !!projectMessage }">{{ projectMessage || '配置自动保存在本机浏览器' }}</span>
          </div>
          <label class="goa-project-name">项目名称
            <input v-model="projectName" type="text" placeholder="例如：XX 项目 120Hz GOA" />
          </label>
          <div class="goa-project-actions">
            <button type="button" class="secondary-button" @click="saveProject">↓ 保存项目时序</button>
            <button type="button" class="secondary-button" @click="openProjectFile">↑ 加载项目时序</button>
            <input ref="fileInput" type="file" accept=".json,application/json" class="goa-hidden-input" @change="onProjectFileChange" />
          </div>
          <div class="goa-stash-row">
            <button type="button" class="secondary-button goa-stash-button" @click="stashParams">暂存参数</button>
            <button type="button" class="secondary-button" :disabled="!stashTime" @click="restoreStash">恢复暂存</button>
            <span class="goa-stash-time">{{ stashTime ? `最近暂存 ${stashTime}` : '尚未暂存' }}</span>
          </div>
          <p class="goa-hint">保存为 .json 文件，可跨设备分享；「暂存参数」在本机留存一份快照，刷新后点「恢复暂存」即可还原，适合临时调参防丢失。</p>
        </div>

        <div class="goa-panel">
          <h3>帧参数</h3>
          <div class="goa-frame-grid">
            <label>H 分辨率
              <input v-model.number="frame.resH" type="number" min="1" step="1" />
            </label>
            <label>V 分辨率
              <input v-model.number="frame.resV" type="number" min="1" step="1" />
            </label>
            <label>刷新率（Hz）
              <input v-model.number="frame.refreshRate" type="number" min="1" step="1" />
            </label>
            <label>VBP（H）
              <input v-model.number="frame.vbp" type="number" min="0" step="1" />
            </label>
            <label>VFP（H）
              <input v-model.number="frame.vfp" type="number" min="0" step="1" />
            </label>
          </div>
          <div class="goa-frame-info">
            <div>Vactive 行数<strong>{{ Math.round(frame.resV) }} H</strong></div>
            <div>一帧行数<strong>{{ totalH }} H</strong></div>
            <div>1H 时间<strong>{{ hUs.toFixed(3) }} us</strong></div>
            <div>帧时间<strong>{{ frameMs.toFixed(3) }} ms</strong></div>
          </div>
          <p class="goa-hint">1H = 1 /（刷新率 × 一帧行数），Vactive = V 分辨率。H 分辨率不参与 1H 计算。</p>
        </div>

        <div class="goa-panel goa-signals-panel">
          <div class="goa-panel-heading">
            <h3>信号列表（{{ signals.length }}）</h3>
            <button type="button" class="goa-text-action" @click="restorePresets">恢复预设</button>
          </div>
          <p class="goa-hint goa-sort-hint">拖动卡片左侧 ⠿ 可调整信号在预览图中的上下顺序；点色块可展开并选择主题色或自定义颜色。</p>
          <div ref="listEl" class="goa-signal-list">
            <div
              v-for="(signal, signalIndex) in signals"
              :key="signal.id"
              class="goa-signal-card"
              :class="{
                'goa-signal-disabled': !signal.enabled,
                'is-dragging': dragId === signal.id,
                'is-drop-target': dropTargetId === signal.id && dragId !== signal.id,
                'is-before': dropTargetId === signal.id && dragId !== signal.id && !dropAfter,
                'is-after': dropTargetId === signal.id && dragId !== signal.id && dropAfter,
              }"
              @dragover.prevent="onDragOver(signal.id, $event)"
              @drop.prevent="onDrop(signal.id)"
            >
              <div class="goa-signal-header" @click="toggleExpand(signal.id)">
                <span
                  class="goa-drag-handle"
                  draggable="true"
                  title="拖动调整顺序"
                  @click.stop
                  @dragstart="onDragStart(signal.id, $event)"
                  @dragend="resetDragState"
                >⠿</span>
                <input v-model="signal.enabled" type="checkbox" :aria-label="`${signal.name} 启用`" @click.stop />
                <button
                  type="button"
                  class="goa-color-swatch"
                  :style="{ background: signal.color }"
                  :title="`点击选择 ${signal.name} 的颜色`"
                  :aria-label="`${signal.name} 颜色，当前 ${signal.color}`"
                  @click.stop="focusColor(signal.id)"
                ></button>
                <input v-model="signal.name" type="text" class="goa-name-input" :aria-label="`${signal.name} 名称`" @click.stop />
                <span class="goa-kind-tag" :class="`kind-${signal.kind}`">{{ KIND_LABELS[signal.kind] }}</span>
                <button
                  type="button"
                  class="goa-chevron"
                  :class="{ 'is-open': expandedIds.includes(signal.id) }"
                  :aria-label="`${expandedIds.includes(signal.id) ? '收起' : '展开'} ${signal.name} 参数`"
                  :aria-expanded="expandedIds.includes(signal.id)"
                  @click.stop="toggleExpand(signal.id)"
                >▸</button>
                <button type="button" class="goa-delete-button" :aria-label="`删除 ${signal.name}`" @click.stop="removeSignal(signal.id)">×</button>
              </div>

              <div v-if="expandedIds.includes(signal.id)" class="goa-signal-body">
                <div class="goa-color-row" :class="{ 'is-focused': colorFocusId === signal.id }">
                  <span class="goa-color-row-label">信号颜色</span>
                  <label class="goa-custom-color">自定义<input v-model="signal.color" type="color" class="goa-color-input" :aria-label="`${signal.name} 自定义颜色`" /></label>
                  <div class="goa-color-swatches">
                    <button
                      v-for="themeColor in THEME_COLORS"
                      :key="themeColor"
                      type="button"
                      class="goa-theme-swatch"
                      :class="{ 'is-selected': signal.color.toLowerCase() === themeColor }"
                      :style="{ background: themeColor }"
                      :title="themeColor"
                      :aria-label="`设为 ${themeColor}`"
                      @click="signal.color = themeColor"
                    ></button>
                  </div>
                  <div class="goa-color-swatches">
                    <button
                      v-for="standardColor in STANDARD_COLORS"
                      :key="standardColor"
                      type="button"
                      class="goa-theme-swatch"
                      :class="{ 'is-selected': signal.color.toLowerCase() === standardColor }"
                      :style="{ background: standardColor }"
                      :title="standardColor"
                      :aria-label="`设为 ${standardColor}`"
                      @click="signal.color = standardColor"
                    ></button>
                  </div>
                </div>
                <div class="goa-signal-topbar">
                  <label v-if="signal.kind === 'stv' || signal.kind === 'estv'" class="goa-start-level">起始电平
                    <select v-model="signal.startHigh">
                      <option :value="false">低 VGL（默认）</option>
                      <option :value="true">高 VGH（反向）</option>
                    </select>
                  </label>
                  <span v-else-if="signal.kind === 'clk'" class="goa-clk-polarity">CLK 极性由沿先后决定</span>
                  <span v-else class="goa-clk-polarity">恒定电平，无跳变沿</span>
                  <span class="goa-order-info">{{ signalIndex + 1 }} / {{ signals.length }}</span>
                  <button type="button" class="goa-order-button" :disabled="signalIndex === 0" title="上移" @click="moveSignal(signalIndex, -1)">↑</button>
                  <button type="button" class="goa-order-button" :disabled="signalIndex === signals.length - 1" title="下移" @click="moveSignal(signalIndex, 1)">↓</button>
                </div>
                <p v-if="signal.kind === 'stv' || signal.kind === 'estv'" class="goa-hint goa-polarity-hint">
                  起始{{ signal.startHigh ? '高电平：第一个沿为下降沿，脉冲 / 有效段为低电平' : '低电平：第一个沿为上升沿，脉冲 / 有效段为高电平' }}。极性切换后下面的沿标签会同步变化。
                </p>

                <template v-if="signal.kind === 'stv'">
                  <div v-for="(pulse, pulseIndex) in signal.pulses" :key="pulseIndex" class="goa-pulse-row">
                    <span class="goa-pulse-label">Pulse {{ pulseIndex + 1 }}</span>
                    <label>{{ signal.startHigh ? '下降 H' : '上升 H' }}<input v-model.number="pulse.firstH" type="number" min="0" step="1" /></label>
                    <label>偏移 us<input v-model.number="pulse.firstUs" type="number" min="0" step="0.1" /></label>
                    <label>{{ signal.startHigh ? '上升 H' : '下降 H' }}<input v-model.number="pulse.secondH" type="number" min="0" step="1" /></label>
                    <label>偏移 us<input v-model.number="pulse.secondUs" type="number" min="0" step="0.1" /></label>
                    <button type="button" class="goa-mini-delete" aria-label="删除该脉冲" @click="signal.pulses?.splice(pulseIndex, 1)">×</button>
                  </div>
                  <button type="button" class="secondary-button goa-add-pulse" @click="addPulse(signal)">+ 添加脉冲</button>
                </template>

                <template v-else-if="signal.kind === 'estv'">
                  <div class="goa-field-grid">
                    <label>{{ signal.startHigh ? '首个下降沿 H' : '首个上升沿 H' }}<input v-model.number="signal.firstEdgeH" type="number" min="0" step="1" /></label>
                    <label>H 内偏移 us<input v-model.number="signal.firstEdgeUs" type="number" min="0" step="0.1" /></label>
                    <label>脉冲间隔（H）<input v-model.number="signal.intervalH" type="number" min="0" step="1" /></label>
                    <label>脉冲数量<input v-model.number="signal.pulseCount" type="number" min="1" step="1" /></label>
                    <label>脉宽 H<input v-model.number="signal.widthH" type="number" min="0" step="1" /></label>
                    <label>脉宽偏移 us<input v-model.number="signal.widthUs" type="number" min="0" step="0.1" /></label>
                  </div>
                  <p class="goa-hint">第 k 个脉冲首沿 = 首个{{ signal.startHigh ? '下降沿' : '上升沿' }} + k × 间隔，均匀分布。</p>
                </template>

                <template v-else-if="signal.kind === 'clk'">
                  <div class="goa-field-grid">
                    <label>周期（H）
                      <select v-model.number="signal.periodH">
                        <option :value="2">2H</option>
                        <option :value="4">4H</option>
                        <option :value="8">8H</option>
                        <option :value="1">1H</option>
                        <option :value="16">16H</option>
                      </select>
                    </label>
                    <label>下降沿 H<input v-model.number="signal.fallH" type="number" min="0" step="1" /></label>
                    <label>H 内偏移 us<input v-model.number="signal.fallUs" type="number" min="0" step="0.1" /></label>
                    <label>上升沿 H<input v-model.number="signal.riseH" type="number" min="0" step="1" /></label>
                    <label>H 内偏移 us<input v-model.number="signal.riseUs" type="number" min="0" step="0.1" /></label>
                  </div>
                  <p class="goa-hint">在一个周期内填下降沿与上升沿位置（相对每行 Hsync 的 H + us），两者谁先到即决定帧首电平；整帧按周期重复。</p>
                </template>

                <template v-else>
                  <div class="goa-constant-level" :class="signal.kind === 'vgh' ? 'is-high' : 'is-low'">
                    <span class="goa-constant-badge">{{ signal.kind === 'vgh' ? 'VGH' : 'VGL' }}</span>
                    <span>整帧恒定为{{ signal.kind === 'vgh' ? '高电平' : '低电平' }}，无跳变沿，无需设置时序参数。</span>
                  </div>
                </template>
              </div>
            </div>
          </div>

          <div class="goa-add-row">
            <input v-model="newSignalName" type="text" placeholder="信号名（可留空）" />
            <select v-model="newSignalKind">
              <option value="stv">STV · 逐个脉冲</option>
              <option value="estv">ESTV · 均匀多脉冲</option>
              <option value="clk">CLK · 周期时钟</option>
              <option value="vgh">VGH · 恒高电平</option>
              <option value="vgl">VGL · 恒低电平</option>
            </select>
            <button type="button" class="secondary-button" :disabled="signals.length >= MAX_SIGNALS" @click="addSignal">添加</button>
          </div>
        </div>
      </div>

      <div ref="chartCardEl" class="goa-chart-card">
        <div class="preview-header">
          <span>GOA 时序图</span>
          <small v-if="hUs > 0">1H = {{ hUs.toFixed(3) }} us · 帧时间 {{ frameMs.toFixed(3) }} ms · {{ hColumns.length }} 个 H 展开显示</small>
        </div>

        <div class="goa-display-bar">
          <div v-for="region in displayRegions" :key="region.key" class="goa-display-row">
            <strong :style="{ color: region.color }">{{ region.label }}</strong>
            <span>从第</span>
            <input v-model.number="display[region.key].headStart" type="number" min="1" step="1" :aria-label="`${region.label} 起始 H`" />
            <span>H 起显示</span>
            <input v-model.number="display[region.key].headCount" type="number" min="0" max="60" step="1" :aria-label="`${region.label} 显示个数`" />
            <span>H，末尾再加</span>
            <input v-model.number="display[region.key].tailCount" type="number" min="0" max="60" step="1" :aria-label="`${region.label} 末尾显示个数`" />
            <span>H</span>
          </div>
          <p class="goa-hint">其余 H 折叠为省略列（⋯）；图中每 H 两侧的竖直虚线即 Hsync（H 分界）。滚轮以鼠标为中心缩放，按住拖动可平移，放大后每列自动标 blank / Row 编号。</p>
        </div>

        <div class="goa-view-bar">
          <button type="button" class="secondary-button" @click="zoom(1 / 1.25)">− 缩小</button>
          <button type="button" class="secondary-button" @click="zoom(1.25)">+ 放大</button>
          <button type="button" class="secondary-button" @click="fitToWidth">适应宽度</button>
          <button type="button" class="secondary-button" @click="restoreDisplay">恢复默认分段</button>
          <button
            type="button"
            class="secondary-button goa-measure-button"
            :class="{ 'is-active': measureOn }"
            :aria-pressed="measureOn"
            @click="toggleMeasure"
          >{{ measureOn ? '退出测量' : '测量工具' }}</button>
          <button
            type="button"
            class="secondary-button"
            :class="{ 'is-active': showEdgeAnnotations }"
            :aria-pressed="showEdgeAnnotations"
            @click="showEdgeAnnotations = !showEdgeAnnotations"
          >{{ showEdgeAnnotations ? '隐藏边沿偏移' : '显示边沿偏移' }}</button>
          <span class="goa-zoom-level">每 H {{ hWidth.toFixed(1) }} px · {{ showLabels ? '已显示行号' : '放大后显示行号' }}</span>
          <div class="goa-export-group" role="group" aria-label="导出时序图">
            <span class="goa-export-label">导出</span>
            <button type="button" class="secondary-button goa-export" @click="exportHtml">HTML</button>
            <button type="button" class="secondary-button goa-export" @click="exportPng">PNG</button>
            <button type="button" class="secondary-button goa-export" title="在打印窗口选择「另存为 PDF」，得到矢量 PDF" @click="exportPdf">PDF</button>
          </div>
        </div>

        <div class="goa-measure-panel" :class="{ 'is-active': measureOn }">
          <span v-if="!measureOn">
            竖直虚线 = Hsync（H 分界）。开启「测量工具」并放大预览图后，可吸附上升 / 下降沿与 Hsync 虚线，读取脉宽、边沿间距及边沿到左右虚线的距离。
          </span>
          <div v-else class="goa-measure-content">
            <div class="goa-measure-toolbar">
              <button type="button" class="secondary-button" @click="clearCursors">清除标尺</button>
              <span class="goa-measure-tip">点上升 / 下降沿 = 读脉宽 + 到左右 Hsync 虚线的距离；点虚线 = 定标尺；再点一次 = 两点时间差。放大后吸附更准。</span>
            </div>
            <div class="goa-measure-rows">
              <div v-for="(row, index) in measureRows" :key="index" class="goa-measure-row" :class="{ 'is-emphasis': row.emphasis }">
                <span>{{ row.label }}</span><strong>{{ row.value }}</strong>
              </div>
            </div>
          </div>
        </div>

        <div
          ref="chartWrap"
          class="goa-chart-wrap"
          :class="{ 'goa-dragging': dragging, 'goa-measuring': measureOn }"
          @wheel.prevent="onWheel"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @pointerleave="onPointerLeave"
        >
          <svg ref="svgEl" :viewBox="`0 0 ${chartWidth} ${chartHeight}`" :width="chartWidth" :height="chartHeight" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="GOA 时序图">
            <rect x="0" y="0" :width="chartWidth" :height="chartHeight" fill="#0d1929" />

            <g v-for="band in regionBands" :key="`band-${band.key}`">
              <rect :x="band.x" :y="bandTop" :width="band.w" :height="bandH" :fill="band.fill" />
              <text v-if="band.w > 70" :x="band.x + band.w / 2" :y="bandTop + 16" text-anchor="middle" :fill="band.color" font-size="12">{{ band.label }}</text>
            </g>

            <g v-for="column in gapColumns" :key="`gap-${column.key}`">
              <rect :x="column.x" :y="bandTop + bandH" :width="column.w" :height="chartHeight - axisH - bandTop - bandH" fill="rgba(242, 200, 121, 0.06)" />
              <line :x1="column.x" :x2="column.x" :y1="bandTop" :y2="lanesBottom" stroke="#3a4a63" stroke-width="1" stroke-dasharray="3 3" />
              <line :x1="column.x + column.w" :x2="column.x + column.w" :y1="bandTop" :y2="lanesBottom" stroke="#3a4a63" stroke-width="1" stroke-dasharray="3 3" />
              <text :x="column.x + column.w / 2" :y="bandTop + bandH + 15" text-anchor="middle" fill="#f2c879" font-size="15">⋯</text>
              <text v-if="column.w >= 46" :x="column.x + column.w / 2" :y="waveTop + 11" text-anchor="middle" fill="#8c7a52" font-size="10">省略 {{ column.omitted }}H</text>
            </g>

            <g v-for="column in hColumns" :key="`h-${column.key}`">
              <line :x1="column.x" :x2="column.x" :y1="bandTop + bandH" :y2="lanesBottom" stroke="#223149" stroke-width="1" stroke-dasharray="3 4" />
              <line :x1="column.x + column.w" :x2="column.x + column.w" :y1="bandTop + bandH" :y2="lanesBottom" stroke="#223149" stroke-width="1" stroke-dasharray="3 4" />
              <text v-if="showLabels" :x="column.x + column.w / 2" :y="bandTop + bandH + 15" text-anchor="middle" fill="#98a8bf" font-size="11">{{ column.label }}</text>
            </g>

            <line v-if="activeBoundary !== null" :x1="activeBoundary" :x2="activeBoundary" :y1="bandTop" :y2="lanesBottom" stroke="#f2c879" stroke-width="1.2" opacity="0.5" />

            <g v-for="lane in lanes" :key="`lane-${lane.signal.id}`">
              <text :x="padL - 10" :y="laneTop(lane.index) + laneH / 2 + 4" text-anchor="end" :fill="lane.signal.color" font-size="12">{{ lane.signal.name }}</text>
              <line :x1="padL" :x2="chartWidth - padR" :y1="laneTop(lane.index) + laneH - 4" :y2="laneTop(lane.index) + laneH - 4" stroke="#1b2c42" stroke-width="1" />
              <path :d="laneSolidPath(lane)" fill="none" :stroke="lane.signal.color" stroke-width="1.8" stroke-linejoin="round" />
              <path :d="laneGapPath(lane)" fill="none" :stroke="lane.signal.color" stroke-width="1.4" stroke-dasharray="4 4" opacity="0.4" />
              <circle v-for="(point, pointIndex) in laneEdgePoints(lane)" :key="pointIndex" :cx="point.x" :cy="point.y" r="2.3" :fill="lane.signal.color" />
            </g>

            <g class="goa-edge-annotations" aria-hidden="true">
              <g v-for="(note, noteIndex) in edgeAnnotations" :key="`note-${noteIndex}`">
                <text
                  :x="note.x"
                  :y="note.y"
                  text-anchor="middle"
                  :fill="note.color"
                  font-size="9"
                  font-family="Consolas, monospace"
                  :opacity="0.95"
                >{{ note.text }}</text>
              </g>
            </g>

            <g v-for="(tick, tickIndex) in timeTicks" :key="`tick-${tickIndex}`">
              <text :x="tick.x" :y="chartHeight - 20" text-anchor="middle" fill="#71839d" font-size="10">{{ tick.text }}</text>
            </g>
            <text :x="padL / 2" :y="chartHeight - 20" text-anchor="middle" fill="#8191aa" font-size="10">t / ms</text>
            <text :x="(chartWidth + padL) / 2" :y="chartHeight - 5" text-anchor="middle" fill="#8191aa" font-size="11">帧时间 {{ frameMs.toFixed(3) }} ms · 1H = {{ hUs.toFixed(3) }} us · 竖直虚线 = Hsync（H 分界）· ⋯ 为折叠的 H</text>

            <g v-if="measureOn" class="goa-measure-layer">
              <template v-if="span">
                <rect :x="span.x1" :y="bandTop + bandH" :width="span.w" :height="lanesBottom - bandTop - bandH" fill="rgba(110, 231, 210, 0.06)" />
                <text :x="span.cx" :y="lanesBottom + 12" text-anchor="middle" fill="#9be9dc" font-size="11" font-family="Consolas, monospace">Δ {{ deltaUs.toFixed(3) }} us</text>
                <line :x1="span.x1" :x2="span.x2" :y1="lanesBottom + 22" :y2="lanesBottom + 22" stroke="#6ee7d2" stroke-width="1" opacity="0.75" />
                <polygon :points="arrowLeftPoints(span.x1)" fill="#6ee7d2" opacity="0.9" />
                <polygon :points="arrowRightPoints(span.x2)" fill="#6ee7d2" opacity="0.9" />
              </template>
              <g v-for="cursor in cursorVisuals" :key="`cursor-${cursor.tag}`">
                <line :x1="cursor.x" :x2="cursor.x" :y1="16" :y2="lanesBottom" :stroke="cursor.color" stroke-width="1.3" opacity="0.9" />
                <rect :x="cursor.x - 9" :y="1" width="18" height="15" rx="3" :fill="cursor.color" />
                <text :x="cursor.x" :y="12" text-anchor="middle" fill="#0d1929" font-size="10" font-weight="700">{{ cursor.tag }}</text>
              </g>
            </g>

            <g v-if="measureOn" class="goa-hover-preview">
              <template v-if="hoverSnapVisual">
                <line v-if="!hoverSnapVisual.isEdge" :x1="hoverSnapVisual.x" :x2="hoverSnapVisual.x" :y1="bandTop" :y2="lanesBottom" :stroke="hoverSnapVisual.color" stroke-width="1.4" stroke-dasharray="4 3" opacity="0.9" />
                <circle v-else :cx="hoverSnapVisual.x" :cy="hoverSnapVisual.y ?? 0" r="6" fill="none" :stroke="hoverSnapVisual.color" stroke-width="1.6" />
                <template v-if="hoverSnapVisual.isEdge">
                  <rect :x="hoverSnapVisual.x + 7" :y="(hoverSnapVisual.y ?? 0) - 20" :width="hoverSnapVisual.label.length * 7 + 10" height="15" rx="3" fill="#0d1929" opacity="0.92" />
                  <text :x="hoverSnapVisual.x + 12" :y="(hoverSnapVisual.y ?? 0) - 9" :fill="hoverSnapVisual.color" font-size="10">{{ hoverSnapVisual.label }}</text>
                </template>
              </template>
            </g>
          </svg>
        </div>

        <div v-if="issues.length > 0" class="goa-issues">
          <strong>参数提示</strong>
          <p v-for="(issue, index) in issues" :key="index">{{ issue.signalName }}：{{ issue.message }}</p>
        </div>
      </div>
    </div>
  </section>
</template>
