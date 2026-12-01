# Display Tools

面向 OLED 显示模组工程师的在线工具库与技术知识库。

## 当前架构

- `src/domain/`：领域模型和工具注册信息，不依赖具体页面。
- `src/views/`：路由页面。工具实现后，每个工具可以继续拆到独立目录。
- `src/App.vue`：全局布局与站点导航。
- `src/styles.css`：当前首版视觉基础。

新增工具时，建议为工具建立独立目录，例如：

```text
src/tools/base-converter/
├── BaseConverterView.vue
├── base-converter.ts
└── index.ts
```

然后在 `src/domain/tools.ts` 注册元数据，并在路由中挂载页面。工具的计算逻辑应保持为纯函数，便于单元测试和后续复用。

## 本地开发与调试

### 1. 环境要求

- **Node.js 20**（Vite 6 要求 ≥ 18，推荐 20；项目部署配置也用 20）
- **npm**：随 Node.js 一起安装，不用单独装

在终端里验证是否装好：

```bash
node -v
npm -v
```

### 2. 在项目目录打开终端

终端就是能输入命令的黑色/蓝色窗口。进入本项目根目录（能看到 `package.json` 的那一层）：

- **Windows**：在文件夹地址栏输入 `cmd` 后回车；或在文件夹空白处右键 →「在终端中打开」
- **macOS / Linux**：右键文件夹 →「新建终端窗口」，或先打开终端再 `cd` 到项目目录

后面所有命令都在这个终端里执行。

### 3. 安装依赖（首次，或 `package.json` 变动后）

```bash
npm install
```

看到生成了 `node_modules/` 目录就成功了。这个目录不要提交到 Git。

### 4. 启动开发服务器

```bash
npm run dev
```

启动成功后终端会显示类似：

```text
  VITE v6.x.x  ready in xxx ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose
```

浏览器打开 **http://localhost:5173/** 即可看到站点。修改 `src/` 下的文件会**热更新**，保存后页面自动刷新，不用重启服务器。

常用变体：

```bash
# 指定端口（默认 5173 被占用时）
npm run dev -- --port 5200

# 端口被占用就报错，不自动换端口
npm run dev -- --port 5200 --strictPort

# 允许局域网设备访问（手机调试用）
npm run dev -- --host
```

`--host` 后终端会多出一行 `Network: http://192.168.x.x:5173/`，手机连同一个 WiFi 打开这个地址即可。

### 5. 调试技巧

- **F12** 打开浏览器开发者工具：Console 看 JS 报错，Network 看资源是否 404
- 装 **Vue Devtools** 浏览器扩展，可以查看组件状态和路由
- 单独跑类型检查：`npm run typecheck`（等价于 `vue-tsc --noEmit`）
- 代码改了但页面没变：先 **Ctrl + F5** 强制刷新，再检查终端有没有报错
- 停止服务器：在终端按 **Ctrl + C**

### 6. 本地预览生产构建

生产构建：

```bash
npm run build
```

构建完成后，用 `preview` 在本地跑一遍打包产物，确认部署结果正常：

```bash
npm run preview
```

`preview` 默认打开 `http://localhost:4173/`。它跑的是 `dist/` 里的正式构建结果，和 `dev` 的开发模式行为可能不同（比如 SPA 路由、资源路径），部署前跑一遍能提前发现问题。

## Cloudflare Pages 部署

本项目是 Vite + Vue 3 的纯静态站点，托管在 **Cloudflare Pages**，通过 GitHub 仓库集成自动部署。

### 构建配置

在 Pages 项目 → Settings → Builds & deployments 中确认：

| 配置项 | 值 |
| --- | --- |
| Production branch | `main` |
| Enable automatic production branch deployments | 开启（push 后自动构建） |
| Framework preset | `Vue`（或 None 后手填） |
| Root directory | 留空（仓库根目录，即包含 `package.json` 的那一层） |
| Build command | `npm run build` |
| Build output directory | `dist` |

`dist` 是构建产物，不是源码目录；不要将 `node_modules` 或 `dist` 提交到仓库。Pages 在构建环境里会自动安装依赖，构建命令里不需要写 `npm ci`。

### Node.js 版本

构建镜像默认版本会变，建议显式固定为 20。二选一：

- 仓库根目录新增 `.nvmrc`，内容只有一行 `20`
- 或在 Pages 项目 → Settings → Environment variables 添加 `NODE_VERSION = 20`

### SPA 路由说明

项目使用 `createWebHistory()`。Cloudflare Pages **原生支持 SPA 兜底**：只要输出目录里没有顶层 `404.html`，访问 `/tools/xxx` 这类非静态资源路径会自动回退到 `index.html`，无需额外配置。

不要添加 `/* /index.html 200` 这样的 `_redirects` 规则——Pages 的 `_redirects` 优先于静态资源匹配，会把 `/assets/*` 一起吞掉。

### 自定义域名

域名在 Cloudflare 托管时，Pages 项目 → Custom domains 里添加后，CNAME 记录和 SSL 证书会自动配置，不用手动改 DNS。

### 更新流程

```bash
git add src/ README.md
git commit -m "说明改了什么"
git push origin main
```

push 后等 1–2 分钟，到项目的 Deployments 查看新构建。验收时优先点开该次部署的独立地址（`<hash>.<项目名>.pages.dev`），它绑死当前 commit、不受缓存影响。

如果生产域名还是旧内容，通常是域名 zone 上配的 Cache Rules / Page Rules 拦在了 Pages 前面，检查或临时 Purge Everything；浏览器再按 Ctrl+F5 排除本地缓存。
