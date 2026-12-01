export type SignalKind = 'stv' | 'estv' | 'clk' | 'vgh' | 'vgl'

export interface FrameConfig {
  /** H 方向分辨率（不参与 1H 计算，仅作记录） */
  resH: number
  /** V 方向分辨率 = Vactive 行数 */
  resV: number
  /** 刷新率 Hz */
  refreshRate: number
  /** VBP 行数 */
  vbp: number
  /** VFP 行数 */
  vfp: number
}

/**
 * 一个脉冲：首沿 / 次沿，都用「H 序号 + H 内 us 偏移」定位。
 * 起始低电平（默认）：首沿 = 上升沿，次沿 = 下降沿（高电平脉冲）
 * 起始高电平（反向）：首沿 = 下降沿，次沿 = 上升沿（低电平脉冲）
 */
export interface PulseSpec {
  firstH: number
  firstUs: number
  secondH: number
  secondUs: number
}

export interface GoSignal {
  id: number
  name: string
  kind: SignalKind
  color: string
  enabled: boolean
  /** 帧起始（t=0）电平：true = 高 VGH（信号反向），false = 低 VGL（默认） */
  startHigh: boolean
  /** stv：逐个设定的脉冲 */
  pulses?: PulseSpec[]
  /** estv：首个边沿位置 */
  firstEdgeH?: number
  firstEdgeUs?: number
  intervalH?: number
  pulseCount?: number
  widthH?: number
  widthUs?: number
  /** clk：周期；一个周期内上升沿 / 下降沿的位置（相对每行 Hsync 的 H + H 内 us） */
  periodH?: number
  riseH?: number
  riseUs?: number
  fallH?: number
  fallUs?: number
}

export interface WaveEdge {
  timeUs: number
  toHigh: boolean
  /** 所属周期序号：CLK/ESTV 为第几个周期，STV 为第几个脉冲；标注时周期信号只标 0 */
  cycle?: number
}

export interface Waveform {
  signal: GoSignal
  startLevel: boolean
  edges: WaveEdge[]
}

export interface TimingIssue {
  signalName: string
  message: string
}

export const KIND_LABELS: Record<SignalKind, string> = {
  stv: 'STV · 逐个脉冲',
  estv: 'ESTV · 均匀多脉冲',
  clk: 'CLK · 周期时钟',
  vgh: 'VGH · 恒高',
  vgl: 'VGL · 恒低',
}

export const SIGNAL_COLORS = [
  '#6ee7d2',
  '#f2c879',
  '#8bb8ff',
  '#e89bea',
  '#ff8c8c',
  '#a6d981',
  '#f5a86b',
  '#8ed1e0',
  '#c9b8ff',
  '#f2a3c8',
]

export interface ThemeSwatch {
  label: string
  color: string
}

export interface ThemeColorGroup {
  name: string
  swatches: ThemeSwatch[]
}

/** 按与白色的混合比例生成淡色：20% = 原色 80% + 白 20% */
function tint(hex: string, whiteRatio: number): string {
  const value = hex.replace('#', '')
  const mix = (offset: number) =>
    Math.round(parseInt(value.slice(offset, offset + 2), 16) * (1 - whiteRatio) + 255 * whiteRatio)
      .toString(16)
      .padStart(2, '0')
  return `#${mix(0)}${mix(2)}${mix(4)}`
}

/** Office 风格主题色：8 种基色，每色下附 4 档淡色 */
export const THEME_COLOR_GROUPS: ThemeColorGroup[] = [
  ['蓝色', '#1F6FC4'],
  ['橙色', '#D9772B'],
  ['灰色', '#6E7C8C'],
  ['金色', '#C8A028'],
  ['深蓝', '#2E6E9E'],
  ['绿色', '#3A9E73'],
  ['紫色', '#8159B8'],
  ['红色', '#C0504D'],
].map(([name, hex]) => ({
  name,
  swatches: [
    { label: name, color: hex },
    { label: `${name}·淡色20%`, color: tint(hex, 0.2) },
    { label: `${name}·淡色40%`, color: tint(hex, 0.4) },
    { label: `${name}·淡色60%`, color: tint(hex, 0.6) },
    { label: `${name}·淡色80%`, color: tint(hex, 0.8) },
  ],
}))

