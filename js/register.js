/**
 * register.js - 注册页交互逻辑
 *
 * ⚠️ 与 login.js 同样的核心修复：**表单/Tab 绑定与 Turnstile 是否可用解耦**。
 *    以前 initRegisterPage()（里面才绑定 Tab 与表单）只在 window.onTurnstileReady
 *    里被调用 —— SDK 一旦加载失败，三个注册表单全都没有 submit 监听，
 *    点「注册」只会触发浏览器原生提交，页面闪一下、没有任何提示。
 *
 * 另外两个只在注册页出现的问题：
 *   1. 以前 turnstileFailed 是一个全局布尔量，三个 Tab 共用：在「邮件注册」失败
 *      会把「手机号注册 / 临时访问」也一起判成失败，而且置位后再也不会复原。
 *      现在每个 Tab 有各自的 controller（见 js/turnstile-widget.js）。
 *   2. 以前在 SDK 加载完成**之前**切换 Tab，那次切换的 renderTurnstile 会因为
 *      window.turnstile 还不存在而直接 return；等 SDK 就绪后 onTurnstileReady 只
 *      渲染了 email，用户当前所在的 Tab 就永远没有组件，提交时被拦在
 *      「人机验证未加载」。现在 Tab 切到哪就挂哪个，且 SDK 就绪时会补挂当前 Tab。
 */

//: 站点密钥（与 site-back/.env 的 TURNSTILE_SITE_KEY、Cloudflare 后台的 widget 必须一致）
const REGISTER_SITEKEY = '0x4AAAAAAECyOCbL7qIJUOgg';

const TABS = ['email', 'phone', 'temp'];
let currentTab = 'email';
//: tabName → controller（js/turnstile-widget.js 的 mount 返回值）
const tabWidgets = {};
let registerInitialized = false;
/* ⭐ 2026-11-30：提交进行中的标志（与 js/login.js 的 loginSubmitting 同因）——
   旧实现提交期间按钮没有任何忙碌态，慢网里连点会并发多次注册请求。 */
let registerSubmitting = false;

function onRegisterDomReady(fn) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fn);
    } else {
        fn();
    }
}

onRegisterDomReady(initRegisterPage);

function initRegisterPage() {
    if (registerInitialized) return;
    registerInitialized = true;

    // 先绑交互，再管 Turnstile —— 顺序很重要：SDK 挂掉时这三个表单依然要能校验、能提示
    document.querySelectorAll('.register-tab').forEach(tab => {
        tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });
    bindForms();
    mountTabWidget(currentTab);
}

// ====== Turnstile（每个 Tab 一个，互不影响） ======
/**
 * 挂载指定 Tab 的人机验证组件。
 * - 容器不可见时不挂（Turnstile 在 display:none 的容器里无法完成挑战，会一直转圈）
 * - 已经挂过的不重复挂（重复 render 会把正在进行的挑战拆掉重建）
 */
function mountTabWidget(tabName) {
    const container = document.getElementById('turnstile-widget-' + tabName);
    if (!container) return null;
    if (typeof TurnstileWidget === 'undefined') {
        Toast.show('人机验证脚本未加载，请刷新页面重试');
        return null;
    }
    if (!tabWidgets[tabName]) {
        tabWidgets[tabName] = TurnstileWidget.mount(container, { sitekey: REGISTER_SITEKEY });
    }
    return tabWidgets[tabName];
}

function currentWidget() {
    return tabWidgets[currentTab] || null;
}

function resetCf() {
    const widget = currentWidget();
    if (widget) widget.reset();
}

// ====== 表单校验 ======
/* ⭐ 2026-11-30（UI / 交互一致性批次）：校验失败的统一出口 fieldFail()。
 *
 * 旧写法每条规则都是 Toast.show('…') + return false —— 只有右上角一句 3 秒就消失的话，
 * **不说是哪个字段**。注册页一个表单有邮箱/用户名/密码/确认密码/同意条款 5 个输入，
 * 「用户名长度3-20个字符」在说哪个框只能靠猜；Toast 还是覆盖层，手机上会压住上方字段。
 * 现在三件事一起做：
 *   ① Toast 保留（不动既有 200+ 处调用习惯，也不动 test-turnstile-auth 的断言）；
 *   ② 错误钉在对应输入框下方（FieldFeedback.error → .field-error + aria-invalid，样式在 css/components.css）；
 *   ③ 提交函数在校验结束后把焦点移到第一个出错字段。
 * 传不到 input（DOM 桩 / 结构变动）就自动退回只发 Toast，绝不抛错。
 */
