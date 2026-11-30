/**
 * dashboard.menu.js
 * 侧边栏菜单与 Tab 切换 —— 动态页面重构后的版本
 *
 * ## 菜单来源
 *   - **4 个基础项写死在前端**（工作台/通知/个人文档/第三方工具）：对所有登录用户可见，
 *     且后端页面接口不可用时依然显示（保证侧边栏不会整条空白）；
 *     ⚠️ 它们的**页面内容也在前端** —— `dashboard.html` 里的 `#panel-<tab_key>` 静态面板
 *     （`site-back/pages/` 里没有它们，内容不由后端下发，只有数据走接口）。见 `STATIC_PANEL_HOOKS`。
 *   - **其余页面由后端驱动**：`GET /api/v0/user/pages` 只返回**元数据**（标题/图标/排序/分组），
 *     服务端已按权限过滤 —— 前端**不再做二次权限过滤**（历史教训：前端过滤会吃掉服务端已授权的项）。
 *
 * ## 懒加载
 *   1. 列表阶段只取标题（`/user/pages`）；
 *   2. 点击标签：命中 `#panel-<tab_key>`（静态面板：home/settings + 4 个基础项）→ 直接显示并跑
 *      各自的初始化钩子（**不发内容请求**）；否则取该页内容（`/user/pages/<tab_key>` → html/css/js），
 *      服务端对每个页面**逐页鉴权**（不存在 → 404；无权限 → 403）；
 *   3. html 用 innerHTML 注入 #dynamicContentContainer，css 注入 <style>，
 *      js 以 **Blob URL + <script src=blob:>** 执行（不使用 eval / new Function / 内联脚本）。
 *
 * ⚠️ 由此 CSP 必须放行 `script-src ... blob:`（见 dashboard.html 的 CSP meta）。
 * ⚠️ 页面脚本每次打开标签都会重新执行一次（与重构前行为一致）；html/css 按页面版本缓存。
 */
import { renderDeletionStatus } from './dashboard.deletion.js?v=20261130b';

var AuthGuard = window.AuthGuard;
var API_BASE_URL = window.API_BASE_URL || '';

// tab_key 白名单：只允许字母、数字、下划线、短横线（与服务端 utils/page_files.TAB_KEY_RE 一致）
var TAB_KEY_RE = /^[a-zA-Z0-9_-]+$/;

var PAGE_MISSING_HTML = '<div class="empty-state">'
    + '<div class="empty-state__icon">📄</div>'
    + '<p class="empty-state__text">页面不存在或未安装</p>'
    + '</div>';

// ===== 基础菜单（前端写死，不检查权限，后端不可用时也照常显示）=====
// ⚠️ 这 4 项的**页面内容也在前端**（`dashboard.html` 里写死的 `#panel-<tab_key>` 静态面板），
//    **不由后端下发**：只有数据走接口（通知 → /api/v0/notify/global，个人文档 → /api/v0/document/*）。
//    它们**没有** `pages/<tab_key>/` 目录，也不出现在 `/api/v0/user/pages` 里。
// ⚠️ `home` 是**静态面板**（`dashboard.html` 里的 `#panel-home`，个人主页 + 打卡日历），
//    同样不属于后端动态页面：它没有 `pages/home/` 目录，也不出现在 `/api/v0/user/pages` 里。
//    `renderTab()` 会先匹配 `#panel-<tabKey>`，命中就显示该面板并跳过内容请求，因此这里写 `home` 即可。
//    历史上它只挂在侧边栏头像（data-tab="home"）上，而 switchTab() 找不到 `panel-home` 之外的分支
//    → 点了以后所有面板被隐藏、又去请求不存在的页面 → 个人主页永远打不开。
var PRIMARY_MENU = [
    { tab_key: 'workspace',     label: '工作台',     icon: '🏠' },
    { tab_key: 'notifications', label: '通知',       icon: '🔔' },
    { tab_key: 'docs',          label: '个人文档',   icon: '📚' },
    { tab_key: 'tools',         label: '第三方工具', icon: '🔧' },
];

