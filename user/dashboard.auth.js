/**
 * dashboard.auth.js
 * 用户认证、权限按钮、主题切换、邮箱验证
 * Phase 2: ES Module — 共享资源通过 window 访问
 */
import DashboardMenu from './dashboard.menu.js?v=20261130b';

// ===== 从 window 获取共享资源 =====
var AuthGuard = window.AuthGuard;
var API_BASE_URL = window.API_BASE_URL;
var BASE_PATH = window.BASE_PATH;
var $ = window.$;
var $$ = window.$$;
var on = window.on;
var showToast = window.showToast;
var setBtnState = window.setBtnState;
var fallbackCopy = window.fallbackCopy;
var Toast = window.Toast;
var ThemeEngine = window.ThemeEngine;

const ROLE_NAMES = {
    0: '未登录',
    1: '普通用户',
    2: '一级管理员',
    3: '二级管理员',
    4: '三级管理员',
    5: '超级管理员'
};

/** 侧边栏切换 */
function initSidebarToggle() {
    const menuBtn = $('menuToggle');
    const sidebar = $('dashboardSidebar');
    const closeBtn = $('sidebarClose');
    const overlay = $('sidebarOverlay');
    const dashboardNav = $('dashboardNav');

    const openSidebar = () => {
        sidebar.classList.add('dashboard-sidebar--open');
        overlay.classList.add('sidebar-overlay--visible');
    };

    const closeSidebar = () => {
        sidebar.classList.remove('dashboard-sidebar--open');
        overlay.classList.remove('sidebar-overlay--visible');
    };

    on(menuBtn, 'click', openSidebar);
    on(closeBtn, 'click', closeSidebar);
    on(overlay, 'click', (e) => { if (e.target === overlay) closeSidebar(); });

    const userTrigger = $('sidebarUserTrigger');
    if (userTrigger) {
        userTrigger.style.cursor = 'pointer';
        on(userTrigger, 'click', () => {
            if (DashboardMenu) DashboardMenu.switchTab('home');
            closeSidebar();
        });
    }
}

/** 设置按钮绑定 */
function initSettingsButton() {
    const settingsBtn = $('settingsBtn');
    if (settingsBtn) {
        on(settingsBtn, 'click', () => {
            if (DashboardMenu) DashboardMenu.switchTab('settings');
            const overlay = $('sidebarOverlay');
            const sidebar = $('dashboardSidebar');
            if (sidebar) sidebar.classList.remove('dashboard-sidebar--open');
            if (overlay) overlay.classList.remove('sidebar-overlay--visible');
        });
    }
}

/**
 * 最近一次渲染用的 user 对象。
 *
 * 用途：`dashboard.profile.js` 保存资料 / 换头像后要**就地重绘**侧边栏与个人主页，
 * 而接口只回新的 profile 字典 —— 用这里的缓存补齐 `username` / `current_level`
 * 等资料以外的字段，避免复制一份 renderUserProfile 的渲染逻辑。
 */
let _lastRenderedUser = null;