const nz = (value: unknown): number => {
  const x = Number(value)
  return Number.isFinite(x) ? x : 0
}

const numOr = (value: unknown, fallback: number): number => {
  const x = Number(value)
  return Number.isFinite(x) ? x : fallback
}

export function totalLines(cfg: FrameConfig): number {
  return Math.max(1, Math.round(nz(cfg.vbp) + nz(cfg.resV) + nz(cfg.vfp)))
}

export function lineTimeUs(cfg: FrameConfig): number {
  const refresh = nz(cfg.refreshRate)
  return refresh > 0 ? 1e6 / (refresh * totalLines(cfg)) : 0
}

export function frameTimeUs(cfg: FrameConfig): number {
  const refresh = nz(cfg.refreshRate)
  return refresh > 0 ? 1e6 / refresh : 0
}

export function createSignal(id: number, kind: SignalKind, name: string, color: string): GoSignal {
  const base: GoSignal = { id, name, kind, color, enabled: true, startHigh: false }
  // 恒定电平信号：整帧保持高或低，无需时序参数
  if (kind === 'vgh' || kind === 'vgl') {
    return { ...base, kind, startHigh: kind === 'vgh' }
  }
  if (kind === 'stv') {
    return { ...base, kind, pulses: [{ firstH: 0, firstUs: 0.5, secondH: 1, secondUs: 0.5 }] }
  }
  if (kind === 'estv') {
    return {
      ...base,
      kind,
      firstEdgeH: 0,
      firstEdgeUs: 0.5,
      intervalH: 60,
      pulseCount: 4,
      widthH: 1,
      widthUs: 0.2,
    }
  }
  return {
    ...base,
    kind: 'clk',
    startHigh: true,
    periodH: 4,
    // 下降沿落在 H0+0.6us，低电平 2H → 上升沿 H2+0.6us
    riseH: 2,
    riseUs: 0.6,
    fallH: 0,
    fallUs: 0.6,
  }
}

export function presetSignals(): GoSignal[] {
  const list: GoSignal[] = []
  const push = (name: string, kind: SignalKind, patch: Partial<GoSignal> = {}) => {
    const signal = createSignal(list.length + 1, kind, name, SIGNAL_COLORS[list.length % SIGNAL_COLORS.length])
    list.push({ ...signal, ...patch })
  }

  push('GSTV', 'stv', { pulses: [{ firstH: 0, firstUs: 0.5, secondH: 1, secondUs: 0.5 }] })
  push('GCK1', 'clk', { periodH: 4, fallH: 1, fallUs: 0.6, riseH: 3, riseUs: 0.6 })
  push('GCB1', 'clk', { periodH: 4, fallH: 3, fallUs: 0.6, riseH: 5, riseUs: 0.6 })
  push('GCK2', 'clk', { periodH: 4, fallH: 0, fallUs: 0.6, riseH: 2, riseUs: 0.6 })
  push('GCB2', 'clk', { periodH: 4, fallH: 2, fallUs: 0.6, riseH: 4, riseUs: 0.6 })
  push('PSTV', 'stv', { pulses: [{ firstH: 8, firstUs: 0, secondH: 10, secondUs: 0 }] })
  push('PCK', 'clk', { periodH: 4, fallH: 0, fallUs: 0.6, riseH: 1, riseUs: 2.0 })
  push('PCB', 'clk', { periodH: 4, fallH: 1, fallUs: 2.0, riseH: 4, riseUs: 0.589 })
  push('NSTV', 'stv', { pulses: [{ firstH: 12, firstUs: 0, secondH: 14, secondUs: 0 }] })
  push('NCK', 'clk', { periodH: 4, fallH: 2, fallUs: 0.6, riseH: 3, riseUs: 2.0 })
  push('NCB', 'clk', { periodH: 4, fallH: 3, fallUs: 2.0, riseH: 6, riseUs: 0.589 })
  push('HSTV', 'stv', { pulses: [{ firstH: 16, firstUs: 0, secondH: 18, secondUs: 0 }] })
  push('HCK', 'clk', { periodH: 4, fallH: 4, fallUs: 0.6, riseH: 5, riseUs: 2.0 })
  push('HCB', 'clk', { periodH: 4, fallH: 5, fallUs: 2.0, riseH: 8, riseUs: 0.589 })
  push('ESTV', 'estv', { firstEdgeH: 24, firstEdgeUs: 0.5, intervalH: 60, pulseCount: 4, widthH: 1, widthUs: 0.2 })
  push('ECK', 'clk', { periodH: 4, fallH: 26, fallUs: 0.6, riseH: 27, riseUs: 2.0 })
  push('ECB', 'clk', { periodH: 4, fallH: 27, fallUs: 2.0, riseH: 30, riseUs: 0.589 })
  return list
}