// 构建版本号：便于在浏览器控制台一眼确认「当前跑的是哪一版」
//   window.__DASHBOARD_BUILD__
//   document.querySelector('script[src*="dashboard.menu.js"]').src
var BUILD_VERSION = '20261130b';
window.__DASHBOARD_BUILD__ = BUILD_VERSION;

var _menuData = null;
var _pageCache = Object.create(null);   // tabKey -> 页面内容对象（含 version）
var _toolCache = Object.create(null);   // tabKey -> 工具内容对象（含 content_hash）
var _toolHandle = null;                  // 当前工具面板句柄（切换时 dispose）
var _pageScriptEl = null;               // 当前页面注入的 <script>
var _pageBlobUrl = null;                // 当前页面脚本的 Blob URL
var _pageLoadSeq = 0;                   // 并发保护：只有最后一次切换可以写 DOM
var _currentTab = null;
var _backendListFailed = false;        // 后端页面列表是否加载失败（用于侧边栏可见提示）
var _backendListError = '';            // 失败原因（服务端 msg），排查时全靠它
var _backendToolsFailed = false;       // 工具列表是否加载失败（独立提示，不影响页面）
var _backendToolsError = '';

// ============================================================
// 网络
// ============================================================

function authHeaders(extra) {
    var headers = extra || {};
    var token = (AuthGuard && AuthGuard.getToken) ? (AuthGuard.getToken() || '') : '';
    if (token) headers['Authorization'] = 'Bearer ' + token;
    return headers;
}

/** 统一请求：返回 {code,msg,data}；401/422 交给 AuthGuard 处理 */
function fetchJSON(url) {
    return fetch(API_BASE_URL + url, { headers: authHeaders() })
        .then(function (res) {
            if (res.status === 401 || res.status === 422) {
                if (AuthGuard && AuthGuard.handleAuthError) AuthGuard.handleAuthError();
                return { code: 401, msg: '登录状态已失效' };
            }
            return res.json();
        })
        .catch(function (e) {
            console.error('[MENU] 请求失败:', url, e);
            return { code: 500, msg: '网络异常' };
        });
}

// ============================================================
// 菜单
// ============================================================

/**
 * 渲染侧边栏菜单：基础项（写死）+ 后端页面（已按权限过滤）。
 * 后端列表失败时**只提示、不清空**，基础项照常可用。
 */
