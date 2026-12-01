import { canvasToBmp } from '../image-generator/image-generator'

export type TargetFormat = 'bmp' | 'png' | 'jpg' | 'webp'

export interface FormatOption {
  value: TargetFormat
  label: string
  mime: string
  ext: string
}

export const formatOptions: FormatOption[] = [
  { value: 'bmp', label: 'BMP（24 位无损）', mime: 'image/bmp', ext: 'bmp' },
  { value: 'png', label: 'PNG（无损）', mime: 'image/png', ext: 'png' },
  { value: 'jpg', label: 'JPG（有损）', mime: 'image/jpeg', ext: 'jpg' },
  { value: 'webp', label: 'WebP（有损）', mime: 'image/webp', ext: 'webp' },
]

const supportedExtensions = new Set(['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif', 'avif'])

export function formatInfo(format: TargetFormat): FormatOption {
  return formatOptions.find((item) => item.value === format) ?? formatOptions[0]
}

export function isSupportedImage(file: File): boolean {
  if (file.type === 'image/svg+xml') return false
  if (file.type.startsWith('image/')) return true
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return supportedExtensions.has(extension)
}

export function outputName(originalName: string, format: TargetFormat, used: Set<string>): string {
  const base = originalName.replace(/\.[^./\\]+$/, '') || 'image'
  const extension = formatInfo(format).ext
  let candidate = `${base}.${extension}`
  let index = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}-${index}.${extension}`
    index += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

export interface ConvertOptions {
  format: TargetFormat
  quality: number
  forceSize: boolean
  width: number
  height: number
}

export interface ConvertResult {
  blob: Blob
  width: number
  height: number
}

export async function convertImageFile(file: File, options: ConvertOptions): Promise<ConvertResult> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('无法解码该图片，可能不是支持的格式。')
  }

  try {
    const width = options.forceSize ? Math.max(1, Math.floor(options.width)) : bitmap.width
    const height = options.forceSize ? Math.max(1, Math.floor(options.height)) : bitmap.height
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器不支持 Canvas。')

    // JPG 没有透明通道，先铺白底，避免透明区域变成黑色。
    if (options.format === 'jpg') {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
    }
    context.drawImage(bitmap, 0, 0, width, height)

    let blob: Blob
    if (options.format === 'bmp') {
      // 浏览器不原生支持 BMP 编码，复用图片生成器的 24 位 BMP 实现。
      blob = canvasToBmp(canvas)
    } else {
      const mime = formatInfo(options.format).mime
      const exported = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, mime, options.quality)
      })
      if (!exported) throw new Error('导出失败，浏览器可能不支持该目标格式。')
      blob = exported
    }
    return { blob, width, height }
  } finally {
    bitmap.close()
  }
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let value = i
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[i] = value >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** 无外部依赖的 ZIP 打包（STORE 模式，不压缩），用于浏览器不支持目录写入时批量下载。 */
export function createZip(entries: ZipEntry[]): Blob {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    const size = entry.data.length

    const local = new Uint8Array(30 + name.length)
    const localView = new DataView(local.buffer)
    localView.setUint32(0, 0x04034b50, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(6, 0x0800, true) // UTF-8 文件名
    localView.setUint16(8, 0, true) // STORE
    localView.setUint16(10, 0, true)
    localView.setUint16(12, 0x21, true) // 1980-01-01
    localView.setUint32(14, crc, true)
    localView.setUint32(18, size, true)
    localView.setUint32(22, size, true)
    localView.setUint16(26, name.length, true)
    local.set(name, 30)
    localParts.push(local, entry.data)

    const central = new Uint8Array(46 + name.length)
    const centralView = new DataView(central.buffer)
    centralView.setUint32(0, 0x02014b50, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(8, 0x0800, true)
    centralView.setUint16(10, 0, true)
    centralView.setUint16(12, 0, true)
    centralView.setUint16(14, 0x21, true)
    centralView.setUint32(16, crc, true)
    centralView.setUint32(20, size, true)
    centralView.setUint32(24, size, true)
    centralView.setUint16(28, name.length, true)
    centralView.setUint32(42, offset, true)
    central.set(name, 46)
    centralParts.push(central)

    offset += local.length + size
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, entries.length, true)
  endView.setUint16(10, entries.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, offset, true)

  const parts: BlobPart[] = [...localParts, ...centralParts, end].map((part) => new Uint8Array(part).buffer)
  return new Blob(parts, { type: 'application/zip' })
}
