/**
 * utils.js
 * 通用工具函数：DOM 操作、Toast 封装、HTML 转义等
 * 共享模块：所有页面以普通 <script> 加载
 */

function $(id) {
    return document.getElementById(id);
}

function $$(selector, container) {
    return (container || document).querySelectorAll(selector);
}

function on(el, event, handler, opts) {
    if (el) el.addEventListener(event, handler, opts);
}

function createEl(tag, props) {
    props = props || {};
    const el = document.createElement(tag);
    for (const key in props) {
        if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
        const val = props[key];
        if (key === 'class') el.className = val;
        else if (key === 'html') el.innerHTML = val;
        else if (key === 'text') el.textContent = val;
        else if (key.startsWith('on') && typeof val === 'function') {
            el.addEventListener(key.slice(2).toLowerCase(), val);
        } else if (val !== undefined && val !== null) {
            el.setAttribute(key, val);
        }
    }
    return el;
}

/**
 * ⭐ 2026-11-30 修复 + 增强（UI / 交互一致性批次）。
 *
 * 修掉一个真实的状态 bug：旧实现的 else 分支**只解 disabled、不还原文案**，
 * 于是 `setBtnState(btn, false, '验证')` 那句第三个参数被直接忽略 ——
 * 邮箱验证 / 重发验证码 / 注销确认 / 文档保存的按钮在第一次点击之后
 * **永远显示「验证中…」「发送中…」**，而它其实已经能再点了
 * （见 user/dashboard.auth.js:503 与 :526；dashboard.deletion.js:144 是自己手动改文案绕过去的）。
 *
 * 同时补上「正在忙」的可视证据：旧代码只有 disabled + 换文案，
 * 慢网下 1~3 秒里按钮看起来和普通禁用态没区别，用户以为没点上就重复提交。
 * 现在加 .is-busy（spinner，样式在 css/components.css）与 aria-busy（读屏/自动化可感知）。
 *
 * 兼容性：签名与语义完全不变（loading=true 传忙碌文案、false 传恢复文案），
 * 调用点一处都不用改；不传第三个参数时回到进忙碌前的原文案。
 */
function setBtnState(btn, loading, label) {
    if (!btn) return;
    if (loading) {
        if (typeof btn.textContent === 'string' && btn._idleText === undefined) {
            btn._idleText = btn.textContent;
        }
        if (label) btn.textContent = label;
        btn.disabled = true;
        if (btn.setAttribute) btn.setAttribute('aria-busy', 'true');
        if (btn.classList) btn.classList.add('is-busy');
    } else {
        btn.disabled = false;
        // 没给恢复文案就回落到进忙碌前的原文案（旧代码这里什么都不做 → 文案卡在忙碌态）
        const idle = label || btn._idleText;
        if (idle && btn.textContent !== undefined) btn.textContent = idle;
        if (btn.removeAttribute) btn.removeAttribute('aria-busy');
        if (btn.classList) btn.classList.remove('is-busy');
    }
}

function showToast(msg, type) {
    if (typeof Toast !== 'undefined' && Toast.show) {
        Toast.show(msg, type || 'info');
    }
}

function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, function(c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

function fallbackCopy(text) {
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok;
    } catch (e) {
        return false;
    }
}

// ===== 全局挂载 =====
window.$ = $;
window.$$ = $$;
window.on = on;
window.createEl = createEl;
window.setBtnState = setBtnState;
window.showToast = showToast;
window.escapeHtml = escapeHtml;
window.fallbackCopy = fallbackCopy;