/** 把单个信号展开成一帧内的电平跳变沿（时间单位 us，范围 [0, frameUs]） */
export function buildWaveform(signal: GoSignal, cfg: FrameConfig): { wave: Waveform; issues: TimingIssue[] } {
  const hUs = lineTimeUs(cfg)
  const frameUs = frameTimeUs(cfg)
  const issues: TimingIssue[] = []
  const edges: WaveEdge[] = []
  const at = (h: unknown, us: unknown) => nz(h) * hUs + nz(us)
  const startHigh = signal.startHigh === true
  let startLevel = startHigh
  /** 首沿必然跳到与起始电平相反的电平；次沿再跳回来 */
  const firstToHigh = !startHigh
  const secondToHigh = startHigh
  const firstLabel = startHigh ? '下降沿' : '上升沿'
  const secondLabel = startHigh ? '上升沿' : '下降沿'

  if (!Number.isFinite(hUs) || hUs <= 0 || frameUs <= 0) {
    return { wave: { signal, startLevel, edges }, issues }
  }

  if (signal.kind === 'stv') {
    const pulses = signal.pulses ?? []
    pulses.forEach((pulse, index) => {
      const first = at(pulse.firstH, pulse.firstUs)
      const second = at(pulse.secondH, pulse.secondUs)
      if (second <= first) {
        issues.push({ signalName: signal.name, message: `Pulse ${index + 1}：${secondLabel}不晚于${firstLabel}（次沿 ≤ 首沿），该脉冲被忽略` })
        return
      }
      if (first >= frameUs || second <= 0) {
        issues.push({ signalName: signal.name, message: `Pulse ${index + 1}：完全在一帧范围之外，该脉冲被忽略` })
        return
      }
      if (second > frameUs) {
        issues.push({ signalName: signal.name, message: `Pulse ${index + 1}：次沿超出帧尾，波形在帧尾被截断` })
      }
      edges.push({ timeUs: Math.max(0, first), toHigh: firstToHigh, cycle: index })
      edges.push({ timeUs: Math.min(frameUs, second), toHigh: secondToHigh, cycle: index })
    })
  } else if (signal.kind === 'estv') {
    const t0 = at(signal.firstEdgeH, signal.firstEdgeUs)
    const interval = nz(signal.intervalH) * hUs
    const width = nz(signal.widthH) * hUs + nz(signal.widthUs)
    const count = Math.max(0, Math.round(nz(signal.pulseCount)))
    if (width <= 0) {
      issues.push({ signalName: signal.name, message: '脉冲宽度 ≤ 0，无法生成波形' })
    }
    if (interval <= 0 && count > 1) {
      issues.push({ signalName: signal.name, message: '脉冲间隔 ≤ 0，多个脉冲将重叠' })
    }
    for (let k = 0; k < count; k += 1) {
      const first = t0 + k * interval
      if (first >= frameUs) {
        issues.push({ signalName: signal.name, message: `第 ${k + 1} 个脉冲起已超出一帧，仅绘制前 ${k} 个脉冲` })
        break
      }
      if (width <= 0) break
      const second = Math.min(frameUs, first + width)
      if (first + width > frameUs) {
        issues.push({ signalName: signal.name, message: `第 ${k + 1} 个脉冲超出帧尾，波形在帧尾被截断` })
      }
      edges.push({ timeUs: Math.max(0, first), toHigh: firstToHigh, cycle: k })
      edges.push({ timeUs: second, toHigh: secondToHigh, cycle: k })
    }
  } else if (signal.kind === 'vgh' || signal.kind === 'vgl') {
    // 恒定电平：无跳变沿，整帧保持 startLevel（VGH=高 / VGL=低）
    startLevel = signal.kind === 'vgh'
  } else {
    // 周期内两个边沿：下降沿 @ fall + 上升沿 @ rise（相对每行 Hsync 的 H+us）
    // 两值取模周期得到「周期内相位」，从 t=0 起每隔 periodH 重复；
    // 帧首电平由两个相位谁先到来决定：下降沿先到 → 高，上升沿先到 → 低。
    const periodH = Math.max(1, Math.round(nz(signal.periodH)))
    const period = periodH * hUs
    const fallT = at(signal.fallH, signal.fallUs)
    const riseT = at(signal.riseH, signal.riseUs)

    if (Math.abs(riseT - fallT) < 1e-6) {
      issues.push({ signalName: signal.name, message: '上升沿与下降沿重合，时钟无高低电平变化' })
    }
    if (riseT < 0 || fallT < 0) {
      issues.push({ signalName: signal.name, message: '边沿位置早于帧首，已按帧首截断' })
    }
    const diff = Math.abs(riseT - fallT) % period
    if (diff < 1e-6 || Math.abs(diff - period) < 1e-6) {
      issues.push({ signalName: signal.name, message: `边沿间隔为周期（${periodH}H）整数倍，时钟退化为恒定电平` })
    }

    // 用户填的两个边沿是「第一个周期模板」：谁先到谁是首沿，模板间隔必须 < period。
    // 整个模板每隔 period 平移重复；为覆盖 t=0，向负方向多铺若干周期。
    const fallFirst = fallT <= riseT
    const firstT = fallFirst ? fallT : riseT // 首沿（模板起点）
    const secondT = fallFirst ? riseT : fallT // 次沿
    const firstToHigh = !fallFirst // 首沿是上升沿→跳高；下降沿→跳低

    // k 从足够负开始，保证存在 ≤0 的边沿来定帧首电平
    const kStart = -Math.ceil(firstT / period) - 1
    let level = firstToHigh // 首周期模板起点之前的电平 = 首沿的反面
    for (let k = kStart; ; k += 1) {
      const firstEdge = firstT + k * period
      const secondEdge = secondT + k * period
      // 依次处理本周期两条边沿（first 早于 second，且都在模板内）
      for (const [t, toHigh] of [[firstEdge, firstToHigh], [secondEdge, !firstToHigh]] as Array<[number, boolean]>) {
        if (t <= 0) {
          level = toHigh
          continue
        }
        if (t >= frameUs) continue
        const cycleIndex = Math.max(0, k)
        edges.push({ timeUs: t, toHigh, cycle: cycleIndex })
      }
      if (firstEdge >= frameUs) break
      if (k > totalLines(cfg) * 2 + 10) break
    }
    startLevel = level
  }

  edges.sort((a, b) => a.timeUs - b.timeUs)
  return { wave: { signal, startLevel, edges }, issues }
}