async function loadMenu() {
    var backendItems = [];
    _backendListFailed = false;
    _backendListError = '';

    _backendToolsFailed = false;
    _backendToolsError = '';

    var results = await Promise.all([
        fetchJSON('/api/v0/user/pages'),
        fetchJSON('/api/v0/user/tools'),
    ]);
    var res = results[0];
    var toolRes = results[1];
    if (res && res.code === 200 && Array.isArray(res.data)) {
        backendItems = res.data;
    } else {
        _backendListFailed = true;
        // 把服务端的 msg 一并带出来：线上排查时「列表为什么空」几乎全靠这句话
        _backendListError = (res && (res.msg || ('code=' + res.code))) || '无响应';
        console.warn('[MENU] 动态页面列表加载失败:', _backendListError);
    }
    var toolItems = [];
    if (toolRes && toolRes.code === 200 && toolRes.data && Array.isArray(toolRes.data.items)) {
        toolItems = toolRes.data.items;
    } else {
        _backendToolsFailed = true;
        _backendToolsError = (toolRes && (toolRes.msg || ('code=' + toolRes.code))) || '无响应';
        console.warn('[MENU] 工具列表加载失败:', _backendToolsError);
    }

    // 基础项优先：后端也定义了同名 tab_key 时不重复渲染（内容仍走同一个内容接口）
    var baseKeys = Object.create(null);
    PRIMARY_MENU.forEach(function (item) { baseKeys[item.tab_key] = true; });

    var dynamicItems = [];
    var adminItems = [];
    var pageKeys = Object.create(null);
    backendItems.forEach(function (item) {
        if (!item || typeof item.tab_key !== 'string' || !TAB_KEY_RE.test(item.tab_key)) return;
        if (baseKeys[item.tab_key]) return;
        pageKeys[item.tab_key] = true;
        (item.is_admin ? adminItems : dynamicItems).push(item);
    });

    // 工具统一追加到非管理组尾部；页面在前、工具在后（v1.0 固定）
    var mergedTools = toolItems.filter(function (item) {
        if (!item || typeof item.tab_key !== 'string' || !TAB_KEY_RE.test(item.tab_key)) return false;
        if (!/^tool_/.test(item.tab_key)) return false;
        if (baseKeys[item.tab_key] || pageKeys[item.tab_key]) {
            console.error('[MENU] 工具 tab_key 与页面冲突，已跳过:', item.tab_key);
            return false;
        }
        return true;
    }).map(function (item) {
        return Object.assign({}, item, {
            kind: 'tool',
            label: item.label || item.name || item.tool_key || item.tab_key,
        });
    }).sort(function (a, b) {
        var sa = Number(a.sort_order); var sb = Number(b.sort_order);
        if (!Number.isFinite(sa)) sa = 100;
        if (!Number.isFinite(sb)) sb = 100;
        if (sa !== sb) return sa - sb;
        return String(a.label || '').localeCompare(String(b.label || ''), 'zh-CN');
    });
    mergedTools.forEach(function (item) { dynamicItems.push(item); });

    _menuData = {
        code: res ? res.code : 500,
        msg: (res && res.msg) || '',
        data: {
            base_items: PRIMARY_MENU.slice(),
            dynamic_items: dynamicItems,
            admin_items: adminItems,
            user_info: (_menuData && _menuData.data && _menuData.data.user_info) || null,
            backend_list_failed: _backendListFailed,
            backend_list_error: _backendListError,
            backend_tools_failed: _backendToolsFailed,
            backend_tools_error: _backendToolsError,
        },
    };
    renderMenu(_menuData.data);
    return _menuData.data;
}

function renderMenu(data) {
    // 基础页面 + 后端页面共用 #dynamicMenuContainer。
    // ⚠️ 必须一次性写入（历史 bug：分两次 innerHTML 赋值会让基础项被整体覆盖）。
    var baseContainer = document.getElementById('dynamicMenuContainer');
    var baseDivider = document.getElementById('dynamicMenuDivider');
    var baseItems = asMenuItems(data.base_items);
    var dynamicItems = asMenuItems(data.dynamic_items);

    var hasNonAdmin = false;
    if (baseContainer) {
        baseContainer.innerHTML = menuItemsHtml(baseItems, '')
            + menuItemsHtml(dynamicItems, 'dynamic-only')
            + (data.backend_list_failed
                ? '<div class="sidebar__nav-notice">动态页面列表加载失败：'
                    + escapeMenuText(data.backend_list_error || '未知原因') + '</div>'
                : '')
            + (data.backend_tools_failed
                ? '<div class="sidebar__nav-notice">工具列表加载失败：'
                    + escapeMenuText(data.backend_tools_error || '未知原因') + '</div>'
                : '');
        baseContainer.querySelectorAll('.sidebar__nav-item').forEach(bindTabClick);
        hasNonAdmin = (baseItems.length + dynamicItems.length) > 0;
    }

    // 管理页面分组
    var adminContainer = document.getElementById('adminMenuContainer');
    var adminItems = asMenuItems(data.admin_items);
    var hasAdmin = false;
    if (adminContainer) {
        if (adminItems.length > 0) {
            adminContainer.innerHTML = menuItemsHtml(adminItems, 'admin-only');
            adminContainer.querySelectorAll('.sidebar__nav-item').forEach(bindTabClick);
            hasAdmin = true;
        } else {
            adminContainer.innerHTML = '';
        }
    }

    // 分隔线只在「两组都有内容」时显示
    if (baseDivider) baseDivider.style.display = (hasNonAdmin && hasAdmin) ? '' : 'none';
    var adminDivider = document.getElementById('adminMenuDivider');
    if (adminDivider) adminDivider.style.display = 'none';

    if (!hasNonAdmin && !hasAdmin) {
        renderMenuNotice('菜单渲染异常（未生成任何菜单项），请刷新页面重试');
    }

    return hasNonAdmin || hasAdmin;
}

