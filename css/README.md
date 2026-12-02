# GWL CSS 文件架构

> 本文是**说明文档**，权威以各 HTML 里实际的 `<link rel="stylesheet">` 与各页面脚本的实际注入为准。
> 下面这份清单与「页面加载关系」已按 **2026-10-18** 的真实文件、真实引用逐条复核（复核命令见文末）。

## 核心文件（所有页面必加载）

- **`css/core.css`** — 设计令牌源、4 套主题系统（green/light/gray/dark_green）、Reset、基础排版。所有页面第一个加载。
  ⭐ **2026-11-30 起这里是唯一的设计令牌源**，五套标度都在 `body` 之上：
  `--space-1..12`（间距）/ `--text-xs..3xl`（字号）/ `--radius-sm|md|lg|xl|pill`（圆角）/
  `--dur-fast|base|slow` + `--ease-standard|spring`（动效）/ `--z-header..z-toast`（10 档层级，
  口径：**同级弹层各占一格、toast 永远在最上**）。语义状态色 `--color-danger|warning|success|on-primary`
  **在 `:root` 也有一份**（与 green 主题同值）——因为 `theme.js` 是 body 末尾的脚本，只写在
  `body.theme-*` 里会让首屏（以及 theme.js 被拦时）的 `var(--color-danger)` 非法。
  ⚠️ **引用「会被主题覆盖的变量」的别名必须声明在 `body`，不能写在 `:root`**：
  `var()` 在**声明所在元素**的 computed-value 阶段就替换完，写在 `:root` 的别名会被烤成
  green 主题常量（旧 `--color-bg` 恒为 `#aeffd5`，导致深色主题的灯箱/创作工具/权限选择器
  仍是浅薄荷底 —— 2026-11-30 修）。新代码请取令牌，不要再造第 36 个字号值。

## 通用文件（多页面共用）

- **`css/styles.css`** — Header、Footer、首页 sections、登录表单、Theme Switcher、Header User Info、响应式布局
- **`css/components.css`** — Toast 通知、Modal 弹窗、全局通知弹窗（notification-toast）、权限等级切换按钮组
- **`css/feature-grid.css`** — 功能卡片网格（feature-grid / feature-tile）；首页于 2026-11-20 改版后不再加载，现仅 `document.html` 与 `user/dashboard.html` 使用
- **`css/home.css`** — ⭐ 首页落地页专属（2026-11-20）：Hero、工具卡、学习工具、文档示意、使用展示与底部行动区；全部规则收在 `.home-landing` 下
- **`css/legal.css`** — 静态正文页（`privacy.html` / `terms.html` / `about.html`）的排版：`.legal-page` / `.legal-card` / `.legal-meta`
- **`css/document.css`** — 文档中心页面（目录树、详情、编辑器、修订历史、面包屑、文件夹树、`.doc-*` 全套状态/空态/徽标；2026-10-16 补齐约 270 行）
- **`css/image-lightbox.css`** — ⭐ 图片灯箱（`.doc-lightbox*`，2026-11-15 第三批）：点文档正文/预览里的图片放大，并给出「Markdown / HTML / 裸 URL」三种可复制的嵌入写法。
  由 `document.html`、`user/dashboard.html`（个人文档）与 org 页（组文档动态页）按需 `<link>`；样式自带兜底色，不依赖 `core.css` 的变量

## 页面专用文件

- **`css/login.css`** — 登录页专属样式
- **`css/forgot.css`** — 密码找回 / 重置页（`forgot.html` / `reset.html`）共用的 `auth-*` 样式；
  同时提供 `login.html` 上「忘记密码？」链接的 `.login-forgot-link`
- **`css/register.css`** — 注册页专属样式
- **`org/org.css`** — 组织页（`org/index.html`）唯一样式来源
- **`creator/creator.css`** — ⭐ 创作者工作台（`creator/index.html`，2026-11-15 新增）：四面板布局 / 可拖拽分隔条 / 编辑器与预览 / 修订抽屉 / 窄屏堆叠，全部走 `core.css` 的设计令牌
- **`model/styles.css`** — Model 原型页面专属样式（`profile-layout`）⚠️ 全仓**无静态 `<link>`、也无脚本注入**（见文末证据）

## Dashboard 文件（都在 `user/` 目录下）