/** 渲染用户信息 */
function renderUserProfile(user, DEFAULT_AVATAR, DEFAULT_BANNER) {
    const profile = user.profile || {};
    const avatar = profile.avatar || DEFAULT_AVATAR;
    const banner = profile.banner || DEFAULT_BANNER;
    const curLevel = user.current_level || 1;
    const maxLevel = user.max_level || 1;
    const roleName = ROLE_NAMES[curLevel] || '未知';
    // 展示名：昵称优先、为空回退账号名。服务端 `UserProfile.to_dict()` 已经算好
    // `display_name`，这里再兜一层是为了兼容老响应（只带 nickname）与未登录态。
    const displayName = profile.display_name || profile.nickname || user.username;

    const sidebarAvatar = $('sidebarAvatar');
    if (sidebarAvatar) {
        sidebarAvatar.src = avatar;
        sidebarAvatar.onerror = function() { this.src = DEFAULT_AVATAR; };
    }

    const sidebarUsername = $('sidebarUsername');
    if (sidebarUsername) sidebarUsername.textContent = displayName;

    const sidebarUserRole = $('sidebarUserRole');
    if (sidebarUserRole) sidebarUserRole.textContent = roleName;

    const profileAvatar = $('profileAvatar');
    if (profileAvatar) {
        profileAvatar.src = avatar;
        profileAvatar.onerror = function() { this.src = DEFAULT_AVATAR; };
    }

    const profileUsername = $('profileUsername');
    if (profileUsername) profileUsername.textContent = displayName;

    const profileBadge = $('profileBadge');
    if (profileBadge) {
        profileBadge.textContent = maxLevel > curLevel
            ? `Lv.${curLevel} ${roleName} (最高 Lv.${maxLevel})`
            : `Lv.${curLevel} ${roleName}`;
    }

    const profileIntro = $('profileIntro');
    if (profileIntro) {
        profileIntro.textContent = profile.introduction || '这个人很懒，什么都没留下';
    }

    const bannerImg = $('bannerImg');
    if (bannerImg) {
        // ⭐ P1-6（2026-10-15 审查）：`onerror` 把横幅 `display:none`，但成功路径
        //    只重设 `src`、从不恢复 `display` → 一次加载失败后，即使保存了有效的新图，
        //    也要刷新整页才看得见（refreshUserProfileLocal 走的就是这条路径）。
        //    每次渲染先清掉上一次留下的内联隐藏；本次若真的取不到图，onerror 再隐藏。
        bannerImg.style.display = '';
        bannerImg.onerror = function() { this.style.display = 'none'; };
        bannerImg.src = banner;
    }

    _lastRenderedUser = user;
}

/**
 * 用新的 profile 字段**就地重绘**侧边栏与个人主页（不刷新页面）。
 *
 * `dashboard.profile.js` 在「保存资料 / 上传头像 / 移除头像」成功后调用它：
 * 服务端回的是完整的 profile 字典（`PUT /api/v0/user/profile` 的 data），
 * 这里与最近一次渲染的 user 对象合并后走同一条渲染路径，保证两处显示一致。
 *
 * @param {object} profilePatch 服务端返回的 profile 字段（可为部分字段）
 * @returns {boolean} 是否真的重绘了（从未渲染过用户时返回 false，由调用方兜底）
 */
function refreshUserProfileLocal(profilePatch) {
    if (!_lastRenderedUser) return false;
    const merged = Object.assign({}, _lastRenderedUser, {
        profile: Object.assign({}, _lastRenderedUser.profile || {}, profilePatch || {}),
    });
    renderUserProfile(
        merged,
        window.DEFAULT_AVATAR || `${BASE_PATH}/favicon.png`,
        window.DEFAULT_BANNER || ''
    );
    return true;
}