/** 某时刻的电平（高低），边沿有序时用二分查找 */
export function levelAt(wave: Waveform, timeUs: number): boolean {
  let lo = 0
  let hi = wave.edges.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (wave.edges[mid].timeUs <= timeUs) lo = mid + 1
    else hi = mid
  }
  return lo > 0 ? wave.edges[lo - 1].toHigh : wave.startLevel
}

/** 取时间区间 (t0, t1) 内的边沿，避免逐列全量扫描 */
export function edgesBetween(wave: Waveform, t0: number, t1: number): WaveEdge[] {
  let lo = 0
  let hi = wave.edges.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (wave.edges[mid].timeUs <= t0) lo = mid + 1
    else hi = mid
  }
  const result: WaveEdge[] = []
  for (let i = lo; i < wave.edges.length && wave.edges[i].timeUs < t1; i += 1) {
    result.push(wave.edges[i])
  }
  return result
}

/**
 * Hsync（图中竖直虚线 = 每个 H 的分界）边界。
 * 给定帧内任一时刻，返回它所在 H 的左右两条 Hsync 虚线时刻。
 */
export interface HsyncBounds {
  /** 帧内 H 序号（0-based） */
  h: number
  /** 左侧 Hsync（本 H 起点）us */
  leftUs: number
  /** 右侧 Hsync（下一条 H 起点）us */
  rightUs: number
}