/** 规范化后端返回的菜单数组（鉴权一律以服务端为准，这里不做任何权限过滤） */
function asMenuItems(items) {
    return Array.isArray(items) ? items : [];
}

/** 菜单整体异常时的可见提示（别让侧边栏静默空白） */
function renderMenuNotice(msg) {
    var container = document.getElementById('dynamicMenuContainer');
    var adminContainer = document.getElementById('adminMenuContainer');
    if (container) {
        container.innerHTML = '<div class="sidebar__nav-notice">' + escapeMenuText(msg) + '</div>';
    }
    if (adminContainer) adminContainer.innerHTML = '';
}

function escapeMenuText(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** 生成一组菜单项的 HTML（元数据来自服务端，一律转义后再拼接） */
function menuItemsHtml(items, extraClass) {
    if (!items || items.length === 0) return '';
    var cls = extraClass ? 'sidebar__nav-item ' + extraClass : 'sidebar__nav-item';
    return items.map(function (item) {
        // 通知项挂一个红点计数容器（dashboard.notifications.js 负责更新 / 隐藏）
        var badge = item.tab_key === 'notifications'
            ? '<span class="sidebar__nav-badge" data-notify-badge hidden></span>'
            : '';
        var isTool = item.kind === 'tool';
        // 技能 = 与页面/工具同机制的动态页面（org_scope='skill'），获取后由后端追加进本列表
        var isSkill = !isTool && !!item.is_skill;
        var itemCls = cls + (isTool ? ' sidebar__nav-item--tool' : '')
            + (isSkill ? ' sidebar__nav-item--skill' : '');
        var tag = isTool
            ? '<span class="sidebar__nav-tag" aria-hidden="true">(tool)</span>'
            : (isSkill ? '<span class="sidebar__nav-tag" aria-hidden="true">(skill)</span>' : '');
        var aria = isTool
            ? ' aria-label="' + escapeMenuText(item.label) + '（工具）"'
            : (isSkill ? ' aria-label="' + escapeMenuText(item.label) + '（技能）"' : '');
        return '<a href="#" class="' + itemCls + '" data-tab="' + escapeMenuText(item.tab_key) + '"'
            + ' data-kind="' + escapeMenuText(isTool ? 'tool' : (isSkill ? 'skill' : 'page')) + '"' + aria + '>'
            + '<span class="sidebar__nav-icon">' + escapeMenuText(item.icon || '📄') + '</span>'
            + '<span class="sidebar__nav-text">' + escapeMenuText(item.label) + '</span>'
            + tag
            + badge
            + '</a>';
    }).join('');
}

function bindTabClick(item) {
    item.addEventListener('click', function (e) {
        e.preventDefault();
        var tabKey = item.dataset.tab;
        if (tabKey) switchTab(tabKey, { reset: true });
    });
}

// ============================================================
// Tab 切换
// ============================================================

async function switchTab(tabKey, opts) {
    opts = opts || {};
    _currentTab = tabKey;

    if (window.DashUrl) {
        if (opts.reset) window.DashUrl.write({ tab: tabKey, folder: null, doc: null, mode: null });
        else window.DashUrl.write({ tab: tabKey });
    }

    await renderTab(tabKey, !!opts.force);
}

/**
 * 重新加载当前 tab（不改变 URL 参数、不重置 folder/doc/mode）。
 * 权限等级切换后调用：让页面内容按新等级重新取一次并重新执行脚本。
 */
async function reloadCurrentTab() {
    if (!_currentTab) return;
    await renderTab(_currentTab, true);
}

/** 当前正在展示的 tab（权限切换后要判断它在新等级下是否还打得开） */
function getCurrentTab() {
    return _currentTab;
}

// 静态面板（`dashboard.html` 里写死的 `#panel-<tab>`）：**内容不由后端下发**，
// 各自的数据/初始化由钩子负责，因此永远视为「可用」。
//   4 个基础项（workspace/notifications/docs/tools，来自 PRIMARY_MENU）在这里一并登记 ——
//   它们的菜单与内容都写死在前端，不该因为「不在后端列表里」而被判成不可用。
var STATIC_TABS = { home: true, settings: true };
PRIMARY_MENU.forEach(function (item) { STATIC_TABS[item.tab_key] = true; });

/**
 * 静态面板的初始化钩子：`tab_key` → 挂在 `window` 上的函数名。
 *
 * `renderTab()` 显示 `#panel-<tab_key>` 时调用它（幂等性由各自实现保证）：
 *   * home          → 打卡日历（dashboard.checkin.js::initCheckinButtons）
 *                     ⚠️ 它此前**从未被初始化**（函数只挂在 window 上，没人调用）→
 *                     日历标题停在硬编码的「2026年7月」；别让这里再退化成直接调用。
 *   * notifications → 拉取并渲染通知（dashboard.notifications.js）
 *   * docs          → 个人文档：复位到列表视图 + 绑定/加载（dashboard.pdocs.js）
 *   * settings      → 个人资料表单的**懒加载**（dashboard.profile.js：第一次打开设置
 *                     面板才发 GET /user/profile；注销状态那条仍走文件顶部的直接 import）
 */
var STATIC_PANEL_HOOKS = {
    home: 'initCheckinModule',
    workspace: 'initWorkspacePanel',
    notifications: 'initNotificationsPanel',
    docs: 'initPersonalDocsPanel',
    tools: 'initToolsPanel',
    settings: 'initProfilePanel',
};

/**
 * 该 tab 在当前身份/等级下是否还打得开。
 *
 * 用途：切换权限等级后，原来停留的管理页可能已经不在列表里（例如切到 Lv1）。
 * 那时继续重载只会渲染「权限不足」，不如回到默认页。
 * 判定只依据**服务端此次返回的列表**（外加静态面板白名单 `STATIC_TABS`），不做任何前端权限推断
 * —— 前端二次过滤历史上会吃掉服务端已授权的项（见 PROJECT_MEMORY §6.2）。
 */
function isTabAvailable(tabKey) {
    if (!tabKey) return true;
    if (STATIC_TABS[tabKey]) return true;
    var data = _menuData ? _menuData.data : null;
    if (!data) return true;      // 列表还没加载：不做判断，避免误跳
    var groups = [data.base_items, data.dynamic_items, data.admin_items];
    for (var i = 0; i < groups.length; i++) {
        var items = groups[i] || [];
        for (var j = 0; j < items.length; j++) {
            if (items[j] && items[j].tab_key === tabKey) return true;
        }
    }
    return false;
}

/** 把指定 tab 渲染出来（切换与重载共用同一条路径，避免两处逻辑漂移） */
async function renderTab(tabKey, force) {
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.style.display = 'none'; });

    var dynamicContainer = document.getElementById('dynamicContentContainer');
    if (dynamicContainer) dynamicContainer.innerHTML = '';
    releaseTool();

    document.querySelectorAll('.sidebar__nav-item').forEach(function (item) {
        item.classList.toggle('active', item.dataset.tab === tabKey);
    });
    // 侧边栏头像也是「个人主页」的入口（data-tab="home"），同步它的高亮
    var userTrigger = document.getElementById('sidebarUserTrigger');
    if (userTrigger) userTrigger.classList.toggle('is-active', tabKey === 'home');

    // 面板内静态页（个人主页 / 设置 / 4 个基础项）：内容写死在 dashboard.html 里
    var panel = document.getElementById('panel-' + tabKey);
    if (panel) {
        // 作废仍在飞行中的页面请求：否则慢响应回来会把内容写进已清空的容器，
        // 覆盖在静态面板下面（表现为「切到设置页却看到上一个 Tab 的残留内容」）。
        _pageLoadSeq++;
        releasePageScript();
        // ⭐ P1-5：静态面板不需要任何动态页样式 —— 连**上一个** tab 留下的一起回收，
        //    否则「页面设置」的全局类会跟着用户走到会话结束。
        clearDynamicPageStyles();
        panel.style.display = '';
        runStaticPanelHook(tabKey);
        // 静态面板没有内容接口，但仍要广播事件：外部（dashboard.js 等）统一监听
        // 'dashboard:tab-switched'，漏发会让它们认为「这个 tab 从没被打开过」。
        document.dispatchEvent(new CustomEvent('dashboard:tab-switched', {
            detail: { tabKey: tabKey, page: null },
        }));
        return;
    }

    if (typeof tabKey === 'string' && tabKey.indexOf('tool_') === 0) {
        await loadAndInjectTool(tabKey, force);
        return;
    }

    await loadAndInjectPage(tabKey, force);
}

