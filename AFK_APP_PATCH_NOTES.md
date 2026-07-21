# 八角色应用壳与官方离线挂机接入说明

本补丁基于当前 `idle-lineage-class` 静态 HTML 版本，目标是尽量少改原游戏核心，方便后续同步上游更新。

## 新增文件

- `js/afk-dashboard.js`
  - 负责首页八角色总览。
  - 只读现有 `lineage_idle_save_<slot>` 存档与上游官方 `offlineHunt` 快照。
  - 进入、创建、导入都委派给原游戏已有函数。
  - 不做离线收益结算，只展示官方离线挂机状态。

- `css/afk-app.css`
  - 负责八角色总览样式。

- `sw.js`
  - 负责静态资源缓存，改善 GitHub Pages 在网络较慢时的二次打开体验。

## 修改文件

- `index.html`
  - `<head>` 增加：
    - `css/afk-app.css`
  - 底部脚本区在原游戏脚本之后增加：
    - `js/afk-dashboard.js`
- `js/00-data.js`
  - 停用顶部转载提示横幅，避免遮住游戏画面。

## 离线挂机策略

- 上游从 `v3.6.100` 已内置 `js/27-offline-rewards.js`。
- 当前版本使用上游官方离线收益系统，不再加载旧的自定义 `js/offline.js`。
- 自定义加速规则：真实离线满 1 分钟且已有有效实战记录后，每次固定按 48 小时收益结算；同一离线时间段仍只能领取一次。
- 收益仍按官方最近实战效率折算；安全区、Boss、PVP 与活动特殊掉落不计入。
- 旧自定义离线方案是完整补跑战斗 tick，最高 24 小时。它更接近真实战斗，但更重，也会和官方离线系统重复包装 `loadGame/saveGame/killMob`，因此不应同时启用。

## 上游更新后的同步清单

1. 保留 `js/afk-dashboard.js`、`css/afk-app.css`、`sw.js`。
2. 确认新版本仍加载上游 `js/27-offline-rewards.js`，并由同步工作流重新套用固定 48 小时结算补丁。
3. 在新版本 `index.html` 中重新加入 `css/afk-app.css`、`js/afk-dashboard.js` 与 service worker 注册代码。
4. 确认 `js/offline.js` 没有被重新加入运行脚本。
5. 如果上游改了存档格式，检查 `js/afk-dashboard.js` 中读取 `lineage_idle_save_<slot>` 和 `player.offlineHunt` 的逻辑。
6. 如果上游改了角色选择页函数，检查 `js/afk-dashboard.js` 中对 `openLoadSelect`、`showCreation`、`loadBackToMenu` 的包装。

## 当前限制

- 八角色总览是在一个页面管理 8 个角色；实际进入游玩时仍复用原游戏的单角色全局状态。
- 离线收益由上游官方脚本结算，总览页只负责展示和入口管理。
- 角色需要先在普通狩猎地图有实战记录，官方离线挂机才会显示可用状态。