export function hsyncBounds(timeUs: number, hUs: number): HsyncBounds {
  if (!(hUs > 0)) return { h: 0, leftUs: 0, rightUs: 0 }
  const h = Math.floor(timeUs / hUs + 1e-9)
  return { h, leftUs: h * hUs, rightUs: (h + 1) * hUs }
}

/** 同一信号上，某个边沿之后的第一个反向边沿（用于量脉宽 / 间隔） */
export function nextOppositeEdge(wave: Waveform, timeUs: number, anchorToHigh: boolean): WaveEdge | null {
  for (const edge of wave.edges) {
    if (edge.timeUs > timeUs + 1e-9 && edge.toHigh === !anchorToHigh) return edge
  }
  return null
}

export type RegionKey = 'vbp' | 'active' | 'vfp'

/** 每个分区要「展开显示」哪些 H，其余折叠成省略号 */
export interface RegionDisplay {
  /** 从本区第几个 H 开始显示（1-based） */
  headStart: number
  /** 从该位置起连续显示几个 H */
  headCount: number
  /** 本区末尾额外显示几个 H */
  tailCount: number
}

export interface DisplayConfig {
  vbp: RegionDisplay
  active: RegionDisplay
  vfp: RegionDisplay
}

export const defaultDisplayConfig = (): DisplayConfig => ({
  vbp: { headStart: 1, headCount: 6, tailCount: 2 },
  active: { headStart: 1, headCount: 6, tailCount: 2 },
  vfp: { headStart: 1, headCount: 4, tailCount: 2 },
})

export interface DisplayColumn {
  key: number
  type: 'h' | 'gap'
  region: RegionKey
  /** 帧内 H 索引（0-based） */
  h?: number
  /** 本区内的序号（1-based），用于 blank / Row 标号 */
  regionIndex?: number
  label?: string
  /** 折叠掉的 H 个数 */
  omitted?: number
  /** 省略段起始的帧内 H 索引 */
  gapStartH?: number
}