/**
 * 静态面板的初始化（幂等；失败只告警，不能让切 Tab 崩掉）。
 *
 * 钩子名见 `STATIC_PANEL_HOOKS`，实现在各自的模块里（`dashboard.checkin.js` /
 * `dashboard.notifications.js` / `dashboard.pdocs.js`）。
 * ⚠️ 钩子可能还没注册（脚本加载顺序 / 模块加载失败）：那就跳过，
 * 但**面板本身照常显示** —— 静态内容是 dashboard.html 里的 HTML，不依赖钩子。
 */
function runStaticPanelHook(tabKey) {
    // 注销状态每次进入都刷新（它在 deletion.js 里，通过直接 import 拿到）
    if (tabKey === 'settings') {
        renderDeletionStatus();
        // ⭐ 2026-11-15：设置面板的「数据导出」区块（实现在 dashboard.pdocs.js）。
        //   单独调而不是塞进 STATIC_PANEL_HOOKS：那张表是「一个 tab 一个钩子」，
        //   而这里必须照样保留 settings → initProfilePanel（资料表单懒加载）。
        //   钩子可能还没注册（模块加载失败 / 顺序）→ 跳过，面板本身照常显示。
        try {
            if (typeof window.initSettingsExportPanel === 'function') {
                window.initSettingsExportPanel();
            }
        } catch (e) {
            console.warn('[MENU] 数据导出区块初始化失败:', e);
        }
    }
    var hookName = STATIC_PANEL_HOOKS[tabKey];
    if (!hookName) return;
    var hook = window[hookName];
    if (typeof hook !== 'function') {
        console.warn('[MENU] 静态面板初始化钩子未就绪:', tabKey, hookName);
        return;
    }
    try {
        hook();
    } catch (e) {
        console.warn('[MENU] 静态面板初始化失败:', tabKey, e);
    }
}