/** 渲染顶部导航认证状态 */
function renderTopNavAuth(user) {
    const authContainer = $('auth-container');
    if (!authContainer) return;

    // ⚠️ 重建前先拆上一轮面板：本函数会被重复调用（换头像 / 切等级后会重绘），
    //    清空容器只删节点，document 上的监听必须显式摘，否则泄漏。
    if (window.AvatarMenu) window.AvatarMenu.teardown();

    authContainer.innerHTML = '';

    const navLoginLinks = $$('.header__nav a[href*="login"]');
    const navRegisterLinks = $$('.header__nav a[href*="register"]');

    const avatar = (user.profile && user.profile.avatar) ? user.profile.avatar : '';
    const defaultAvatar = `${BASE_PATH}/favicon.png`;

    const userEl = document.createElement('div');
    userEl.className = 'user-info';

    const img = document.createElement('img');
    img.src = avatar || defaultAvatar;
    img.alt = user.username;
    img.className = 'user-avatar';
    img.onerror = function() { this.src = defaultAvatar; };
    userEl.appendChild(img);

    const usernameLink = document.createElement('a');
    usernameLink.href = `${BASE_PATH}/user/dashboard.html`;
    usernameLink.className = 'username';
    usernameLink.textContent = user.username;
    userEl.appendChild(usernameLink);

    const logoutLink = document.createElement('a');
    logoutLink.href = '#';
    logoutLink.className = 'logout-link';
    logoutLink.id = 'logoutBtn';
    logoutLink.textContent = '退出';
    userEl.appendChild(logoutLink);

    authContainer.appendChild(userEl);

    // ⭐ 2026-11-15：顶栏头像下拉面板与主站共用 `js/avatar-menu.js` 的**唯一**实现。
    //    本页不加载 js/index.js（面板原先只长在那里），所以必须在这里自己接一次；
    //    window.AvatarMenu 缺失时（漏引 script）退化为「只有头像 + 用户名」，不抛错。
    if (window.AvatarMenu) {
        const userMenuPanel = window.AvatarMenu.build(user);
        authContainer.appendChild(userMenuPanel);
        // class 只负责光标与展开态样式（core.css 的 .user-menu-trigger）
        img.classList.add('user-menu-trigger');
        usernameLink.classList.add('user-menu-trigger');
        window.AvatarMenu.bind([img, usernameLink], userMenuPanel);
    } else {
        console.warn('未加载 js/avatar-menu.js，右上角用户菜单不可用');
    }

    navLoginLinks.forEach(link => link.style.display = 'none');
    navRegisterLinks.forEach(link => link.style.display = 'none');

    const logoutBtn = $('logoutBtn');
    if (logoutBtn) {
        on(logoutBtn, 'click', (e) => {
            e.preventDefault();
            AuthGuard.clearToken();
            localStorage.removeItem('guest_view_mode');
            window.location.replace(`${BASE_PATH}/login.html?_t=${Date.now()}`);
        });
    }
}

/**
 * 权限等级按钮渲染。
 *
 * ⚠️ 参数兼容两种签名（与 `js/index.js` 的同名函数保持一致）：
 *   * **对象** `{current_level, max_level}` —— 仪表盘自己的调用方（`initAuthModules`）；
 *   * **数字** 真实等级 —— `js/index.js::renderAuthStatus` 的调用方（主站页面）。
 *   两者都挂 `window.renderPermissionButtons`，历史上谁后加载谁生效：
 *   被主站那份覆盖后，仪表盘传的对象会被当成数字 → `realLevel` 变 NaN → **按钮整个消失**；
 *   反过来主站传的数字被这份当成对象 → `current_level` 恒 undefined → **高亮永远停在 Lv1**。
 *   所以这里做一次归一化，任何一份代码被后加载都能正确工作。
 */
function normalizePermissionArgs(input) {
    if (input && typeof input === 'object') {
        const current = parseInt(input.current_level != null ? input.current_level : input.level, 10);
        const max = parseInt(input.max_level != null ? input.max_level : input.real_level, 10);
        return {
            currentLevel: Number.isFinite(current) ? current : 1,
            maxLevel: Number.isFinite(max) ? max : 1,
        };
    }
    const real = parseInt(input, 10);
    const np = window.__nowPermission || {};
    const current = parseInt(np.level, 10);
    return {
        currentLevel: Number.isFinite(current) ? current : 1,
        maxLevel: Number.isFinite(real) ? real : 1,
    };
}

function renderPermissionButtons(userInfo) {
    const container = $('permissionButtons');
    if (!container) return;

    container.innerHTML = '';

    const normalized = normalizePermissionArgs(userInfo);
    const curLevel = normalized.currentLevel || 1;
    const maxLevel = normalized.maxLevel || 1;

    if (maxLevel <= 1) return;

    for (let lv = 1; lv <= maxLevel; lv++) {
        const btn = document.createElement('button');
        btn.className = 'perm-btn';
        // ⚠️ 高亮类名必须与 css/components.css 中的 `.perm-btn--current` 一致。
        // 这里曾误写成 `--active`，CSS 里没有该类 → 任何等级都不高亮，
        // 用户无法从界面判断「当前是哪一级」。
        if (lv === curLevel) btn.classList.add('perm-btn--current');
        btn.textContent = lv;
        btn.title = `${ROLE_NAMES[lv]}`;
        if (lv !== curLevel) {
            on(btn, 'click', () => switchLevel(lv));
        }
        container.appendChild(btn);
    }
}

