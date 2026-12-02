# AGENTS.md — `gfygo-site/`（前端仓库）AI 操作索引

给 AI 助手：**纯静态、无构建**的前端仓库。动手前先按本表定位文档，不要通读。
工作区总入口：`../AGENTS.md`；文件级导航：`../file-wiki/AGENTS.md`（前端篇 = `09`–`15`）。

## 0. 快速事实

| 项 | 值 |
|---|---|
| 形态 | 手写 HTML / CSS / 原生 JS；**无框架、无构建、无 npm**；浏览器直接加载 |
| 托管 | **GitHub Pages**（公开仓库 `GFYGO/gfygo-site`，CNAME = `gwl.net.cn`） |
| 与后端 | **两个互不嵌套的独立仓库**；接口基址硬编码在 `js/config.js` → `https://back.gwl.net.cn` |
| 发布面 | 主站 **11 页**（`index` / `login` / `register` / `document` / `u` / `forgot` / `reset` / `404` ＋ ⭐ `privacy` / `terms` / `about`）＋ `user/dashboard.html` ＋ `org/index.html` ＋ `discover/` 11 页 ＋ `model/*` 6 页 ＋ ⭐ `create-tool.html` ＋ ⭐ `creator/index.html`（2026-11-15 创作者工作台）＋ ⭐ `user/view.html`（2026-12-02 他人主页查看器）＋ `skill/index.html` = 仓库内 **34 个 HTML**； ⭐ **发布面 28 页** —— `model/` 整目录自前端 `537d3db` 起被 `.github/workflows/static.yml` 的 `--exclude 'model/'` 排除，不再上线（旧口径「`model/test.*` 仍会发布」已失效，见 `file-wiki/09` §2 与 `../report/项目全面审查报告-20261116.md` §0A F1-4） |
| 加载约定 | 共享层普通 `<script>`（非 ES module）；dashboard 用 ES module 装配；动态页面脚本由**后端下发**（Blob 注入，不在本仓库） |
| 交付 | push `origin main` → GitHub Actions 自动发 Pages；⚠️ 改前端资源**必须提升 `?v=` 版本号**（2026-10-25 起全站统一批次号，用 `tools/bump-versions.mjs`） |

## 1. 文档地图（何时读哪份）

| 文档 | 是什么 | 何时读（建议节） |
|---|---|---|
| `css/README.md`（本仓库） | 20 个 CSS 的加载关系（已按实际 `<link>` 重写） | 改样式 / 查「哪个 CSS 被谁加载」 |
| `../file-wiki/09-frontend-overview.md` | ⭐ 前端全局：发布面 / 加载顺序 / CSP / 版本号（统一批次号） | **碰前端任何东西前先读**；§2 发布面、§5 安全、§6 版本号 |
| `../file-wiki/12-frontend-dashboard.md` | ⭐ 仪表盘（全前端最复杂） | 改 `user/dashboard.*` 时 |
| `../file-wiki/13-frontend-org.md` | 组织页 + `permission-picker` | 改 `org/` 时 |
| `../file-wiki/15-frontend-callgraph.md` | ⭐ 调用关系总图 + 文件 × 接口全表 | 排查「谁加载了谁 / 谁调了哪个接口」；§1.5 版本号 |
| `../PROJECT_MEMORY.md` | 前端速查（二手资料） | §6.2 动态页面加载链路、§6.5 缓存版本号 |
| `../UNTRUSTED.md` | 「声明≠实现」清单（含前端条目） | 动相关代码前必读（H13 命名两套 / H16 零引用文件等） |

## 2. 按任务找（`file-wiki` = `../file-wiki/`）

| 任务 | 读 |
|---|---|
| 改主站页面（`index` / `login` / `register` / `document` / `u` / `forgot` / `reset` / `404`） | `file-wiki/11-frontend-site-pages.md` §1–§6b ＋ `09` §6 |
| 改仪表盘（侧边栏 / 面板 / 个人文档） | `file-wiki/12-frontend-dashboard.md` ＋ `15` §2 |
| 改组织页 / 权限编辑器 | `file-wiki/13-frontend-org.md`（含 `X-Org-Class` 约定） |
| 改样式 / 查 CSS 加载 | `css/README.md` ＋ `file-wiki/14-frontend-css.md` §2（§6 旧 README 纠错已清理，现状以 `css/README.md` 为准） |
| 改「发现页」（11 个静态页） | `file-wiki/11` §7 ＋ `10` §8 ＋ `09` §6 |
| 找「这个全局函数是谁挂的」 | `file-wiki/10-frontend-shared-js.md`（按全局名搜） |
| 查「谁调了哪个接口」 | `file-wiki/15` §5（文件 × `/api/v0/*` 全表） |
| 改完提升版本号 | 本文件 §4（`tools/bump-versions.mjs`）＋ `09` §6.2 |
| 接口字段级核对 | `../API-WIKI.md` |