/** 把一帧压缩成「可见 H 列 + 省略列」序列 */
export function buildColumns(cfg: FrameConfig, display: DisplayConfig): DisplayColumn[] {
  const vbp = Math.max(0, Math.round(nz(cfg.vbp)))
  const active = Math.max(1, Math.round(nz(cfg.resV)))
  const vfp = Math.max(0, Math.round(nz(cfg.vfp)))
  const defs: Array<{ key: RegionKey; startH: number; count: number; setting: RegionDisplay }> = [
    { key: 'vbp', startH: 0, count: vbp, setting: display.vbp },
    { key: 'active', startH: vbp, count: active, setting: display.active },
    { key: 'vfp', startH: vbp + active, count: vfp, setting: display.vfp },
  ]
  const columns: DisplayColumn[] = []
  const labelFor = (key: RegionKey, index: number) => (key === 'active' ? `Row ${index}` : `blank ${index}`)
  const pushH = (region: typeof defs[number], index: number) => {
    columns.push({
      key: columns.length,
      type: 'h',
      region: region.key,
      h: region.startH + index - 1,
      regionIndex: index,
      label: labelFor(region.key, index),
    })
  }
  const pushGap = (region: typeof defs[number], fromIndex: number, count: number) => {
    columns.push({
      key: columns.length,
      type: 'gap',
      region: region.key,
      omitted: count,
      gapStartH: region.startH + fromIndex - 1,
    })
  }

  for (const region of defs) {
    if (region.count <= 0) continue
    const headStart = Math.max(1, Math.min(region.count, Math.round(nz(region.setting.headStart)) || 1))
    const headCount = Math.max(0, Math.min(60, Math.round(nz(region.setting.headCount))))
    const tailCount = Math.max(0, Math.min(60, Math.round(nz(region.setting.tailCount))))

    const visible: number[] = []
    for (let i = headStart; i <= Math.min(region.count, headStart + headCount - 1); i += 1) visible.push(i)
    const desiredTail = Math.max(0, Math.min(tailCount, region.count))
    let tailStart = region.count - desiredTail + 1
    if (visible.length > 0 && tailStart <= visible[visible.length - 1]) {
      tailStart = visible[visible.length - 1] + 1
    }
    for (let i = tailStart; i <= region.count; i += 1) visible.push(i)
    if (visible.length === 0) visible.push(1)

    if (visible[0] > 1) pushGap(region, 1, visible[0] - 1)
    visible.forEach((index, position) => {
      if (position > 0 && index - visible[position - 1] > 1) {
        pushGap(region, visible[position - 1] + 1, index - visible[position - 1] - 1)
      }
      pushH(region, index)
    })
  }
  return columns
}

/* ------------------------------------------------------------------ *
 * WaveDrom 导出：把折叠预览映射成 WaveJSON（每字符 = 一个 H 内的子时隙）
 * ------------------------------------------------------------------ */

export interface WaveDromOptions {
  /** 每个 H 细分成几个采样时隙（越大越能表达 H 内 us 偏移），默认 8 */
  sub: number
}

/**
 * 生成可在 wavedrom.com 直接渲染的 WaveJSON 对象。
 * 时间轴 = 折叠后的可见 H 列；每列细分为 sub 个子时隙，取子时隙中心电平生成 0/1；
 * 连续相同值折叠为 '.'；省略列用一个 '|' 时间间隙表示。
 */
export function buildWaveDrom(
  signals: GoSignal[],
  cfg: FrameConfig,
  display: DisplayConfig,
  options: WaveDromOptions = { sub: 8 },
): Record<string, unknown> {
  const hUs = lineTimeUs(cfg)
  const columns = buildColumns(cfg, display)
  const sub = Math.max(1, Math.min(32, Math.round(options.sub) || 8))
  const enabled = signals.filter((signal) => signal.enabled)
  const waves = enabled.map((signal) => buildWaveform(signal, cfg).wave)

  // 构造采样时刻序列：每个 h 列给 sub 个时刻，每个 gap 列给一个 | 占位
  const slots: Array<{ t: number | null }> = []
  for (const column of columns) {
    if (column.type === 'gap') {
      slots.push({ t: null })
      continue
    }
    const startH = column.h ?? 0
    for (let s = 0; s < sub; s += 1) {
      slots.push({ t: (startH + (s + 0.5) / sub) * hUs })
    }
  }

  const signalLanes = enabled.map((signal, index) => {
    const wave = waves[index]
    let prev: boolean | null = null
    let waveStr = ''
    for (const slot of slots) {
      if (slot.t === null) {
        waveStr += '|'
        prev = null
        continue
      }
      const level = levelAt(wave, slot.t)
      if (prev !== null && level === prev) waveStr += '.'
      else waveStr += level ? '1' : '0'
      prev = level
    }
    return { name: signal.name, wave: waveStr }
  })

  const columnsShown = columns.filter((column) => column.type === 'h').length
  const head = {
    text: `GOA 时序 · ${Math.round(nz(cfg.resH))}×${Math.round(nz(cfg.resV))} @ ${Math.round(nz(cfg.refreshRate))}Hz · 1H≈${hUs.toFixed(3)}us`,
    tick: 0,
  }
  const foot = {
    text: `显示 ${columnsShown} 个 H（其余折叠为 |）· 每 H 细分 ${sub} 格 · 帧 ${(frameTimeUs(cfg) / 1000).toFixed(3)}ms`,
  }
  return { signal: signalLanes, head, foot }
}

