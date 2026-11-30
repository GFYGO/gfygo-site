/**
 * login.js - 登录页交互逻辑
 *
 * ⚠️ 本次修复的核心：**表单绑定与 Turnstile 是否可用必须解耦**。
 *    以前 bindForm() 只在 window.onTurnstileReady（= SDK 加载成功的回调）里被调用，
 *    于是只要 SDK 没加载成功（被广告拦截扩展拦下、网络不通、被墙、CSP 变动……），
 *    #loginForm 上就**根本没有 submit 监听**：点「登录」会退化成浏览器原生表单提交
 *    （GET 当前页 + 把用户名密码拼在 URL 上），表现就是「点了没反应 / 页面闪一下」，
 *    而且一句提示都没有 —— 比看到「人机验证失败」更难排查。
 *    现在：DOM 一就绪就绑定表单；Turnstile 只负责产出 token，挂不挂得上都不影响提交逻辑。
 *
 * Turnstile 的挂载、错误码提示、过期自动重发等逻辑都在 js/turnstile-widget.js。
 */

//: 站点密钥（与 site-back/.env 的 TURNSTILE_SITE_KEY、Cloudflare 后台的 widget 必须一致）
const LOGIN_SITEKEY = '0x4AAAAAAECyOCbL7qIJUOgg';

/**
 * ⭐ P2（2026-10-15 审查）：登录后的回跳地址（`?redirect=`）。
 *
 * 背景：发现页在需要登录时会跳 `login.html?redirect=<当前路径>`（见 js/discover.js 的
 * requireLogin），但本页原先恒定跳 `./user/dashboard.html` → `?redirect=` 被完全忽略，
 * 用户登录后回不到刚才看的详情页。
 *
 * ⚠️ **只接受站内相对路径**（防开放重定向）：
 *   * 必须以单个 `/` 开头（`//evil.com` 与 `/\\evil.com` 都是协议相对跳转，拒绝）；
 *   * 不含 scheme（`:`）、反斜杠、控制字符；
 *   * 长度上限 2048。
 * 任何不合规的取值一律**静默回落到**默认页，不报错（用户看到的只是正常登录）。
 */
function safeLoginRedirect() {
    var fallback = './user/dashboard.html';
    var raw = '';
    try {
        raw = new URLSearchParams(window.location.search).get('redirect') || '';
    } catch (e) {
        return fallback;
    }
    if (!raw || raw.length > 2048) return fallback;
    if (raw.charAt(0) !== '/') return fallback;
    if (raw.charAt(1) === '/' || raw.charAt(1) === '\\') return fallback;
    if (raw.indexOf('\\') !== -1 || raw.indexOf(':') !== -1) return fallback;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
    return raw;
}
//: 由 js/turnstile-widget.js 的 mount() 返回，负责取 token / 重置
let loginWidget = null;
let loginBound = false;
/* ⭐ 2026-11-30（UI / 交互一致性批次）：提交进行中的标志。
   旧实现提交期间按钮**完全没有任何忙碌态**（本页连 js/utils.js 都不加载），
   慢网里连点 N 下就会并发发 N 次 /auth/login；Turnstile token 是一次性的，
   于是第 2 次起必然失败，用户看到的是「一会儿成功一会儿又报错」。 */
let loginSubmitting = false;

/** DOM 就绪回调（脚本在 body 末尾，通常 readyState 已经是 interactive） */
function onLoginDomReady(fn) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fn);
    } else {
        fn();
    }
}

onLoginDomReady(function () {
    mountLoginWidget();
    bindLoginForm();     // ← 无条件绑定，不看 Turnstile 的脸色
});

/**
 * 挂载人机验证组件。
 * 挂不上也**不影响表单绑定**：提交时会由 requireLoginToken() 拦下并说明原因，
 * 同时组件下方会显示带「重新验证」按钮的提示条（见 turnstile-widget.js）。
 */
function mountLoginWidget() {
    const container = document.getElementById('turnstile-widget-login');
    if (!container) return;
    if (typeof TurnstileWidget === 'undefined') {
        // 连公共模块都没加载出来（极端情况）：至少把话说清楚，而不是静默失效
        if (typeof Toast !== 'undefined') Toast.show('人机验证脚本未加载，请刷新页面重试');
        return;
    }
    loginWidget = TurnstileWidget.mount(container, { sitekey: LOGIN_SITEKEY });
}