## 3. 硬性约束（会咬人的几条）

1. **不引入构建链**（无打包器 / 无 npm / 无框架）——这是刻意的仓库形态。
2. **缓存版本号必须提升**：⭐ 2026-10-25 起**全站统一批次号**（不再分套），改完前端资源跑
   `node tools/bump-versions.mjs <新批次号> --all`，再用 `--verify` 确认 0 漂移。
   细则见本文件 §4、`file-wiki/09` §6.2。
3. **dashboard 的 CSP 无 `unsafe-inline` / `unsafe-eval`**：不要内联脚本 / 内联 `on*=` / `eval`；
   动态页面的脚本由**后端 `pages/**`（Blob 注入）**承担，不在本仓库。
4. **共享能力用全局，不要再造**：`window.escapeHtml` / `window.apiRequest` / `window.Modal` /
   `window.showToast`（定义在 `js/`；被全站加载，改它们要提升**所有**相关页面的版本号）。
5. **渲染转义**：一律 `escapeHtml` 或 `textContent`；不要把后端字符串直接塞 `innerHTML`。
6. **token 在 `localStorage`**（`AuthGuard` 管理）；登录态判断与 401 跳转走共享层，不要各页重复实现。
7. ⭐ **右上角用户菜单（2026-11-15）**：面板实现**只有一份** —— `js/avatar-menu.js`（`window.AvatarMenu = { build, bind, open, close, toggle, teardown, isOpen }`），
   样式在 `css/core.css` 的 `.user-menu*`。两个消费者：主站 `js/index.js::renderAuthStatus`、仪表盘 `user/dashboard.auth.js::renderTopNavAuth`；
   **页面想用面板就必须先加载 `js/avatar-menu.js`（普通 `<script>`，必须排在 `js/index.js` / 仪表盘 module 之前）**。
   改它时**必须保留**既有契约：`.user-info` / `img.user-avatar` / `a.username` / `#logoutBtn`、
   隐藏导航 login/register、`renderPermissionButtons`、`__currentUserPermissionLevel`；面板数据只用 textContent。
   回归：`node tools/test-avatar-menu.mjs`（两消费者 + 缺模块降级）。
8. ⭐ **CSP 分工**：`document.html` 不需要 `blob:`；`skill/index.html` 与 `creator/index.html` 需要 `script-src blob:`
   （动态页面脚本用 Blob 注入）。统一 CSP 时不要一刀切去掉 `blob:`。
9. ⭐ **`model/` 整目录已不进发布面**（`static.yml` `--exclude 'model/'`，前端 `537d3db`）——线上拿不到
   `model/test.html` 那个可导出同源 `auth_token` 的调试面板。但 ⚠️ **仓库里的文件仍在、`model/index.html`
   仍有点击入口**，本地打开照样能跑 → **不要把「已排除」当安全边界**（真边界始终是后端鉴权）；
   也不要「顺手删除」`model/*`（它是原型页，删除属于范围决定，见 `../report/页面UI交互审查-20261130.md` §5 B-6）。
   结论出处：`file-wiki/09` §2/§5。
10. ⭐ **Lv0「需登录区域」虚化门（2026-11-25）**：唯一实现是 `js/login-gate.js`
    （`window.LoginGate = { isAnonymous, apply, release, gate, ungate, count }`，样式自带，宿主不必加 CSS）。
    规则：需要登录、又不影响其余功能的区域 → HTML 标 `data-lv-login`（配 `-title/-text/-label/-register`），
    宿主在注入内容后调 `LoginGate.apply(容器)`；**未登录绝不自动跳登录**（不要调 `AuthGuard.requireAuth()`，
    也不要发会拿 401 的请求——`apiRequest` 收 401 会清 token 整页跳转）。接入点：`skill/skill.js`（技能广场）。
    回归：`node tools/test-login-gate.mjs`（48 项）。口径见 `../doc/技能系统-开发文档.md` §4.7。