/**
 * 主站（`js/index.js`）侧的切换入口。
 *
 * `js/index.js::handlePermissionClick` 会调用 `/auth/switch-permission` 然后**整页刷新**。
 * 仪表盘是单页应用，不需要整页刷新 —— 这里把它接到 `switchLevel()`：
 * 同一套请求 + 就地重绘 + 重载当前 Tab。这样无论 window 上挂的是哪一份实现，
 * 点击行为都正确（历史问题：两份实现的签名与刷新语义不同，互相覆盖后行为不一致）。
 */
async function handlePermissionClick(level) {
    await switchLevel(level);
}

/** 切换等级 */
async function switchLevel(targetLevel) {
    try {
        const token = AuthGuard.getToken();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const res = await fetch(`${API_BASE_URL}/api/v0/auth/switch-permission`, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({ target_level: targetLevel })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            Toast.show(err.msg || '切换权限失败');
            return;
        }
        const data = await res.json();
        const np = data.data || {};
        AuthGuard.setToken(np.access_token, np.expires_in);

        // 运行时权限先落盘：等级切换后的所有渲染都必须读这份最新值。
        // 注意 context 阈值与后端一致是 >= 2（见 services/auth_service.py::switch_permission），
        // 历史上前端误写成 >= 4，会让 Lv2/Lv3 切完拿不到 admin 上下文。
        const newLevel = (np.now_permission && np.now_permission.level) || targetLevel;
        window.__nowPermission = np.now_permission
            || { level: newLevel, context: newLevel >= 2 ? 'admin' : null, nodes: [] };

        Toast.show(`已切换到 Lv.${targetLevel} ${ROLE_NAMES[targetLevel]}`, 'success');

        // 1. 立即按新等级重画按钮：高亮必须在「点完就有反馈」，
        //    不能等 /user/menu 返回 —— 否则 user_info 慢或失败时高亮会停在旧等级。
        //    此时还不知道真实最高等级，先按当前等级画，下面用服务端数据补全范围。
        renderPermissionButtons({ current_level: newLevel, max_level: newLevel });

        // 2. 重新拉一次 user_info（用户名/最高等级/按钮范围），成功则覆盖上面的临时范围
        if (typeof window.renderUserInfo === 'function') {
            const freshToken = AuthGuard.getToken();
            if (freshToken) await window.renderUserInfo(freshToken);
        }

        // 3. 重画侧边栏（管理菜单按新身份显隐）。
        //    ⚠️ 必须在重载 Tab **之前**：列表决定了当前 Tab 在新等级下还打不打得开。
        await DashboardMenu.loadMenu();

        // 4. ⭐ 重载当前正在看的 Tab —— 否则页面上还留着按旧等级渲染的内容，
        //    表现为「切了以后页面内容没跟着变」。
        //    若该页面在新等级下已不在列表里（例如切到 Lv1 时正停在管理页），
        //    继续重载只会得到 403「权限不足」，所以改落到默认页（工作台）。
        //    等级按钮始终可见，随时可以再切回去，不会「切了就回不来」。
        const currentTab = DashboardMenu.getCurrentTab ? DashboardMenu.getCurrentTab() : null;
        if (currentTab && DashboardMenu.isTabAvailable && !DashboardMenu.isTabAvailable(currentTab)) {
            // force=true：与 reloadCurrentTab 一致，按新等级重新取一次内容（不吃旧缓存）。
            await DashboardMenu.switchTab('workspace', { reset: false, force: true });
        } else {
            await DashboardMenu.reloadCurrentTab();
        }
    } catch (e) {
        console.warn('切换权限异常:', e);
        Toast.show('网络错误');
    }
}

