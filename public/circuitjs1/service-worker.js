// 占位 Service Worker：仿真器本体在启动时仍按原版调用 register()。
// 本站由 Cloudflare Pages 发布，刻意不缓存应用外壳，避免更新后用户拿到旧文件。
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
