/**
 * js/login-gate.js —— Lv0（未登录）视角的「需登录区域」虚化门（2026-11-25）
 *
 * 规则（技能 / Lv0 页面的统一口径）：
 *   页面里**需要登录、但不影响其余功能**的那一块，对未登录用户**不要整页跳登录**，
 *   而是就地虚化（模糊 + 半透明遮罩）并在遮罩里放一个「登录」按钮；
 *   其余功能照常可用，跳转只在用户**主动**点了按钮之后发生。
 *   例：背单词（Lv0 技能）对匿名访客虚化「我的文档 / 组文档」那一块，服务器词库照用。
 *
 * 两种用法（任选，可混用）：
 *   1. 声明式：在 HTML 上标 `data-lv-login`，宿主注入内容后调 `LoginGate.apply(scope)`。
 *      可选属性：
 *        `data-lv-login-title`  遮罩标题（默认「登录后可用」）
 *        `data-lv-login-text`   一句说明（默认空）
 *        `data-lv-login-label`  主按钮文字（默认「登录后继续」）
 *        `data-lv-login-register="0"`  不显示「注册」次按钮
 *   2. 命令式：`LoginGate.gate(el, { title, text, label, register })` / `LoginGate.ungate(el)`。
 *
 * 依赖与降级：
 *   * 登录态只认 `window.AuthGuard.getToken()`（共享层，见 js/config.js）；
 *     **没有 AuthGuard 时一律按「已登录」处理**（宁可少挡，绝不错挡正常用户）。
 *   * 登录地址用 `AuthGuard.loginUrlWithRedirect()`（带 ?redirect= 回原地）；缺它退回 BASE_PATH。
 *   * 本文件自带样式（注入 `<style id="lvGateStyle">`），宿主不必为它准备 CSS。
 *   * 不写内联事件、不 eval：按钮用 addEventListener（与全站 CSP 一致）。
 *
 * 全局挂载：`window.LoginGate = { isAnonymous, apply, release, gate, ungate, count }`
 */