/** 初始化主题切换（幂等：initAuthModules 可能被多次调用，重复绑定会让一次点击发 2 个 PUT） */
let _themeOptionsBound = false;
function initThemeOptions(token) {
    const options = $('themeOptions');
    if (!options || _themeOptionsBound) return;
    _themeOptionsBound = true;
    on(options, 'click', (e) => {
        const btn = e.target.closest('.theme-opt');
        if (!btn) return;
        const theme = btn.dataset.theme;
        ThemeEngine.applyTheme(theme);
        if (token) ThemeEngine.syncThemeToServer(theme, token);
        showToast('主题已切换', 'success');
    });
}

/**
 * 邮箱验证 - 检查状态
 *
 * ⚠️ 2026-10-25 修复（「验证邮箱」卡片永远不显示）：
 *   `GET /api/v0/user/menu` 的 `user_info` **不含 email**（服务端
 *   `UserService._menu_payload` 只给 id / username / 各级别 / group / nodes / profile），
 *   所以调用方传进来的 `user.email` 恒为 `undefined` —— 原来那句
 *   `if (!email) return;` 于是**每次都提前返回**，整个「验证邮箱」区域一次都没渲染过。
 *
 *   现在以 `/api/v0/auth/email-status` 自己返回的 email 为准（它本来就有），
 *   入参 email 只作兜底；拿不到邮箱地址才跳过（否则会显示「验证邮箱: 」空值）。
 */
async function checkEmailVerificationStatus(token, email) {
    if (!token) return;

    let response;
    try {
        response = await fetch(`${API_BASE_URL}/api/v0/auth/email-status`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
    } catch (error) {
        console.error('检查邮箱验证状态失败:', error);
        return;
    }

    let data = null;
    try {
        data = await response.json();
    } catch (error) {
        console.error('解析邮箱验证状态失败:', error);
        return;
    }
    if (!response.ok || !data || data.code !== 200) return;

    const info = data.data || {};
    if (info.email_verified) return;          // 已验证：不显示卡片

    const mail = info.email || email || '';
    if (!mail) {
        console.warn('[email-verify] 邮箱未验证，但接口没给出邮箱地址，跳过验证卡片');
        return;
    }
    showEmailVerificationSection(mail);
}

/** 邮箱验证 - 显示验证区域 */
let pendingEmailCode = null;
function showEmailVerificationSection(email) {
    const section = $('emailVerificationSection');
    const descEl = $('verificationDesc');

    if (!section) return;

    if (descEl) {
        descEl.textContent = `验证邮箱: ${email}`;
    }

    section.style.display = 'block';

    const verifyBtn = $('verifyEmailBtn');
    const codeInput = $('verificationCodeInput');
    const resendBtn = $('resendCodeBtn');

    if (verifyBtn && codeInput) {
        on(verifyBtn, 'click', () => handleVerifyEmail(codeInput.value));
    }

    if (resendBtn) {
        on(resendBtn, 'click', handleResendCode);
    }

    if (pendingEmailCode && codeInput) {
        codeInput.value = pendingEmailCode;

        let copied = false;
        try {
            if (navigator.clipboard && window.isSecureContext) {
                navigator.clipboard.writeText(pendingEmailCode).then(() => {
                    copied = true;
                }).catch(() => {
                    copied = fallbackCopy(pendingEmailCode);
                });
            } else {
                copied = fallbackCopy(pendingEmailCode);
            }
        } catch (e) {
            console.warn('复制验证码失败', e);
        }

        setTimeout(() => {
            if (copied) {
                showToast('验证码已自动填入并复制到剪贴板', 'success');
            } else {
                showToast('验证码已自动填入，请手动复制', 'info');
            }
        }, 300);

        pendingEmailCode = null;
    }
}

/** 邮箱验证 - 处理验证 */
async function handleVerifyEmail(code) {
    if (!code || code.length !== 6) {
        showToast('请输入6位验证码');
        return;
    }

    const token = AuthGuard.getToken();
    if (!token) {
        AuthGuard.handleAuthError();
        return;
    }

    const verifyBtn = $('verifyEmailBtn');
    const codeInput = $('verificationCodeInput');

    try {
        setBtnState(verifyBtn, true, '验证中...');

        const response = await fetch(`${API_BASE_URL}/api/v0/auth/verify-email`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ code })
        });

        const data = await response.json();
        if (response.ok && data.code === 200) {
            showToast('邮箱验证成功！', 'success');
            const section = $('emailVerificationSection');
            if (section) section.style.display = 'none';
        } else {
            showToast(data.msg || '验证失败');
        }
    } catch (error) {
        console.error('邮箱验证失败:', error);
        showToast('网络错误，请重试');
    } finally {
        setBtnState(verifyBtn, false, '验证');
        if (codeInput) codeInput.value = '';
    }
}

