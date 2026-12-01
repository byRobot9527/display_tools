<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  convertImageFile,
  createZip,
  formatOptions,
  isSupportedImage,
  outputName,
  type ConvertOptions,
  type TargetFormat,
  type ZipEntry,
} from './image-converter'

interface ResultItem {
  name: string
  ok: boolean
  detail: string
}

type DirectoryWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}

const folderInput = ref<HTMLInputElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const sourceFiles = ref<File[]>([])
const sourceNotice = ref('')
const format = ref<TargetFormat>('bmp')
const quality = ref(0.92)
const advanced = ref(false)
const forceSize = ref(false)
const targetWidth = ref(1920)
const targetHeight = ref(1080)
const outputHandle = ref<FileSystemDirectoryHandle | null>(null)
const outputDirectoryName = ref('')
const directoryError = ref('')
const busy = ref(false)
const progress = ref('')
const error = ref('')
const results = ref<ResultItem[]>([])

const visibleFiles = computed(() => sourceFiles.value.slice(0, 8))
const canWriteDirectory = computed(() => typeof (window as DirectoryWindow).showDirectoryPicker === 'function')
const options = computed<ConvertOptions>(() => ({
  format: format.value,
  quality: quality.value,
  forceSize: forceSize.value,
  width: targetWidth.value,
  height: targetHeight.value,
}))

function fileKey(file: File): string {
  return `${file.name}|${file.size}|${file.lastModified}`
}

function displayPath(file: File): string {
  const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath
  return relative || file.name
}

function addFiles(list: File[]) {
  sourceNotice.value = ''
  const images = list.filter(isSupportedImage)
  const skipped = list.length - images.length
  const seen = new Set(sourceFiles.value.map(fileKey))
  let added = 0
  for (const file of images) {
    const key = fileKey(file)
    if (seen.has(key)) continue
    seen.add(key)
    sourceFiles.value.push(file)
    added += 1
  }
  const notes: string[] = []
  if (added) notes.push(`新增 ${added} 张`)
  if (skipped) notes.push(`跳过 ${skipped} 个非图片文件`)
  if (added === 0 && skipped === 0 && images.length) notes.push('所选图片均已存在')
  sourceNotice.value = notes.join('，')
}

function handleFolder(event: Event) {
  const input = event.target as HTMLInputElement
  addFiles(Array.from(input.files ?? []))
  input.value = ''
}

function handleFiles(event: Event) {
  const input = event.target as HTMLInputElement
  addFiles(Array.from(input.files ?? []))
  input.value = ''
}

function clearSources() {
  sourceFiles.value = []
  sourceNotice.value = ''
  results.value = []
  progress.value = ''
  error.value = ''
}

async function chooseOutputDirectory() {
  const picker = window as DirectoryWindow
  directoryError.value = ''
  if (!picker.showDirectoryPicker) {
    directoryError.value = '当前浏览器不支持直接写入本地目录，将改为打包 ZIP 下载。建议使用 Chrome 或 Edge。'
    return
  }
  try {
    const handle = await picker.showDirectoryPicker({ mode: 'readwrite' })
    outputHandle.value = handle
    outputDirectoryName.value = handle.name
  } catch (reason) {
    if (!(reason instanceof DOMException && reason.name === 'AbortError')) {
      directoryError.value = '无法访问所选目录，请检查浏览器权限。'
    }
  }
}

async function writeToDirectory(handle: FileSystemDirectoryHandle, name: string, blob: Blob) {
  const fileHandle = await handle.getFileHandle(name, { create: true })
  const writable = await fileHandle.createWritable()
  try {
    await writable.write(blob)
  } finally {
    await writable.close()
  }
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}

async function convert() {
  if (!sourceFiles.value.length) {
    error.value = '请先选择源图片。'
    return
  }
  if (forceSize.value && (!Number.isFinite(targetWidth.value) || !Number.isFinite(targetHeight.value) || targetWidth.value < 1 || targetHeight.value < 1)) {
    error.value = '请填写有效的目标分辨率。'
    return
  }

  busy.value = true
  error.value = ''
  results.value = []
  progress.value = ''
  const used = new Set<string>()
  const entries: ZipEntry[] = []
  let succeeded = 0
  let failed = 0

  for (let index = 0; index < sourceFiles.value.length; index += 1) {
    const file = sourceFiles.value[index]
    progress.value = `正在转换 ${index + 1} / ${sourceFiles.value.length}：${displayPath(file)}`
    await nextTick()
    try {
      const result = await convertImageFile(file, options.value)
      const name = outputName(file.name, format.value, used)
      if (outputHandle.value) {
        await writeToDirectory(outputHandle.value, name, result.blob)
      } else {
        entries.push({ name, data: new Uint8Array(await result.blob.arrayBuffer()) })
      }
      results.value.unshift({ name: displayPath(file), ok: true, detail: `${result.width}×${result.height} → ${name}` })
      succeeded += 1
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '转换失败'
      results.value.unshift({ name: displayPath(file), ok: false, detail: message })
      failed += 1
    }
  }

  if (!outputHandle.value && entries.length) {
    downloadBlob(createZip(entries), `converted-images-${Date.now()}.zip`)
  }
  progress.value = `转换完成：成功 ${succeeded} 张，失败 ${failed} 张。${outputHandle.value ? `已写入目录「${outputDirectoryName.value}」。` : entries.length ? '已打包为 ZIP 下载。' : ''}`
  busy.value = false
}
</script>