/* ------------------------------------------------------------------ *
 * 项目时序文件：保存 / 加载 / 旧版本数据兼容
 * ------------------------------------------------------------------ */

export interface GoaProject {
  format: 'goa-timing-project'
  version: number
  name: string
  savedAt: string
  frame: FrameConfig
  signals: GoSignal[]
  display: DisplayConfig
  view: { hWidth: number }
}

/**
 * 把任意来源的信号配置规整成当前模型。
 * 兼容旧版字段：pulse.riseH/fallH → firstH/secondH；
 * estv.firstRiseH/firstRiseUs → firstEdgeH/firstEdgeUs；
 * clk.firstEdgeType === 'falling' → startHigh = true。
 */
export function normalizeSignal(raw: unknown, index: number, hUs = 0): GoSignal {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const kind: SignalKind = data.kind === 'estv' || data.kind === 'clk' || data.kind === 'vgh' || data.kind === 'vgl'
    ? data.kind
    : 'stv'
  const colorValue = typeof data.color === 'string' ? data.color : ''
  const color = /^#[0-9a-fA-F]{6}$/.test(colorValue) ? colorValue : SIGNAL_COLORS[index % SIGNAL_COLORS.length]
  const signal: GoSignal = {
    id: Math.max(1, Math.round(numOr(data.id, index + 1))),
    name: typeof data.name === 'string' && data.name.trim() ? data.name : `SIGNAL-${index + 1}`,
    kind,
    color,
    enabled: data.enabled !== false,
    startHigh: typeof data.startHigh === 'boolean' ? data.startHigh : data.firstEdgeType === 'falling',
  }

  if (kind === 'stv') {
    const pulses = Array.isArray(data.pulses) ? data.pulses : []
    signal.pulses = pulses.map((item) => {
      const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
      return {
        firstH: numOr(p.firstH ?? p.riseH, 0),
        firstUs: numOr(p.firstUs ?? p.riseUs, 0.5),
        secondH: numOr(p.secondH ?? p.fallH, 1),
        secondUs: numOr(p.secondUs ?? p.fallUs, 0.5),
      }
    })
    if (signal.pulses.length === 0) {
      signal.pulses = [{ firstH: 0, firstUs: 0.5, secondH: 1, secondUs: 0.5 }]
    }
  } else if (kind === 'estv') {
    signal.firstEdgeH = numOr(data.firstEdgeH ?? data.firstRiseH, 0)
    signal.firstEdgeUs = numOr(data.firstEdgeUs ?? data.firstRiseUs, 0.5)
    signal.intervalH = numOr(data.intervalH, 60)
    signal.pulseCount = numOr(data.pulseCount, 4)
    signal.widthH = numOr(data.widthH, 1)
    signal.widthUs = numOr(data.widthUs, 0.2)
  } else if (kind === 'vgh' || kind === 'vgl') {
    // 恒定电平由类型决定，忽略历史遗留的时序字段
    signal.startHigh = kind === 'vgh'
  } else {
    signal.periodH = numOr(data.periodH, 4)
    // 新版字段：周期内上升沿 / 下降沿的 H+us
    if (data.riseH !== undefined && data.fallH !== undefined) {
      signal.riseH = numOr(data.riseH, 2)
      signal.riseUs = numOr(data.riseUs, 0.6)
      signal.fallH = numOr(data.fallH, 0)
      signal.fallUs = numOr(data.fallUs, 0.6)
    } else {
      // 兼容旧版：首沿位置 + 低电平宽度 → 下降沿 / 上升沿
      const firstH = numOr(data.firstEdgeH, 0)
      const firstUs = numOr(data.firstEdgeUs, 0.6)
      const lowH = numOr(data.lowH, 2)
      const lowUs = numOr(data.lowUs, 0)
      const unit = hUs > 0 ? hUs : 1e6 / (120 * 3456) // 无帧信息时用默认帧 1H
      const fallAbs = firstH * unit + firstUs
      const riseAbs = fallAbs + lowH * unit + lowUs
      const split = (t: number) => {
        const h = Math.floor(t / unit + 1e-9)
        return { h, us: Math.round((t - h * unit) * 1000) / 1000 }
      }
      const f = split(fallAbs)
      const r = split(riseAbs)
      signal.fallH = f.h
      signal.fallUs = f.us
      signal.riseH = r.h
      signal.riseUs = r.us
    }
  }
  return signal
}