/** 邮箱验证 - 重新发送 */
async function handleResendCode() {
    const token = AuthGuard.getToken();
    if (!token) {
        AuthGuard.handleAuthError();
        return;
    }

    const resendBtn = $('resendCodeBtn');

    try {
        setBtnState(resendBtn, true, '发送中...');

        const response = await fetch(`${API_BASE_URL}/api/v0/auth/resend-verification`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();
        if (response.ok && data.code === 200) {
            showToast('验证码已发送至您的邮箱', 'success');
        } else {
            showToast(data.msg || '发送失败');
        }
    } catch (error) {
        console.error('重发验证码失败:', error);
        showToast('网络错误，请重试');
    } finally {
        setBtnState(resendBtn, false, '重新发送验证码');
    }
}

/** 解析 URL 中的邮箱验证码 */
function parsePendingEmailCode() {
    try {
        const urlParams = new URLSearchParams(window.location.search);
        const code = urlParams.get('code');
        if (code && /^\d{6}$/.test(code)) {
            pendingEmailCode = code;
            const cleanUrl = window.location.origin + window.location.pathname + window.location.hash;
            window.history.replaceState({}, document.title, cleanUrl);
        }
    } catch (e) {
        console.warn('解析 URL 参数失败', e);
    }
}

/** 认证模块初始化入口 */
function initAuthModules(token, user) {
    const defaultAvatar = window.DEFAULT_AVATAR || `${BASE_PATH}/favicon.png`;
    const defaultBanner = window.DEFAULT_BANNER || '';
    renderUserProfile(user, defaultAvatar, defaultBanner);
    renderPermissionButtons(user);
    renderTopNavAuth(user);

    // ⭐ 2026-10-25：邮件里的「一键验证」链接是 user/dashboard.html?code=123456。
    //   parsePendingEmailCode() 一直存在，但**从来没人调用**过 → 打开这种链接什么都不会发生
    //   （既不填码、也不自动验证）。必须在 checkEmailVerificationStatus 之前调用：
    //   卡片渲染时才会消费 pendingEmailCode，顺序反了就赶不上。
    parsePendingEmailCode();
    checkEmailVerificationStatus(token, user.email);
    initThemeOptions(token);
}

/** 发送邮箱验证码 */
async function sendVerificationEmail() {
    await handleResendCode();
}

// ===== ES Module exports =====
export {
    initAuthModules, renderUserProfile, renderTopNavAuth, renderPermissionButtons,
    switchLevel, initSidebarToggle, initSettingsButton, sendVerificationEmail,
    handlePermissionClick, normalizePermissionArgs, ROLE_NAMES, refreshUserProfileLocal,
};

// ===== 兼容层 =====
// ⚠️ 与 `js/index.js` 一样使用 `||`：**先加载者胜**。
//    `dashboard.html` 不加载 index.js，所以这里挂上去的就是仪表盘自己的实现；
//    但这保证了将来若有页面同时加载两者，也不会出现「后加载的把另一份覆盖成签名不兼容的实现」。
window.renderPermissionButtons = window.renderPermissionButtons || renderPermissionButtons;
window.handlePermissionClick = window.handlePermissionClick || handlePermissionClick;