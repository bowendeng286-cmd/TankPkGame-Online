## 项目索引

### 技术栈
- 原生 HTML + CSS + JavaScript
- 运行环境：浏览器 + 可选 Node.js WebSocket 服务
- 通讯方式：WebSocket

### 启动 / 构建方式
- 本地打开：直接打开 `index.html`
- 启动联机服务：运行 `scripts/start-server.ps1`
- 服务端手动启动：`node server/server.js`

### 文件树
```text
.
├── .agents/ - Codex 相关配置与缓存资源。
├── .vscode/ - 本地编辑器配置。
├── css/ - 页面样式。
│   └── style.css - 游戏页面基础样式。
├── js/ - 游戏主逻辑。
│   ├── ai.js - AI 控制逻辑。
│   ├── bullet.js - 子弹与激光轨迹。
│   ├── constants.js - 地图、物理、输入常量。
│   ├── controlsConfig.js - 触摸控制器配置界面。
│   ├── controlsSettings.js - 触摸控制器参数存取。
│   ├── i18n.js - 中英文文案。
│   ├── input.js - 键盘、鼠标、触摸输入管理。
│   ├── main.js - 主循环、状态切换、对局调度，包含联机快照收发。
│   ├── maze.js - 迷宫生成。
│   ├── menu.js - 本地模式菜单与设置。
│   ├── online.js - 联机模式菜单、房间流程与客户端同步。
│   ├── particles.js - 粒子特效。
│   ├── physics.js - 物理碰撞处理。
│   ├── renderer.js - 画面渲染。
│   ├── state.js - 游戏状态枚举与状态机。
│   ├── tank.js - 坦克对象。
│   ├── theme.js - 主题配色。
│   └── utils.js - 工具函数与随机数。
├── server/ - WebSocket 联机服务。
│   ├── package.json - 服务端依赖清单。
│   └── server.js - HTTP + WebSocket 服务入口，负责房间管理、随机匹配和快照转发。
├── scripts/ - 一键启动脚本。
│   └── start-server.ps1 - Windows 下启动联机服务。
├── index.html - 前端入口页。
├── manifest.json - 应用清单。
├── package.json - 根目录脚本入口，提供 `start:server`。
├── DEVELOP-PROCESS.md - 开发记录。
├── FILE.md - 项目索引。
├── .gitignore - Git 忽略规则。
└── AGENTS.md - 协作规则。
```

### 维护说明
- 新增、删除、重命名文件后要同步更新这里。
- 当前联机模式仍在逐步接入中，`js/online.js` 和 `server/server.js` 是这轮新增的核心文件。
