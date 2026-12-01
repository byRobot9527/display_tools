import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import HomeView from './views/HomeView.vue'
import BlogView from './views/BlogView.vue'
import BaseConverterView from './tools/base-converter/BaseConverterView.vue'
import ScientificCalculatorView from './tools/scientific-calculator/ScientificCalculatorView.vue'
import ImageGeneratorView from './tools/image-generator/ImageGeneratorView.vue'
import ImageConverterView from './tools/image-converter/ImageConverterView.vue'
import CircuitSimulatorView from './tools/circuit-simulator/CircuitSimulatorView.vue'
import GammaCurveLookupView from './tools/gamma-curve-lookup/GammaCurveLookupView.vue'
import GoaTimingView from './tools/goa-timing/GoaTimingView.vue'
import './styles.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/blog', component: BlogView },
    { path: '/tools/base-converter', component: BaseConverterView },
    { path: '/tools/scientific-calculator', component: ScientificCalculatorView },
    { path: '/tools/image-generator', component: ImageGeneratorView },
    { path: '/tools/image-converter', component: ImageConverterView },
    { path: '/tools/circuit-simulator', component: CircuitSimulatorView },
    { path: '/tools/gamma-curve-lookup', component: GammaCurveLookupView },
    { path: '/tools/goa-timing', component: GoaTimingView },
  ],
})

createApp(App).use(router).mount('#app')