(function () {
    'use strict';

    if (window.LoginGate) return;

    var STYLE_ID = 'lvGateStyle';
    var MARK_ATTR = 'data-lv-login';      //: 页面作者标的「这块要登录」
    var GATE_ATTR = 'data-lv-gated';      //: 本组件写的「已虚化」状态
    var HIDE_ATTR = 'data-lv-hidden';     //: 被遮罩挡住的原有子节点（aria-hidden 记账）
    var POS_ATTR = 'data-lv-pos';         //: 原本 position:static，是组件改成 relative 的
    var VEIL_CLASS = 'lv-gate__veil';
    //: 选择器形态。**必须带点**：拼成 `:not(lv-gate__veil)` 会被当成一个同名标签，
    //: 于是「被挡内容不接收指针事件」这条规则静默失效（遮罩变成纯装饰，
    //: 用户仍能点到虚化区域里的输入框）。回归锁见 tools/test-login-gate.mjs。
    var VEIL_SEL = '.' + VEIL_CLASS;

    var CSS = [
        /* 被挡的内容：鼠标 / 触摸一律落在遮罩上 */
        '[data-lv-gated] { position: relative; }',
        '[data-lv-gated] > :not(' + VEIL_SEL + ') { pointer-events: none; -webkit-user-select: none; user-select: none; }',
        '.' + VEIL_CLASS + ' {',
        '    position: absolute; inset: 0; z-index: 3;',
        '    display: flex; align-items: center; justify-content: center;',
        '    padding: 10px; border-radius: inherit; overflow: hidden;',
        '    background: rgba(127, 127, 127, .16);',
        '    -webkit-backdrop-filter: blur(4px) saturate(.85);',
        '    backdrop-filter: blur(4px) saturate(.85);',
        '    animation: lv-gate-in .18s ease-out;',
        '}',
        '.lv-gate__card {',
        '    display: flex; flex-direction: column; align-items: center; gap: 5px;',
        '    max-width: 320px; padding: 12px 14px; text-align: center;',
        '    border: 1px solid var(--color-border, #d1d5db); border-radius: 12px;',
        '    background: var(--color-bg-white, #fff); color: var(--color-text, #111827);',
        '    box-shadow: var(--shadow-md, 0 4px 6px -1px rgba(0, 0, 0, .08));',
        '}',
        '.lv-gate__lock { font-size: 18px; line-height: 1; }',
        '.lv-gate__title { font-size: 13px; font-weight: 600; }',
        '.lv-gate__desc { font-size: 12px; line-height: 1.6; color: var(--color-text-secondary, #6b7280); }',
        '.lv-gate__btns { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 3px; }',
        '.lv-gate__btn, .lv-gate__link {',
        '    font: inherit; font-size: 12.5px; padding: 6px 12px; border-radius: 8px; cursor: pointer;',
        '    text-decoration: none; display: inline-flex; align-items: center; gap: 4px;',
        '}',
        '.lv-gate__btn {',
        '    border: 1px solid var(--color-primary, #10b981);',
        '    background: var(--color-primary, #10b981);',
        '    color: var(--color-on-primary, #fff);',
        '}',
        '.lv-gate__btn:hover { filter: brightness(1.05); }',
        '.lv-gate__link { border: 1px solid var(--color-border, #d1d5db); background: transparent; color: inherit; }',
        '@keyframes lv-gate-in { from { opacity: 0; } to { opacity: 1; } }',
        /* 没有 backdrop-filter 的浏览器：直接虚化内容 + 更实的遮罩底 */
        '@supports not ((backdrop-filter: blur(2px)) or (-webkit-backdrop-filter: blur(2px))) {',
        '    [data-lv-gated] > :not(' + VEIL_SEL + ') { filter: blur(3px); opacity: .7; }',
        '    .' + VEIL_CLASS + ' { background: rgba(127, 127, 127, .3); }',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        '    .' + VEIL_CLASS + ' { animation: none; }',
        '}'
    ].join('\n');

    // ============================================================
    // 登录态
    // ============================================================

    function hasGuard() {
        return !!(window.AuthGuard && typeof window.AuthGuard.getToken === 'function');
    }

    /** 未登录（lv0 视角）。缺 AuthGuard 时按「已登录」处理，见文件头降级说明。 */
    function isAnonymous() {
        if (!hasGuard()) return false;
        try { return !window.AuthGuard.getToken(); } catch (e) { return false; }
    }

    function loginHref() {
        if (hasGuard() && typeof window.AuthGuard.loginUrlWithRedirect === 'function') {
            try { return window.AuthGuard.loginUrlWithRedirect(); } catch (e) { /* 退回下面 */ }
        }
        return (window.BASE_PATH || '') + '/login.html';
    }

    /** 注册页：沿用 loginUrlWithRedirect 的 ?redirect= 口径，只把文件名换掉。 */
    function registerHref() {
        var url = loginHref();
        if (/\/login\.html(?=[?#]|$)/.test(url)) return url.replace(/\/login\.html(?=[?#]|$)/, '/register.html');
        return (window.BASE_PATH || '') + '/register.html';
    }

    function ensureStyle() {
        if (document.getElementById(STYLE_ID)) return;
        var host = document.head || document.documentElement;
        if (!host) return;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        host.appendChild(style);
    }

    // ============================================================
    // 单个元素：挡 / 解
    // ============================================================

    function opt(el, name, fallback) {
        var v = el.getAttribute('data-lv-login-' + name);
        if (v === null || v === undefined) return fallback;   // undefined 只在 DOM 桩上出现
        v = String(v).trim();
        return v || fallback;
    }

    function findVeil(el) {
        var kids = el.children || [];
        for (var i = 0; i < kids.length; i++) {
            if (kids[i].classList && kids[i].classList.contains(VEIL_CLASS)) return kids[i];
        }
        return null;
    }

    function makeVeil(el) {
        var showRegister = el.getAttribute('data-lv-login-register') !== '0';
        var veil = document.createElement('div');
        veil.className = VEIL_CLASS;
        veil.setAttribute('role', 'group');
        veil.setAttribute('aria-label', '需要登录');

        var card = document.createElement('div');
        card.className = 'lv-gate__card';

        var lock = document.createElement('div');
        lock.className = 'lv-gate__lock';
        lock.setAttribute('aria-hidden', 'true');
        lock.textContent = '\uD83D\uDD12';

        var title = document.createElement('div');
        title.className = 'lv-gate__title';
        title.textContent = opt(el, 'title', '登录后可用');

        card.appendChild(lock);
        card.appendChild(title);

        var text = opt(el, 'text', '');
        if (text) {
            var desc = document.createElement('div');
            desc.className = 'lv-gate__desc';
            desc.textContent = text;              // 只用 textContent，不当 HTML 注入
            card.appendChild(desc);
        }

        var btns = document.createElement('div');
        btns.className = 'lv-gate__btns';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'lv-gate__btn';
        btn.textContent = opt(el, 'label', '登录后继续');
        btn.addEventListener('click', function () { window.location.href = loginHref(); });
        btns.appendChild(btn);
        if (showRegister) {
            var link = document.createElement('a');
            link.className = 'lv-gate__link';
            link.href = registerHref();
            link.textContent = '注册';
            btns.appendChild(link);
        }
        card.appendChild(btns);
        veil.appendChild(card);
        return veil;
    }

    /** 挡上一个元素。已挡过 / 当前不需要挡 → false（调用方据此判断有没有改动 DOM）。 */
    function gateOne(el) {
        if (!el || !el.setAttribute) return false;
        if (!el.hasAttribute(MARK_ATTR) || el.hasAttribute(GATE_ATTR)) return false;
        ensureStyle();

        var veil = makeVeil(el);
        // 原本 position:static 的元素需要有个定位上下文，遮罩才贴得住
        var pos = '';
        try { pos = window.getComputedStyle ? window.getComputedStyle(el).position : ''; } catch (e) { /* 忽略 */ }
        if (pos === 'static' || !pos) {
            el.style.position = 'relative';
            el.setAttribute(POS_ATTR, '1');
        }
        el.setAttribute(GATE_ATTR, '1');
        el.appendChild(veil);

        // 内容对读屏也藏起来（读屏只念遮罩里的说明），遮罩自身保持可达
        var kids = el.children || [];
        for (var i = 0; i < kids.length; i++) {
            var node = kids[i];
            if (node === veil || !node.setAttribute) continue;
            if (node.hasAttribute && node.hasAttribute('aria-hidden')) continue;   // 作者自己标过的不动
            node.setAttribute('aria-hidden', 'true');
            node.setAttribute(HIDE_ATTR, '1');
        }

        // 键盘兜底：焦点想钻进被挡内容时拉回「登录」按钮（等价于一个迷你焦点陷阱）
        var btn = veil.querySelector ? veil.querySelector('.lv-gate__btn') : null;
        if (btn) {
            el.__lvGateTrap = function (ev) {
                if (veil.contains(ev.target)) return;
                ev.stopPropagation();
                try { btn.focus(); } catch (e) { /* 忽略 */ }
            };
            el.addEventListener('focusin', el.__lvGateTrap, true);
        }
        return true;
    }

    function ungateOne(el) {
        if (!el || !el.getAttribute || el.getAttribute(GATE_ATTR) !== '1') return false;
        if (el.__lvGateTrap) {
            el.removeEventListener('focusin', el.__lvGateTrap, true);
            try { delete el.__lvGateTrap; } catch (e) { el.__lvGateTrap = null; }
        }
        var veil = findVeil(el);
        if (veil && veil.parentNode === el) el.removeChild(veil);
        var kids = el.children || [];
        for (var i = 0; i < kids.length; i++) {
            var node = kids[i];
            if (node.getAttribute && node.getAttribute(HIDE_ATTR) === '1') {
                node.removeAttribute('aria-hidden');
                node.removeAttribute(HIDE_ATTR);
            }
        }
        if (el.getAttribute(POS_ATTR) === '1') {
            el.style.position = '';
            el.removeAttribute(POS_ATTR);
        }
        el.removeAttribute(GATE_ATTR);
        return true;
    }

    // ============================================================
    // 批量：按登录态对齐
    // ============================================================

    /**
     * scope 内需要记账的元素：**带标记的** + **已经被挡住的**（可传元素或 document）。
     * 带上已挡的那些，作者动态撤掉 `data-lv-login` 时（例如技能把「公共文档」
     * 这种匿名可读的来源选上了）下一次 apply 才会把它复原，而不是永久挡着。
     */
    function marks(scope) {
        var root = scope || document;
        var out = [];
        if (root.hasAttribute && (root.hasAttribute(MARK_ATTR) || root.hasAttribute(GATE_ATTR))) out.push(root);
        if (root.querySelectorAll) {
            var nl = root.querySelectorAll('[' + MARK_ATTR + '],[' + GATE_ATTR + ']');
            for (var i = 0; i < nl.length; i++) out.push(nl[i]);
        }
        return out;
    }

    /**
     * 让 scope 内的虚化状态与「登录态 + 当前标记」一致（幂等，随便调）：
     *   未登录且仍标着 data-lv-login → 挡上；其余（已登录 / 标记被撤）→ 解开。
     */
    function apply(scope) {
        var list = marks(scope);
        var anon = isAnonymous();
        var changed = 0;
        for (var i = 0; i < list.length; i++) {
            var el = list[i];
            if (anon && el.hasAttribute(MARK_ATTR)) { if (gateOne(el)) changed++; }
            else if (ungateOne(el)) changed++;
        }
        return changed;
    }

    /** 强行解开（宿主收起面板 / 卸载内容时用；也用于「登录后立刻复原」）。 */
    function release(scope) {
        var list = marks(scope);
        var changed = 0;
        for (var i = 0; i < list.length; i++) {
            if (ungateOne(list[i])) changed++;
        }
        return changed;
    }

    function count(scope) {
        var root = scope || document;
        if (root.hasAttribute && root.hasAttribute(GATE_ATTR)) return 1;
        if (!root.querySelectorAll) return 0;
        return root.querySelectorAll('[' + GATE_ATTR + ']').length;
    }

    // ============================================================
    // 自动挂载
    // ============================================================

    function boot() {
        // 静态标记（宿主自己的 HTML）先扫一遍
        apply(document);
        // 同浏览器其它标签页登录 / 退出 → 不刷新页面也能复原（AuthGuard 写的是 localStorage）
        window.addEventListener('storage', function (ev) {
            if (ev && ev.key && window.TOKEN_KEY && ev.key !== window.TOKEN_KEY) return;
            apply(document);
        });
    }

    window.LoginGate = {
        isAnonymous: isAnonymous,
        apply: apply,
        release: release,
        gate: function (el, opts) {
            if (!el || !el.setAttribute) return false;
            if (opts && typeof opts === 'object') {
                if (opts.title != null) el.setAttribute('data-lv-login-title', String(opts.title));
                if (opts.text != null) el.setAttribute('data-lv-login-text', String(opts.text));
                if (opts.label != null) el.setAttribute('data-lv-login-label', String(opts.label));
                if (opts.register === false) el.setAttribute('data-lv-login-register', '0');
            }
            if (!el.hasAttribute(MARK_ATTR)) el.setAttribute(MARK_ATTR, '');
            return gateOne(el);
        },
        ungate: function (el) { return ungateOne(el); },
        count: count
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