// ============================================================
// 页面内容：取回 → 注入 → 执行
// ============================================================

/** 取页面内容（带内存缓存；force=true 时强制重新拉取） */
async function fetchPageContent(tabKey, force) {
    if (!force && _pageCache[tabKey]) return _pageCache[tabKey];
    var res = await fetchJSON('/api/v0/user/pages/' + encodeURIComponent(tabKey));
    if (res && res.code === 200 && res.data) {
        _pageCache[tabKey] = res.data;
        return res.data;
    }
    return { __error: true, code: (res && res.code) || 500, msg: (res && res.msg) || '页面加载失败' };
}

function pageErrorHtml(page) {
    var code = page && page.code;
    var title = code === 403 ? '权限不足' : (code === 404 ? '页面不存在或未安装' : '页面加载失败');
    var detail = (page && page.msg) ? page.msg : '';
    return '<div class="empty-state">'
        + '<div class="empty-state__icon">' + (code === 403 ? '🔒' : '📄') + '</div>'
        + '<p class="empty-state__text">' + escapeMenuText(title) + '</p>'
        + (detail ? '<p class="empty-state__hint">' + escapeMenuText(detail) + '</p>' : '')
        + '</div>';
}

/** 注入页面样式（同名 style 标签只保留一份） */
function ensurePageStyles(tabKey, css) {
    var id = 'dynamicPageStyle-' + tabKey;
    var el = document.getElementById(id);
    if (!css) {
        if (el && el.parentNode) el.parentNode.removeChild(el);
        return;
    }
    if (!el) {
        el = document.createElement('style');
        el.id = id;
        document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
}

/**
 * ⭐ P1-5（2026-10-15 审查）：回收**所有**动态页面注入的 <style>。
 *
 * 根因：`ensurePageStyles(tabKey, css)` 只在「同一个 tab 再次注入」时复用/移除它自己那一份；
 * 切到**静态面板**（工作台/通知/个人文档/设置…）或别的 tab 时没人清理，页面样式会一直留在
 * `document.head` 到会话结束。`pages/admin-menu/site.css` 又重定义了 `.empty-state` /
 * `.form-row` / `.switch` / `.modal-*` 等**全站共用类** → 访问过一次「页面设置」后，
 * 全站弹窗内边距、空态、表单排版都被它接管（等特异性 + 后加载的 head 末尾规则胜出）。
 *
 * 两处一起修才是完整的：这里负责"离开时回收"，`pages/admin-menu/site.css` 负责"在场时隔离"。
 */
function clearDynamicPageStyles() {
    var nodes = document.querySelectorAll('style[id^="dynamicPageStyle-"]');
    for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
    }
}

