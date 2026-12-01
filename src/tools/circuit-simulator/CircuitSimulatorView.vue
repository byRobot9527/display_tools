<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// 与 falstad 官网同步的原版本体：原生中文词条 + 首页同款 LRC 电路（自带示波器）
const appUrl = '/circuitjs1/circuitjs.html?lang=zh&startCircuit=lrc.txt'

const frame = ref<HTMLIFrameElement | null>(null)
const loading = ref(true)
const reloading = ref(false)
const fullscreen = ref(false)

function reload() {
  if (!frame.value) return
  loading.value = true
  reloading.value = true
  // 加时间戳强制绕过浏览器缓存，等价于仿真器里的“重新载入”
  const url = new URL(appUrl, window.location.origin)
  url.searchParams.set('reload', String(Date.now()))
  frame.value.src = url.toString()
  window.setTimeout(() => { reloading.value = false }, 700)
}

function openInNewTab() {
  window.open(appUrl, '_blank', 'noopener')
}

function onFrameLoad() {
  loading.value = false
}

async function toggleFullscreen() {
  const element = frame.value?.parentElement
  if (!element) return
  if (document.fullscreenElement) {
    await document.exitFullscreen()
  } else {
    await element.requestFullscreen?.()
  }
}

function onFullscreenChange() {
  fullscreen.value = Boolean(document.fullscreenElement)
}

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
})

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
})
</script>

<template>
  <section class="tool-page simulator-page">
    <RouterLink class="back-link" to="/">← 返回工具中心</RouterLink>

    <div class="tool-page-header simulator-header">
      <div>
        <p class="eyebrow">CIRCUIT SIMULATOR</p>
        <h1>电路<span>仿真器</span></h1>
        <p>与 falstad 官网同步的 CircuitJS1 原版本体：200+ 示例电路、多通道示波器与频谱分析，全部在浏览器内运行。</p>
      </div>
      <div class="simulator-actions">
        <button type="button" class="secondary-button" @click="reload">↻ 重载</button>
        <button type="button" class="secondary-button" @click="openInNewTab">↗ 新窗口</button>
        <button type="button" class="secondary-button" @click="toggleFullscreen">
          {{ fullscreen ? '⤡ 退出全屏' : '⛶ 全屏' }}
        </button>
      </div>
    </div>

    <div class="simulator-frame-card">
      <iframe
        ref="frame"
        class="simulator-frame"
        :src="appUrl"
        title="CircuitJS1 电路仿真器"
        allowfullscreen
        @load="onFrameLoad"
      ></iframe>
      <div v-if="loading" class="simulator-loading">正在加载仿真器…</div>
      <div v-else-if="reloading" class="simulator-loading">正在重新载入…</div>
    </div>

    <div class="simulator-tips">
      <strong>示波器</strong>
      <span>
        这里加载的是与 falstad 官网一致的 <b>CircuitJS1 原版本体</b>（原生中文词条），默认打开官网同款 <code>LRC 电路</code>，画布下方自带示波器波形。
        每个示波器左下角的 <b>齿轮按钮</b>可打开通道设置：量程、颜色、堆叠/取消堆叠、峰值显示等；
        <code>示波器 → 全部堆叠 / 全部取消堆叠</code> 可批量切换排列方式。
      </span>
      <strong>原版功能速查</strong>
      <span>
        宽屏下右上角是 <code>重置 / RUN · Stop</code> 按钮；窄屏会自动收起为搜索框与暂停图标，功能完全一致。
        <code>绘制</code> 添加元件（电阻/电容/电感/二极管/三极管/MOSFET/运放/逻辑门/555/74 系列芯片等）；
        <code>电路</code> 打开 200+ 内置示例；<code>选项</code> 切换电流动画、电压着色、功率显示、网格与快捷键。
      </span>
      <span>
        鼠标悬停元件可看实时状态，右键编辑参数；<b>鼠标滚轮在空白处滚动可缩放画布</b>（停在元件上则调整其参数），
        空格键暂停/继续仿真，拖动空白处平移。<code>文件</code> 支持文本导入导出、URL 分享、SVG/PNG/SPICE/KiCad 导出。
      </span>
      <span>仿真器为 GPL-2.0 开源项目的官网同步版本，版权声明见 <code>circuitjs1/LICENSE.txt</code>；电路数据仅保留在浏览器内，本站不上传或存储。</span>
    </div>
  </section>
</template>