/**
 * 取一个可提交的 token；取不到时返回 null 并已经给出**具体原因**。
 * 区分「组件没挂上」「用户还没完成验证」「挑战报错」几种情况，
 * 不再把它们混成一句含糊的「登录失败」。
 */
function requireLoginToken() {
    if (!loginWidget) {
        if (typeof Toast !== 'undefined') Toast.show('人机验证未初始化，请刷新页面重试');
        return null;
    }
    const token = loginWidget.getToken();
    if (!token) {
        if (typeof Toast !== 'undefined') {
            Toast.show(loginWidget.state() === 'failed'
                ? '人机验证加载失败，请点组件下方的「重新验证」'
                : '请先完成人机验证');
        }
        return null;
    }
    return token;
}

function bindLoginForm() {
    const formEl = document.getElementById('loginForm');
    if (!formEl || loginBound) return;
    loginBound = true;

    formEl.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (loginSubmitting) return;          // 见文件头 loginSubmitting 的说明

        const formData = new FormData(formEl);
        const username = (formData.get('username') || '').toString().trim();
        const password = (formData.get('password') || '').toString();
        // 按钮没有 id，用 form 内查找回退；拿不到就只挡重入（不抛错）
        const submitBtn = formEl.querySelector ? formEl.querySelector('button[type="submit"]') : null;
        const usernameInput = formEl.querySelector ? formEl.querySelector('[name="username"]') : null;
        const passwordInput = formEl.querySelector ? formEl.querySelector('[name="password"]') : null;
        const fb = typeof FieldFeedback !== 'undefined' ? FieldFeedback : null;
        if (fb) fb.clearForm(formEl);

        if (!username || !password) {
            /* ⭐ 2026-11-30：错误要钉在**出错的那个框**下面，而不是只有一句
               飘在右上角、3 秒就消失、还不说是哪个字段的话。Toast 保留（冗余 + 不动既有断言）。 */
            if (fb) {
                if (!username) fb.error(usernameInput, '请输入用户名');
                if (!password) fb.error(passwordInput, '请输入密码');
                fb.focusFirstInvalid(formEl);
            }
            if (typeof Toast !== 'undefined') Toast.show('请输入用户名和密码');
            return;
        }

        const cfToken = requireLoginToken();
        if (cfToken === null) return;

        loginSubmitting = true;
        if (fb) fb.setBusy(submitBtn, true, '登录中…');
        else if (submitBtn) submitBtn.disabled = true;

        const fail = (msg) => {
            if (fb && passwordInput) fb.error(passwordInput, msg);
            if (typeof Toast !== 'undefined') Toast.show(msg);
            // token 是一次性的：无论哪一步失败，下一次提交都必须换一张新的
            if (loginWidget) loginWidget.reset();
            loginSubmitting = false;
            if (fb) fb.setBusy(submitBtn, false, '登录');
            else if (submitBtn) submitBtn.disabled = false;
        };

        try {
            const response = await fetch(`${API_BASE_URL}/api/v0/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password, cf_turnstile_token: cfToken })
            });
            const data = await response.json();

            if (response.ok && data?.code === 200) {
                AuthGuard.setToken(data.data.access_token, data.data.expires_in);
                if (typeof Toast !== 'undefined') Toast.show('登录成功', 'success');
                // ⭐ P2：支持 ?redirect=（只接受站内相对路径，见 safeLoginRedirect）
                // 故意**不**解除忙碌态：跳转前的这 500ms 里按钮保持「登录中…」，不给重复提交留缝。
                setTimeout(() => { window.location.href = safeLoginRedirect(); }, 500);
                return;
            }
            // 失败原因以后端 msg 为准：site-back/utils/turnstile.py 会把
            // Turnstile 的 error-codes（timeout-or-duplicate 等）翻译成人话再返回
            fail(data?.msg || '登录失败');
        } catch {
            fail('网络错误，请检查网络后重试');
        }
    });
}