## 4. 常用验证命令（**在工作区根目录跑**；`tools/` 由根仓库（本地 git）版本化）

```powershell
cd ..   # 回到工作区根 D:\HP(system)\Documents\GitHub\GFYGO
node tools/test-dashboard-pages.mjs     # 158 项：仪表盘加载契约 + 动态页脚本编译 + 设置页 API Key + 数据导出入口（全量→设置 / 文件夹→文档工具栏）+ 全站静态契约（dns-prefetch / 通知 live region / 死 CSS）
node tools/test-dashboard-home.mjs      # 62 项：从 dashboard.html 解析真实 DOM 全流程装配
node tools/test-org-page.mjs            # 146 项：组织页（含「＋ 加入」卡片 / join-info 自助加入 / 页脚 4 列契约（快速链接组 9 = 7 快捷 + 2 反馈，含创作者 / 关于 3 / 整体右对齐）/ 切换组织 disclosure 与 Esc 焦点）
node tools/test-superadmin-page.mjs     # 23 项：超管页（动作名与页面后端 ROUTES 对齐）
node tools/test-permission-switch.mjs   # 55 项：权限视角切换
node tools/test-turnstile-auth.mjs      # 49 项：Turnstile 认证链
node tools/test-discover-page.mjs       # ⭐ 272 项：发现页（含「加入」真动作、登录门、⭐ 工具广场 发布者/标签/搜索 + 工具详情 44 项）
node tools/test-user-profile-page.mjs   # 22 项：u.html 公开主页
node tools/test-user-view-page.mjs      # ⭐ 105 项：user/view.html 他人主页查看器（**真跑**：注册表分栏 / 懒加载 / 匿名不发需登录请求 / 扩展点 / 注入防御 / 被桩吞掉的异常计数为 0）
node tools/test-pdocs-bulk.mjs          # 59 项：个人文档批量 UI 契约 + P2-8 拆模块（懒加载 / 模块图冒烟）
node tools/test-dashboard-workspace.mjs # 70 项：工作台瀑布流 / 第三方工具嵌入 / 通知已读 / 超管提醒
node tools/test-document-folders.mjs    # 21 项：文件夹树展开持久化 + 组根文件夹展示名
node tools/test-tool-create.mjs        # 38 项：创作工具页契约 / 页脚替换 / 安全底线
node tools/test-dashboard-tools.mjs   # 30 项：左栏工具项 + tool_ 分支 + ToolView
node tools/test-tool-blocks.mjs       # 19 项：块渲染器 DOM 契约
node tools/test-sanitize-tool.mjs     # 20 项：工具 HTML/CSS 净化策略
node tools/test-avatar-menu.mjs       # 25 项：头像下拉面板（主站 + 仪表盘两个消费者 + 缺模块降级）
node tools/test-home-page.mjs          # 52 项：首页四板块 / 5 张配图 / CTA / 响应式 / 缓存批次
node tools/test-creator-page.mjs      # 113 项：创作者工作台（四面板 / org-func / 交流组下拉 / 草稿树 / 等级位上限）
node tools/test-skill-word-drill.mjs  # 71 项：背单词技能包（片段契约 / CSP / 词库可解析 / 朗读循环 / ⭐ [7] Lv0 虚化契约 / ⭐ [8] 听写与拼写模式）
node tools/test-login-gate.mjs        # ⭐ 48 项：Lv0 需登录区域虚化门（真跑 js/login-gate.js：遮罩 / 不自动跳登录 / 复原 / 两个接入点）
node tools/test-skill-recite-text.mjs # ⭐ 117 项：背课文技能包（片段契约 / CSP / `.sr` 前缀 / 遮挡不折叠 / 三种背法 / 语音三条路 / ROUTES↔前端动作对齐 / 课文库格式）
node tools/test-ui-consistency.mjs  # ⭐ 63 项：UI 一致性批次（core.css 令牌齐全 + --z-* 严格递增/遮挡修复 + Toast 时长与悬停暂停 + FieldFeedback + setBtnState 卡文案回归 + ES module 说明符必须带 ?v=）
```

