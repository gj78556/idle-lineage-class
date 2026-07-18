# 八角色应用壳与离线挂机补丁说明

本补丁基于当前 `idle-lineage-class` 静态 HTML 版本，目标是尽量少改原游戏核心，方便后续同步上游更新。

## 新增文件

- `js/offline.js`
  - 负责关闭浏览器后的离线挂机结算。
  - 通过包装 `loadGame()`、`saveGame()`、`changeMap()`、`killMob()`、`gainItem()` 接入。
  - 使用 `afk_ts_<slot>`、`afk_map_<slot>`、`afk_role_<slot>`、`afk_hist_<slot>` 记录离线锚点和历史。
  - 结算时复用原游戏 `tick()` / `settleDeadMobs()`，最多结算 24 小时。

- `js/afk-dashboard.js`
  - 负责首页八角色总览。
  - 只读现有 `lineage_idle_save_<slot>` 存档与离线锚点。
  - 进入、创建、导入都委派给原游戏已有函数。

- `css/afk-app.css`
  - 负责八角色总览与离线结算遮罩样式。

## 修改文件

- `index.html`
  - `<head>` 增加：
    - `css/afk-app.css`
  - 底部脚本区在原游戏脚本之后增加：
    - `js/offline.js`
    - `js/afk-dashboard.js`

## 上游更新后的同步清单

1. 保留上述 3 个新增文件。
2. 在新版本 `index.html` 中重新加入 `css/afk-app.css`、`js/offline.js`、`js/afk-dashboard.js`。
3. 确认新版本仍存在这些全局函数：`loadGame`、`saveGame`、`changeMap`、`killMob`、`gainItem`、`tick`、`settleDeadMobs`、`startGameTimers`。
4. 如果上游改了存档格式，检查 `js/offline.js` 和 `js/afk-dashboard.js` 中读取 `lineage_idle_save_<slot>` 的逻辑。
5. 如果上游改了角色选择页函数，检查 `js/afk-dashboard.js` 中对 `openLoadSelect`、`showCreation`、`loadBackToMenu` 的包装。

## 当前限制

- 八角色总览是在一个页面管理 8 个角色；实际进入游玩时仍复用原游戏的单角色全局状态。
- 离线挂机稳定版先做真实 tick 补跑，没有移植另一个仓库里的事件驱动快速结算。
- 特殊挑战/排名类地图会跳过离线收益，普通狩猎地图会结算。