- **`user/dashboard.css`** — Dashboard 布局、侧边栏、邮箱验证、主内容区、个人文档(pdocs)、EasyMDE 编辑器、注销账号、Admin 动态页面样式
- **`user/dashboard-admin.css`** — Admin 通用组件（表格、按钮、Switch、Tag、统计卡片、统计布局、权限编辑器、Checkbox 组、空状态、loading）
- **`user/dashboard-profile.css`** — 用户主页（横幅、头像、信息叠加、卡片网格、日历打卡）。
  由 `user/dashboard.html` 的**静态 `<link>`** 加载（不是「按需动态加载」）；它是「个人主页（`#panel-home`）」的**唯一**样式来源
- **`user/dashboard-perms.css`** — 权限管理页面（LuckPerms 风格选择器、等级卡片、用户/组列表、权限摘要）。
  **不在任何 HTML 的静态 `<link>` 里**，由后端下发的动态页面脚本运行时注入（见下「运行时注入的 CSS」）
- **`user/permission-picker.css`** — PermissionPicker 组件（树形结构、三态节点、搜索、批量操作）。
  同样由后端下发的动态页面脚本运行时注入
- **`user/dashboard-workspace.css`** — 工作台空状态 ⚠️ **全仓零引用（死文件）**：没有任何 HTML 的 `<link>`、也没有任何脚本引用它；
  `.workspace-empty*` 只在该文件自己内部出现。删除或改动它之前，先确认是否还有使用者

## 页面加载关系

按每个 HTML 里实际的 `<link rel="stylesheet">` 逐文件 grep 得到（`?v=` 版本号此处略去）：

```
index.html            → css/core.css + css/styles.css + css/components.css + css/home.css
login.html            → css/core.css + css/styles.css + css/login.css + css/forgot.css + css/components.css
register.html         → css/core.css + css/styles.css + css/login.css + css/register.css + css/components.css
forgot.html           → css/core.css + css/styles.css + css/login.css + css/forgot.css + css/components.css
reset.html            → css/core.css + css/styles.css + css/login.css + css/forgot.css + css/components.css
document.html         → css/core.css + css/styles.css + css/document.css + css/feature-grid.css + css/components.css
creator/index.html    → css/core.css + css/styles.css + css/components.css + creator/creator.css
skill/index.html      → css/core.css + css/styles.css + css/components.css + skill/skill.css
404.html              → css/core.css + css/styles.css + css/components.css
user/dashboard.html   → css/core.css + css/styles.css + css/components.css + css/feature-grid.css
                        + user/dashboard.css + user/dashboard-profile.css + user/dashboard-admin.css
                        + EasyMDE 样式（CDN：https://cdn.jsdelivr.net/npm/easymde@2.18.0/dist/easymde.min.css）
  ⭐ 2026-10-25 起**不再静态加载**：改为首次进入个人文档编辑器时由 `dashboard.pdocs.js::ensureEasyMDELoaded()` 注入（P2-8）
org/index.html        → css/core.css + css/styles.css + css/components.css + org/org.css
user/view.html        → css/core.css + css/styles.css + css/components.css   （⭐ 2026-12-02 新增「他人主页查看器」；专属样式写在页内 <style>，同 u.html，**不新增 CSS 文件**）
model/index.html      → css/core.css + css/styles.css + css/components.css
model/test.html       → css/core.css + css/styles.css + css/components.css
model/template.html   → css/core.css + css/styles.css + css/components.css
model/debug.html      → 无外部 CSS 依赖，样式全部内联在 <style> 块中
```

要点：

- `gfygo-site` 下共 **25 个 HTML**（主站 8 + `user/` 1 + `org/` 1 + `model/` 4 + `discover/` 11），其中 **24 个**都加载 `css/components.css`（唯一例外是 `model/debug.html`），不要漏列。⭐ 2026-12-02 新增 `user/view.html` 后：仓库内 **34 个 HTML**、加载 `components.css` 的 **33 个**（上面「25 / 24」是 2026-10-18 复核时的旧口径，未逐条重写，计数以 grep 为准）。
- `404.html` / `org/index.html` / `u.html` / `forgot.html` / `reset.html` / 11 个 `discover/` 页均已补进本表（`u.html` 只加载 `core + styles + components`，不额外引入页面 CSS）。
- `user/dashboard.html` 的静态 `<link>` 里**没有** `dashboard-perms.css` / `permission-picker.css`（见下节）。
- `user/dashboard-workspace.css` 不出现在任何一行——它没有任何加载者。