<template>
  <section class="tool-page converter-page">
    <RouterLink class="back-link" to="/">← 返回工具中心</RouterLink>
    <div class="tool-page-header">
      <p class="eyebrow">IMAGE CONVERTER</p>
      <h1>图片<span>格式转换器</span></h1>
      <p>批量把 JPG、PNG、BMP、WebP 等图片转成目标格式，默认保持原分辨率，也可在高级设置里强制输出尺寸。所有处理都在浏览器本地完成。</p>
    </div>

    <div class="image-generator-layout">
      <div class="image-generator-controls">
        <div class="converter-field-label">源图片</div>
        <div class="converter-button-row">
          <button type="button" class="secondary-button" @click="folderInput?.click()">选择文件夹</button>
          <button type="button" class="secondary-button" @click="fileInput?.click()">选择文件</button>
        </div>
        <input ref="folderInput" class="converter-hidden-input" type="file" webkitdirectory multiple @change="handleFolder" />
        <input ref="fileInput" class="converter-hidden-input" type="file" multiple accept="image/*" @change="handleFiles" />

        <div class="converter-summary">
          <div class="converter-summary-head">
            <strong>已选 {{ sourceFiles.length }} 张图片</strong>
            <button v-if="sourceFiles.length" type="button" @click="clearSources">清空</button>
          </div>
          <ul v-if="sourceFiles.length">
            <li v-for="file in visibleFiles" :key="fileKey(file)">{{ displayPath(file) }}</li>
            <li v-if="sourceFiles.length > 8">…还有 {{ sourceFiles.length - 8 }} 张</li>
          </ul>
          <p v-else class="converter-hint">支持 JPG / PNG / BMP / WebP / GIF / AVIF</p>
        </div>
        <p v-if="sourceNotice" class="converter-notice">{{ sourceNotice }}</p>

        <label>目标格式
          <select v-model="format">
            <option v-for="option in formatOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </label>

        <div class="converter-field-label">输出目录</div>
        <button type="button" class="secondary-button converter-wide-button" @click="chooseOutputDirectory">
          {{ outputHandle ? `已选：${outputDirectoryName}` : '选择输出目录' }}
        </button>
        <p class="converter-hint">
          {{ canWriteDirectory ? '写入所选目录；若未选择则打包为 ZIP 下载。' : '当前浏览器将打包为 ZIP 下载，建议使用 Chrome 或 Edge 以直接写入目录。' }}
        </p>
        <p v-if="directoryError" class="input-error">{{ directoryError }}</p>

        <button class="secondary-button advanced-toggle" type="button" :aria-expanded="advanced" @click="advanced = !advanced">
          <span class="advanced-icon" aria-hidden="true">{{ advanced ? '−' : '+' }}</span>
          {{ advanced ? '收起高级设置' : '展开高级设置' }}
        </button>

        <div v-if="advanced" class="advanced-panel">
          <div v-if="format === 'jpg' || format === 'webp'" class="converter-quality">
            <label>输出质量：{{ Math.round(quality * 100) }}%
              <input v-model.number="quality" type="range" min="0.1" max="1" step="0.01" />
            </label>
          </div>
          <label class="checkbox-label">
            <input v-model="forceSize" type="checkbox" />
            强制输出为指定分辨率（忽略原图尺寸）
          </label>
          <div v-if="forceSize" class="control-grid converter-size-grid">
            <label>目标宽度（px）<input v-model.number="targetWidth" type="number" min="1" max="16384" /></label>
            <label>目标高度（px）<input v-model.number="targetHeight" type="number" min="1" max="16384" /></label>
          </div>
          <p class="converter-hint">开启后所有图片都会拉伸到该尺寸，不同宽高比的原图可能变形。</p>
        </div>

        <button class="primary-button converter-wide-button" type="button" :disabled="busy || !sourceFiles.length" @click="convert">
          {{ busy ? '转换中…' : '开始批量转换' }}
        </button>
        <p v-if="error" class="input-error" role="alert">{{ error }}</p>
      </div>

      <div class="converter-result-card">
        <div class="converter-result-heading">
          <h2>转换结果</h2>
          <button v-if="results.length" type="button" @click="results = []">清除</button>
        </div>
        <p class="converter-progress">{{ progress || '尚未开始转换。' }}</p>
        <div class="converter-result-items">
          <div v-for="(item, index) in results" :key="`${item.name}-${index}`" class="converter-result-item" :class="{ failed: !item.ok }">
            <span class="converter-result-icon">{{ item.ok ? '✓' : '✕' }}</span>
            <div>
              <strong>{{ item.name }}</strong>
              <span>{{ item.detail }}</span>
            </div>
          </div>
          <p v-if="!results.length" class="history-empty">选择图片并开始转换后，结果会显示在这里。</p>
        </div>
      </div>
    </div>
  </section>
</template>