function releasePageScript() {
    if (_pageScriptEl && _pageScriptEl.parentNode) {
        _pageScriptEl.parentNode.removeChild(_pageScriptEl);
    }
    _pageScriptEl = null;
    if (_pageBlobUrl) {
        try { URL.revokeObjectURL(_pageBlobUrl); } catch (e) { /* 忽略 */ }
        _pageBlobUrl = null;
    }
}

/** 卸载当前工具面板（移除 shadow 监听、清空内容） */
function releaseTool() {
    if (!_toolHandle) return;
    try { _toolHandle.dispose(); } catch (e) { console.warn('[MENU] 工具面板卸载失败:', e); }
    _toolHandle = null;
}

/**
 * 执行页面脚本：把后端下发的 JS 包成 Blob，用真实 <script src=blob:> 加载。
 * 不使用 eval / new Function / 内联 <script>（CSP 已禁），也不把 token 放进 URL。
 */
function runPageScript(tabKey, js) {
    releasePageScript();
    if (!js || !String(js).trim()) return Promise.resolve(true);

    var url;
    try {
        url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }));
    } catch (e) {
        console.error('[MENU] 页面脚本 Blob 创建失败:', tabKey, e);
        return Promise.resolve(false);
    }
    _pageBlobUrl = url;

    return new Promise(function (resolve) {
        var script = document.createElement('script');
        script.id = 'dynamicPageScript';
        script.src = url;
        script.onload = function () {
            // 脚本已执行完，Blob URL 可以立即释放
            if (_pageBlobUrl === url) {
                try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ }
                _pageBlobUrl = null;
            }
            resolve(true);
        };
        script.onerror = function () {
            console.warn('[MENU] 页面脚本执行失败（可能被 CSP 拦截）:', tabKey);
            resolve(false);
        };
        _pageScriptEl = script;
        document.head.appendChild(script);
    });
}

async function fetchToolContent(tabKey, force) {
    if (!force && _toolCache[tabKey]) return _toolCache[tabKey];
    var res = await fetchJSON('/api/v0/user/tools/' + encodeURIComponent(tabKey));
    if (res && res.code === 200 && res.data) {
        _toolCache[tabKey] = res.data;
        return res.data;
    }
    return { __error: true, code: (res && res.code) || 500, msg: (res && res.msg) || '工具加载失败' };
}