⚠️ 本机**没有浏览器自动化**（沙箱起不了无头浏览器）——视觉类问题只能人工在浏览器验证；
`tools/` 的回归都是 DOM-stub / 静态断言（DOM 桩在 `tools/dom-stub.mjs`），**26 套全绿**（2026-12-02）。
⚠️ 同日发现两条桩侧问题：① `El.dispatchEvent` 把 handler 异常吞成 `console.error`，用它派发事件的套件在**页面脚本崩掉时照样全绿**；② 它文件头那条「本机 Node v24 字符串处理异常」经复测**不存在**。详见 `../UNTRUSTED.md` R1 / R2。

- ⭐ 2026-12-02 新增 `test-js-undefined` 18 项（扫 `site-back/skills/*/site.js`：调用了但没定义 / `el` 未登记 / id 不在 html）与 `test-skill-runtime` 46 项（最小 DOM **真跑**背课文前端；Promise 与延迟回调异常一律算失败）。起因：背课文 `site.js` 里 `current()` 调了 10 次从未定义，用户点开课文即 `ReferenceError`，而 `node --check`、`test_pages_lint`、130 项正则断言全绿 —— 见 `../file-wiki/AGENTS.md` §1.20。
- ⭐ 2026-12-02 新增 `test-user-view-page` 105 项（`user/view.html`）。同日它按 §4 顶部那条新警告**自己收了 `console.error`**（`El.dispatchEvent` 吞 handler 异常 → 断言全程为 0，否则「点了没反应」可能是绿的）。⚠️ 它顺带钉住两条**桩语义**：dom-stub 的元素**没有 `firstChild`**（清子节点要用 `el.children` + `removeChild`，写 `while (el.firstChild)` 在桩里是**静默失效**的）；且 `textContent` **不递归**（断言容器文案要自己收集后代）。另见该文件 `harness()` 里「每个 harness 重置 `window.UserViewSections`」那条坑。
- ⭐ 2026-11-30 新增 `test-ui-consistency` 63 项。⚠️ 顺带纠数：此前本文与 `../file-wiki/AGENTS.md` 写的「21 套」**少数了 `test-doc-publish.mjs`**（实际一直是 22 套）；自查 `ls tools/test-*.mjs | wc -l`。
- ⭐ 写新套件前先读这三条本批实测踩过的坑：① **真跑**页面脚本时要自己接管计时（本套件把 `globalThis.setTimeout` 换成假计时器、跑完还原，否则断言不到停留时长）；② DOM 桩的 `getAttribute` 在缺属性时返回 `undefined`、浏览器返回 `null` → 断言「属性已撤」要用 `hasAttribute`；③ `import()` 被测模块**必须带上 HTML 里的 `?v=`**，否则同一模块在进程里有两份实例、模块级状态被劈开，断言看到的是假现场（本批修 `test-dashboard-home` / `test-permission-switch` 踩的就是这条）。
- 历史：2026-11-29 新增 `test-skill-recite-text` 117 项，同日 `test-dashboard-workspace` 加「📖 背诵进度」技能卡断言 → 80 项；2026-11-25 新增 `test-login-gate` 48 项，并给 dom-stub 补了 `hasAttribute` / `removeAttribute` / `contains` / `getComputedStyle` / `location` 五个桩缺口；2026-11-20 新增 `test-home-page` 52 项；2026-11-15 第二批新增 `test-avatar-menu` 25 项 / `test-creator-page` 113 项。