export function makeProject(
  name: string,
  frame: FrameConfig,
  signals: GoSignal[],
  display: DisplayConfig,
  hWidth: number,
): GoaProject {
  return {
    format: 'goa-timing-project',
    version: 2,
    name: name.trim() || 'GOA 时序项目',
    savedAt: new Date().toISOString(),
    frame: { ...frame },
    signals: JSON.parse(JSON.stringify(signals)) as GoSignal[],
    display: JSON.parse(JSON.stringify(display)) as DisplayConfig,
    view: { hWidth },
  }
}

/** 解析项目文件（或浏览器本地自动保存的配置），不合法时返回 null */
export function normalizeProject(raw: unknown): GoaProject | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (data.format !== undefined && data.format !== 'goa-timing-project') return null
  if (!Array.isArray(data.signals)) return null

  const f = (data.frame && typeof data.frame === 'object' ? data.frame : {}) as Record<string, unknown>
  const frame: FrameConfig = {
    resH: numOr(f.resH, 1290),
    resV: numOr(f.resV, 2772),
    refreshRate: numOr(f.refreshRate, 120),
    vbp: numOr(f.vbp, 20),
    vfp: numOr(f.vfp, 664),
  }

  const signals = data.signals.slice(0, 24).map((item, index) => normalizeSignal(item, index, lineTimeUs(frame)))
  const seen = new Set<number>()
  for (const signal of signals) {
    while (seen.has(signal.id)) signal.id += 1
    seen.add(signal.id)
  }

  const d = (data.display && typeof data.display === 'object' ? data.display : {}) as Record<string, unknown>
  const base = defaultDisplayConfig()
  const region = (key: RegionKey, value: unknown): RegionDisplay => {
    const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return {
      headStart: Math.max(1, Math.round(numOr(r.headStart, base[key].headStart))),
      headCount: Math.max(0, Math.min(60, Math.round(numOr(r.headCount, base[key].headCount)))),
      tailCount: Math.max(0, Math.min(60, Math.round(numOr(r.tailCount, base[key].tailCount)))),
    }
  }
  const v = (data.view && typeof data.view === 'object' ? data.view : {}) as Record<string, unknown>

  return {
    format: 'goa-timing-project',
    version: 2,
    name: typeof data.name === 'string' && data.name.trim() ? data.name : 'GOA 时序项目',
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : '',
    frame,
    signals,
    display: {
      vbp: region('vbp', d.vbp),
      active: region('active', d.active),
      vfp: region('vfp', d.vfp),
    },
    view: { hWidth: numOr(v.hWidth, 36) },
  }
}
