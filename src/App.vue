<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterLink, RouterView } from 'vue-router'

type WidthMode = 'compact' | 'adaptive' | 'full'
const WIDTH_KEY = 'display-tools-width-mode'

const widthModes: Array<{ value: WidthMode; label: string }> = [
  { value: 'compact', label: '紧凑（1120px）' },
  { value: 'adaptive', label: '自适应宽度' },
  { value: 'full', label: '铺满窗口' },
]

const widthMode = ref<WidthMode>('adaptive')
try {
  const saved = localStorage.getItem(WIDTH_KEY)
  if (saved === 'compact' || saved === 'adaptive' || saved === 'full') widthMode.value = saved
} catch {
  /* 忽略本地配置读取失败 */
}

watch(widthMode, (mode) => {
  try {
    localStorage.setItem(WIDTH_KEY, mode)
  } catch {
    /* 忽略本地配置写入失败 */
  }
})
</script>

<template>
  <div class="app-shell" :data-width-mode="widthMode">
    <header class="site-header">
      <RouterLink class="brand" to="/">
        <span class="brand-mark">D</span>
        <span>
          <strong>Display Tools</strong>
          <small>OLED 工程师工具库</small>
        </span>
      </RouterLink>
      <nav class="site-nav" aria-label="主导航">
        <RouterLink to="/">工具中心</RouterLink>
        <RouterLink to="/blog">技术博客</RouterLink>
        <label class="width-switch" title="切换页面内容宽度：紧凑为固定宽度，自适应随浏览器窗口伸缩，铺满占满窗口">
          <span aria-hidden="true">⤢</span>
          <select v-model="widthMode" aria-label="页面宽度">
            <option v-for="mode in widthModes" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
          </select>
        </label>
      </nav>
    </header>

    <main class="site-main">
      <RouterView />
    </main>

    <footer class="site-footer">
      <span>Display Tools</span>
      <span>面向显示模组工程实践，持续建设中</span>
    </footer>
  </div>
</template>