function toolErrorHtml(tool) {
    var code = tool && tool.code;
    var title = code === 403 ? '无权使用该工具'
        : (code === 404 ? '工具不存在或未安装' : '工具加载失败');
    var detail = (tool && tool.msg) ? tool.msg : '';
    return '<div class="empty-state">'
        + '<div class="empty-state__icon">' + (code === 403 ? '🔒' : '🧰') + '</div>'
        + '<p class="empty-state__text">' + escapeMenuText(title) + '</p>'
        + (detail ? '<p class="empty-state__hint">' + escapeMenuText(detail) + '</p>' : '')
        + '</div>';
}

async function loadAndInjectTool(tabKey, force) {
    var container = document.getElementById('dynamicContentContainer');
    if (!container) return;

    var seq = ++_pageLoadSeq;
    releasePageScript();
    releaseTool();
    clearDynamicPageStyles();
    container.innerHTML = '<p class="loading-text">加载中...</p>';

    if (typeof tabKey !== 'string' || !TAB_KEY_RE.test(tabKey)) {
        container.innerHTML = toolErrorHtml({ code: 404 });
        return;
    }

    var payload = await fetchToolContent(tabKey, force);
    if (seq !== _pageLoadSeq) return;
    if (payload.__error) {
        container.innerHTML = toolErrorHtml(payload);
        return;
    }
    if (!window.ToolView || typeof window.ToolView.mount !== 'function') {
        container.innerHTML = toolErrorHtml({ code: 500, msg: '工具渲染器未加载' });
        return;
    }
    try {
        _toolHandle = window.ToolView.mount(container, payload);
    } catch (e) {
        console.error('[MENU] 工具渲染失败:', tabKey, e);
        container.innerHTML = toolErrorHtml({ code: 500, msg: '工具渲染失败' });
        return;
    }
    document.dispatchEvent(new CustomEvent('dashboard:tab-switched', {
        detail: { tabKey: tabKey, page: null, tool: payload },
    }));
}

async function loadAndInjectPage(tabKey, force) {
    var container = document.getElementById('dynamicContentContainer');
    if (!container) return;

    releaseTool();
    var seq = ++_pageLoadSeq;
    container.innerHTML = '<p class="loading-text">加载中...</p>';

    if (typeof tabKey !== 'string' || !TAB_KEY_RE.test(tabKey)) {
        console.error('[MENU] 非法 tabKey:', tabKey);
        container.innerHTML = PAGE_MISSING_HTML;
        return;
    }

    var page = await fetchPageContent(tabKey, force);
    if (seq !== _pageLoadSeq) return;      // 期间已切换到其它 tab

    if (page.__error) {
        container.innerHTML = pageErrorHtml(page);
        return;
    }

    container.innerHTML = page.html || PAGE_MISSING_HTML;
    ensurePageStyles(tabKey, page.css || '');

    await runPageScript(tabKey, page.js || '');
    if (seq !== _pageLoadSeq) return;

    document.dispatchEvent(new CustomEvent('dashboard:tab-switched', {
        detail: { tabKey: tabKey, page: page },
    }));
}

function getCurrentMenuData() {
    return _menuData ? _menuData.data : null;
}

/** 清空页面缓存（例如管理端刚同步过页面后调用） */
function clearPageCache() {
    _pageCache = Object.create(null);
    _toolCache = Object.create(null);
}

// ===== ES Module exports =====
const DashboardMenu = {
    loadMenu, renderMenu, switchTab, reloadCurrentTab,
    getCurrentTab, isTabAvailable,
    getCurrentMenuData, clearPageCache, BUILD_VERSION,
};
export default DashboardMenu;
export {
    loadMenu, renderMenu, switchTab, reloadCurrentTab,
    getCurrentTab, isTabAvailable,
    getCurrentMenuData, clearPageCache, DashboardMenu,
};

// ===== 兼容层 =====
window.DashboardMenu = DashboardMenu;