function fieldFail(input, msg) {
    if (typeof Toast !== 'undefined') Toast.show(msg);
    if (typeof FieldFeedback !== 'undefined' && input) FieldFeedback.error(input, msg);
    return false;
}
function validUsername(v, input) {
    if (v.length < 3 || v.length > 20) return fieldFail(input, '用户名长度3-20个字符');
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(v)) return fieldFail(input, '用户名只能包含字母、数字、下划线和中文');
    return true;
}
function validPassword(p, cp, input, cpInput) {
    if (p !== cp) return fieldFail(cpInput || input, '两次输入的密码不一致');
    if (p.length < 6) return fieldFail(input, '密码长度不能少于6位');
    return true;
}
function validEmail(v, input) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return fieldFail(input, '请输入有效的邮箱地址');
    return true;
}
function validPhone(v, input) {
    if (!/^\+86[0-9]{11}$/.test(v)) return fieldFail(input, '请输入有效的手机号（+86开头）');
    return true;
}

/** 取表单里的控件；拿不到返回 null，由 fieldFail 自行降级。 */
function fieldOf(formEl, name) {
    return formEl && formEl.querySelector ? formEl.querySelector('[name="' + name + '"]') : null;
}

// ====== Tab 切换 ======
function switchTab(tab) {
    if (!TABS.includes(tab) || tab === currentTab) return;
    currentTab = tab;
    document.querySelectorAll('.register-tab').forEach(t =>
        t.classList.toggle('register-tab--active', t.dataset.tab === tab));
    document.querySelectorAll('.register-form').forEach(f =>
        f.classList.toggle('register-form--active', f.id === tab + 'Form'));

    // 该 Tab 之前已经挂过、但还没有 token —— 说明它是在挑战中途被切走
    // （容器 display:none 期间挑战可能停滞），现在可见了让它重新发起一次。
    // 本次刚挂上的新组件不需要这个动作：它本来就刚开始挑战。
    const existed = !!tabWidgets[tab];
    const widget = mountTabWidget(tab);
    if (existed && widget && !widget.getToken()) widget.reset();
}

// ====== 提交 ======
/**
 * ⭐ 2026-11-30：提交期间给按钮置忙（.is-busy + aria-busy + disabled）并用
 * registerSubmitting 挡住重入；formEl 由三个 handle* 传进来（就是 e.target）。
 */