⭐ **缓存版本号统一用脚本维护**（2026-10-25 起）：`node tools/bump-versions.mjs --list` 看现状、
`--verify` 查漂移、`20261101a --all` 一次全站统一、`<ver> js/modal.js` 只升某个文件。
当前约定：**全站同一批次版本号**（⭐ 2026-11-15 第一、二批为 `20261115a`，第三批升到 `20261115b`：头像模块化 / 创作者四项 / 审核台 / 导入图片 / 图片灯箱；⭐ 同日后继批次 **`20261115c`**：数据导出入口调整——「导出全部数据」移进设置、个人文档工具栏改为「导出文件夹」；⭐ **2026-11-20 首页改版批次 `20261120a`**：Hero + 工具 / 学习 / 文档 / 展示四板块，新增 `css/home.css` 与 `images/home/` 5 张截图，首页不再加载 `feature-grid.css`（410 处引用 / 33 个 HTML，`--verify` 0 漂移）；⭐ **2026-11-25 Lv0 虚化门批次 `20261125a`**：新增 `js/login-gate.js`（技能广场接入），`--all` 顺带收掉 `u.html` 停在 `20261122a` 造成的 11 处漂移（见 `../report/项目全面审查报告-20261116.md` NEW-2），`--verify` 回到 0 漂移；`user/dashboard.menu.js` 的 `BUILD_VERSION` 同步），不再逐文件各自为政。⭐ **2026-11-29 批次号为 `20261129a`**（技能「背课文」落地：工作台新增「📖 背诵进度」技能卡 → `user/dashboard.workspace.js`；`tools/` 新增 `test-skill-recite-text.mjs` 117 项，`test-dashboard-workspace.mjs` 升到 80 项）；⭐ **2026-11-30 UI / 交互一致性批次 `20261130b`**（`css/core.css` 令牌层 + `css/components.css` 共享反馈件 + `js/toast.js`/`js/utils.js` 反馈契约 + 四个表单页内联校验；434 处引用 / 46 个文件；报告见 `../report/页面UI交互审查-20261130.md`）；⭐ **2026-12-02 新增 `user/view.html` + `js/user-view.js`（他人主页查看器）沿用 `20261130b`**——只加文件、没动任何共享资源，`--verify` 仍 0 漂移，HTML 计数 33 → 34 / 发布面 27 → 28。 ⭐ **同批次起 ES module 的 `import`/`from` 相对说明符也纳入 `?v=` 体系**（11-16 审查 §0 第 5 条）：裸说明符 = 同一模块两份 URL 身份（双下载 + 双实例，模块级状态各一份），`bump-versions.mjs` 现已扩扫 `.js` 并在 `--all` 时自动补齐、`--verify` 会报 `WARN 模块说明符缺 ?v=`——**新增模块 import 直接写裸路径即可，跑一次 bump 会带上批次号**。

## 5. 目录速览（细节按需查 `file-wiki` 对应篇）

| 目录 | 一句话 | 导航篇 |
|---|---|---|
| 根 `*.html` + `js/` + ⭐ `images/home/` | 主站 11 页（含隐私政策 / 服务条款 / 关于我们）+ 22 个共享/页面脚本（⭐ 2026-12-02 新增 `user-view.js`） + 首页 5 张真实截图（config / sanitize / theme / toast / modal / ⭐ login-gate / utils / turnstile-widget / avatar-menu / image-lightbox / index / login / register / forgot / reset / document / user-profile / create-tool / discover / discover-own-site / discover-tool） | `11`、`10` |
| `user/` | ⭐ `view.html`（2026-12-02「他人主页查看器」，**普通 `<script>` 页**：分栏内容全部由 `js/user-view.js` 的 `window.UserViewSections` 注册表生成，加一块内容不改本页）＋ 仪表盘：`dashboard.html` + **15 个** `user/*.js`（14 个 `dashboard.*`，其中 `pdocs.editor` / `pdocs.bulk` 由 `dashboard.pdocs.js` 按视图动态 import + `permission-picker.js`）+ 6 个 CSS | `12` |
| `org/` | 组织页：`index.html` / `org.css` / `org.js`（侧栏「我加入的组」标题旁有 ⭐ **「＋ 加入」** 卡片：public 自助加入 / 邀请码 / 单次链接 / 我的申请 / 我收到的邀请） | `13` ＋ `site-back/memory/05-permission.md` §5.6 |
| `discover/` | 发现页 11 个普通静态页（2026-10-02 新增） | `11` §7 |
| `css/` | 13 个 `css/*.css`（含 `legal.css` / `image-lightbox.css` / ⭐ `home.css`）+ `README.md`（加载关系权威；全站 CSS 共 20 个，2026-11-15 新增 `creator/creator.css` 与 `image-lightbox.css`，2026-11-20 新增首页 `css/home.css`） | `14` |
| `creator/` | ⭐ **创作者工作台**（2026-11-15）：`index.html` / `creator.css` / `creator.js`；四面板（文档树 / 编辑器+预览 / 动态页面 / 交流），受 `*.create` 节点门控 | 本文 §5、`../doc/网站功能/2026-11-15-创作者与有状态JWT.md` |
| `model/` | Model 原型页（⭐ 6 页，**已不进发布面**：workflow 整目录排除） | `09` §2 |
| `.github/workflows/static.yml` | Pages 发布 workflow（改排除规则前先读 `09` §2） | `09` |