## 运行时注入的 CSS

`user/dashboard.html` 只静态加载上表列出的那 **7 个本地 CSS**（另有 EasyMDE 的 CDN 样式）。另外两个文件由**后端下发的动态页面脚本**在浏览器里运行时注入：

| 注入的文件 | 注入者 | 写法 |
|---|---|---|
| `user/permission-picker.css` | `site-back/pages/admin-menu/site.js`（`loadPermPickerCSS()`）、`site-back/pages/admin-permissions/site.js` | `document.createElement('link')`，`href = (window.BASE_PATH \|\| '.') + '/user/permission-picker.css'` |
| `user/dashboard-perms.css` | `site-back/pages/admin-permissions/site.js` | 同上，`href = (window.BASE_PATH \|\| '') + '/user/dashboard-perms.css'` |

两处都**先遍历已有的 `link[rel="stylesheet"]` 按 `href` 子串查重**，未命中才插入 `document.head`；**没有**一个全局的 CSS 加载工具函数。

> ⚠️ 本文旧版曾在这里给出一个**自造的**动态加载工具函数示例（函数名由 `load` + `PageCSS` 拼成），
> 它与真实代码不符：**该标识符在仓库里 grep 不到**（旧版只在本文自己里出现）。已删除该示例，
> 避免有人照抄一个不存在的函数——真实写法只有上表这两处逐页内联的 `createElement('link')` 注入。

## 添加新页面的步骤

1. **主站静态页面**：在 `css/` 下创建 `page-name.css`，在页面 HTML 里用**静态 `<link>`** 加载（记得同步提升 `?v=` 版本号）
2. **后端下发的动态页面**：样式放在该页面目录里（`site-back/pages/<tab_key>/site.css` 或按文件名升序拼接的 `NN-name.css`），由同步机制随页面内容下发；只有需要复用 `user/` 下已有共享 CSS 时，才照 `admin-permissions` / `admin-menu` 的写法在页面脚本里注入 `link`
3. **优先使用通用类**：`.btn`、`.switch`、`.admin-table`、`.tag` 等定义在 `user/dashboard-admin.css` 中
4. **页面专属样式**：写在 HTML 的 `<style>` 块中，不要添加到通用 CSS 文件
5. **CSS 变量**：使用 `core.css` 中定义的变量（`--color-primary`、`--radius-md` 等），不要硬编码颜色值

## 文件位置一览

| 目录 | 文件 | 数量 |
|---|---|---|
| `css/` | `core.css`、`styles.css`、`components.css`、`feature-grid.css`、`home.css`、`document.css`、`login.css`、`forgot.css`、`register.css`、`discover.css`、`legal.css`、`create-tool.css`、`image-lightbox.css` | 13 |
| `user/` | `dashboard.css`、`dashboard-admin.css`、`dashboard-perms.css`、`dashboard-profile.css`、`dashboard-workspace.css`、`permission-picker.css` | 6 |
| `org/` | `org.css` | 1 |
| `creator/` | `creator.css`（2026-11-15 新增） | 1 |
| `skill/` | `skill.css` | 1 |
| `model/` | `styles.css` | 1 |

## 复核命令

```bash
# 1) 各 HTML 实际加载了哪些样式表（本 README「页面加载关系」的依据）
grep -rn 'rel="stylesheet"' gfygo-site --include=*.html

# 2) 没有任何通用 CSS 加载工具函数：样式注入只有 createElement('link') 这几处
grep -rn "createElement('link')" gfygo-site site-back

# 3) dashboard-workspace.css 是否真的零引用（除文件自身外应零命中）
grep -rn 'dashboard-workspace' gfygo-site

# 4) 运行时注入的真实写法
grep -rn "permission-picker.css\|dashboard-perms.css" site-back/pages

# 5) model/styles.css 的加载方（`rel="stylesheet"` 清单里没有它，JS 里也没有它 → 无加载方）
grep -rn 'rel="stylesheet"' gfygo-site --include=*.html | grep 'model/'
grep -rn 'styles\.css' gfygo-site --include=*.js
```