async function submitRegister(path, payload, successMsg, redirectUrl, formEl) {
    if (registerSubmitting) return;
    registerSubmitting = true;
    const btn = formEl && formEl.querySelector ? formEl.querySelector('button[type="submit"]') : null;
    const fb = typeof FieldFeedback !== 'undefined' ? FieldFeedback : null;
    if (fb) fb.setBusy(btn, true, '提交中…');
    try {
        const resp = await fetch(`${API_BASE_URL}/api/v0/auth/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (resp.ok && data?.code === 200) {
            if (typeof Toast !== 'undefined') Toast.show(successMsg, 'success');
            setTimeout(() => window.location.href = redirectUrl, 1200);
        } else {
            if (typeof Toast !== 'undefined') Toast.show(data?.msg || '请求失败');
            // token 是一次性的：失败后必须换一张新的再提交
            resetCf();
        }
    } catch {
        if (typeof Toast !== 'undefined') Toast.show('网络错误');
        resetCf();
    } finally {
        // 成功分支会在 1200ms 后整页跳走，这里复位只是防止跳转失败把按钮焊死
        registerSubmitting = false;
        if (fb) fb.setBusy(btn, false, '注册');
    }
}

// ====== 表单绑定（无条件执行，与 SDK 无关） ======
function bindForms() {
    const forms = [
        ['emailForm', handleEmail],
        ['phoneForm', handlePhone],
        ['tempForm', handleTemp]
    ];
    for (const [id, fn] of forms) {
        const el = document.getElementById(id);
        if (el && el.dataset.bound !== 'true') {
            el.dataset.bound = 'true';
            el.addEventListener('submit', fn);
        }
    }
}

/**
 * 前置检查：返回可提交的 cf token，或 null（并已经给出提示）。
 * 区分「组件没挂上 / 加载失败」「用户还没完成验证」，不再一律说「请完成人机验证」。
 */
function checkCfOrReturn() {
    const widget = currentWidget();
    if (!widget) {
        Toast.show('人机验证未初始化，请刷新页面重试');
        return null;
    }
    const cfToken = widget.getToken();
    if (!cfToken) {
        Toast.show(widget.state() === 'failed'
            ? '人机验证加载失败，请点组件下方的「重新验证」'
            : '请先完成人机验证');
        return null;
    }
    return cfToken;
}

/* ⭐ 2026-11-30：校验前清旧错、校验失败后把焦点移到第一个错处。
   （FieldFeedback 在 js/toast.js 里；本页加载了它，但没有 js/utils.js。） */
function resetFormErrors(form) {
    if (typeof FieldFeedback !== 'undefined') FieldFeedback.clearForm(form);
}
function focusFirstError(form) {
    if (typeof FieldFeedback !== 'undefined') FieldFeedback.focusFirstInvalid(form);
}

async function handleEmail(e) {    e.preventDefault();
    const form = e.target;
    resetFormErrors(form);
    const fd = new FormData(form);
    const email = (fd.get('email') || '').toString().trim();
    const username = (fd.get('username') || '').toString().trim();
    const password = (fd.get('password') || '').toString();
    const cp = (fd.get('confirm_password') || '').toString();
    if (!validEmail(email, fieldOf(form, 'email'))) { focusFirstError(form); return; }
    if (!validUsername(username, fieldOf(form, 'username'))) { focusFirstError(form); return; }
    if (!validPassword(password, cp, fieldOf(form, 'password'), fieldOf(form, 'confirm_password'))) { focusFirstError(form); return; }
    // 同意条款此前也是一句飘在右上角的话 —— 现在钉在勾选框旁边
    if (!fd.get('agree')) { fieldFail(fieldOf(form, 'agree'), '请同意服务条款'); focusFirstError(form); return; }
    const cf = checkCfOrReturn();
    if (cf === null) return;
    await submitRegister('register/email',
        { email, username, password, cf_turnstile_token: cf },
        '注册成功，请登录', './login.html', form);
}

async function handlePhone(e) {
    e.preventDefault();
    const form = e.target;
    resetFormErrors(form);
    const fd = new FormData(form);
    const phone = (fd.get('phone') || '').toString().trim();
    const username = (fd.get('username') || '').toString().trim();
    const password = (fd.get('password') || '').toString();
    const cp = (fd.get('confirm_password') || '').toString();
    if (!validPhone(phone, fieldOf(form, 'phone'))) { focusFirstError(form); return; }
    if (!validUsername(username, fieldOf(form, 'username'))) { focusFirstError(form); return; }
    if (!validPassword(password, cp, fieldOf(form, 'password'), fieldOf(form, 'confirm_password'))) { focusFirstError(form); return; }
    if (!fd.get('agree')) { fieldFail(fieldOf(form, 'agree'), '请同意服务条款'); focusFirstError(form); return; }
    const cf = checkCfOrReturn();
    if (cf === null) return;
    await submitRegister('register/phone',
        { phone, username, password, cf_turnstile_token: cf },
        '注册成功，请登录', './login.html', form);
}

async function handleTemp(e) {
    e.preventDefault();
    if (registerSubmitting) return;
    const form = e.target;
    resetFormErrors(form);
    const fd = new FormData(form);
    const username = (fd.get('username') || '').toString().trim();
    const inviteCode = (fd.get('invite_code') || '').toString().trim();
    if (!validUsername(username, fieldOf(form, 'username'))) { focusFirstError(form); return; }
    if (!inviteCode) { fieldFail(fieldOf(form, 'invite_code'), '请输入邀请码'); focusFirstError(form); return; }
    const cf = checkCfOrReturn();
    if (cf === null) return;
    registerSubmitting = true;
    const btn = form.querySelector ? form.querySelector('button[type="submit"]') : null;
    const fb = typeof FieldFeedback !== 'undefined' ? FieldFeedback : null;
    if (fb) fb.setBusy(btn, true, '提交中…');
    try {
        const resp = await fetch(`${API_BASE_URL}/api/v0/auth/temp-access`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, invite_code: inviteCode, cf_turnstile_token: cf })
        });
        const data = await resp.json();
        if (resp.ok && data?.code === 200) {
            AuthGuard.setToken(data.data.access_token, data.data.expires_in);
            if (typeof Toast !== 'undefined') Toast.show('登录成功', 'success');
            setTimeout(() => window.location.href = './user/dashboard.html', 500);
        } else {
            const msg = data?.msg || '临时访问失败';
            if (fb) fb.error(fieldOf(form, 'invite_code'), msg);
            if (typeof Toast !== 'undefined') Toast.show(msg);
            resetCf();
        }
    } catch {
        if (fb) fb.error(fieldOf(form, 'invite_code'), '网络错误，请检查网络后重试');
        if (typeof Toast !== 'undefined') Toast.show('网络错误');
        resetCf();
    } finally {
        registerSubmitting = false;
        if (fb) fb.setBusy(btn, false, '进入');
    }
}
