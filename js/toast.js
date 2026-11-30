/**
 * toast.js
 * 轻量级通知组件 + 字段级内联校验（FieldFeedback）
 * 共享模块：所有页面以普通 <script> 加载
 *
 * ⭐ 2026-11-30（UI / 交互一致性批次）两处行为改动：
 *   1. **错误提示不再和成功提示一样 3 秒消失，且鼠标停上去就不消失。**
 *      旧实现只有一个 setTimeout(3000)：一条「用户名长度3-20个字符」或
 *      「人机验证加载失败」的话 3 秒后自己没了，用户既来不及读完也没法复制，
 *      慢网下后端那句长 msg 基本等于没说。现在 error=6s / info=4s / success=3s，
 *      并在 hover / 键盘聚焦时暂停计时。
 *   2. **同一条提示重复触发时不再叠三层一样的话**（旧实现只有 maxToasts=3 的硬淘汰）：
 *      相同 message + type 会复用同一个 toast 并把计时器重置。
 *
 * 对外契约不变：Toast.show(message, type)，type ∈ 'error' | 'success' | 'info'（默认 error）。
 * 之所以不加 Toast.error/success 之类的别名：全站 200+ 处调用点写的是 Toast.show
 * 与 window.showToast，改签名会让每一处都要跟着动。
 */

var Toast = {
    container: null,
    maxToasts: 3,

    /* ⭐ 按类型给停留时长：读错误需要时间，确认成功不需要。 */
    durations: { error: 6000, info: 4000, success: 3000 },

    init: function() {
        if (!this.container) {
            this.container = document.createElement('div');
            this.container.className = 'toast-container';
            // ⭐ P2 可访问性（2026-10-15 审查）：屏幕阅读器此前完全读不到轻提示。
            //    role=status + aria-live=polite：内容变化会被朗读，但不打断当前朗读。
            //    容器保持 polite 是为了不让「成功」提示也打断用户正在听的内容；
            //    错误型 toast 在 show() 里单独升级成 assertive / role=alert。
            this.container.setAttribute('role', 'status');
            this.container.setAttribute('aria-live', 'polite');
            this.container.setAttribute('aria-atomic', 'false');
            document.body.appendChild(this.container);
        }
    },

    /** 同 message + type 已经在上屏 → 复用那一条。 */
    findDuplicate: function(message, type) {
        if (!this.container || !this.container.querySelectorAll) return null;
        var toasts = this.container.querySelectorAll('.toast');
        for (var i = 0; i < toasts.length; i++) {
            var el = toasts[i];
            if (el.getAttribute('data-type') !== type) continue;
            // 读 .toast-message 而不是整条的 textContent：整条还含关闭钮的 ×，
            // 且 DOM 桩里父节点的 textContent 未必聚合子节点（读子节点两边都对）。
            const span = el.querySelector ? el.querySelector('.toast-message') : null;
            const text = span ? span.textContent : el.textContent;
            if ((text || '').indexOf(message) >= 0) return el;
        }
        return null;
    },

    /** 起（或重起）这一条的消失计时。 */
    arm: function(toast) {
        var self = this;
        if (toast._timer) { clearTimeout(toast._timer); toast._timer = null; }
        var wait = toast._remaining || toast._duration || 3000;
        toast._remaining = wait;
        toast._startedAt = Date.now();
        toast._timer = setTimeout(function() { self.remove(toast); }, wait);
    },

    pause: function(toast) {
        if (!toast || toast._paused === true) return;
        toast._paused = true;
        if (toast._timer) {
            var elapsed = Date.now() - (toast._startedAt || Date.now());
            toast._remaining = Math.max(1200, (toast._remaining || 0) - elapsed);
            clearTimeout(toast._timer);
            toast._timer = null;
        }
    },

    resume: function(toast) {
        if (!toast || toast._paused !== true) return;
        toast._paused = false;
        this.arm(toast);
    },

    show: function(message, type) {
        type = type || 'error';
        this.init();

        var self = this;
        var existing = this.findDuplicate(message, type);
        if (existing) {
            // 重置计时 + 轻闪一下，表示「你又点了一次」，而不是新增一条
            existing._duration = this.durations[type] || this.durations.error;
            existing._remaining = existing._duration;
            existing._paused = false;
            this.arm(existing);
            if (existing.classList) {
                existing.classList.remove('toast-again');
                void existing.offsetWidth;          // 重启动画
                existing.classList.add('toast-again');
            }
            return existing;
        }

        var toasts = this.container.querySelectorAll('.toast');
        if (toasts.length >= this.maxToasts) {
            this.container.removeChild(toasts[0]);
        }

        var toast = document.createElement('div');
        toast.className = 'toast toast-' + type;
        toast.setAttribute('data-type', type);
        if (type === 'error') {
            toast.setAttribute('role', 'alert');
            toast.setAttribute('aria-live', 'assertive');
        }

        var messageSpan = document.createElement('span');
        messageSpan.className = 'toast-message';
        messageSpan.textContent = message;
        toast.appendChild(messageSpan);

        var closeBtn = document.createElement('button');
        closeBtn.className = 'toast-close no-spinner';
        closeBtn.setAttribute('aria-label', '关闭');
        closeBtn.innerHTML = '&times;';
        toast.appendChild(closeBtn);

        closeBtn.onclick = function() { self.remove(toast); };

        /* ⭐ 鼠标停在上面 / 键盘焦点落在关闭钮时不要消失
           （WCAG 2.2.1：非前台自动刷新的内容必须能暂停或关闭）。 */
        toast.addEventListener('mouseenter', function() { self.pause(toast); });
        toast.addEventListener('mouseleave', function() { self.resume(toast); });
        toast.addEventListener('focusin', function() { self.pause(toast); });
        toast.addEventListener('focusout', function() { self.resume(toast); });

        this.container.appendChild(toast);

        requestAnimationFrame(function() {
            toast.classList.add('toast-show');
        });

        toast._duration = this.durations[type] || this.durations.error;
        toast._remaining = toast._duration;
        this.arm(toast);
        return toast;
    },

    remove: function(toast) {
        var self = this;
        if (toast._timer) { clearTimeout(toast._timer); toast._timer = null; }
        toast.classList.remove('toast-show');
        toast.addEventListener('transitionend', function() {
            if (toast.parentNode === self.container) {
                self.container.removeChild(toast);
            }
        }, { once: true });
        setTimeout(function() {
            if (toast.parentNode === self.container) {
                self.container.removeChild(toast);
            }
        }, 500);
    }
};

/**
 * ⭐ 2026-11-30 新增：字段级内联校验（window.FieldFeedback）。
 *
 * 为什么放在 toast.js 而不是 utils.js：
 *   login / register / forgot / reset 四个表单页**都不加载 js/utils.js**
 *   （只加载 config → theme → toast → avatar-menu → index → turnstile-widget → 本页脚本），
 *   放 utils.js 里这四处一个都用不上；而 toast.js 是这些页面唯一的「反馈类」共享脚本。
 *
 * 为什么需要它：
 *   此前全站 aria-invalid / aria-describedby / aria-required 加起来只有 2 处，
 *   校验失败一律走 Toast（右上角、3 秒消失、不指向任何字段）。注册页 3 个 Tab ×
 *   多个字段时，「用户名只能包含字母、数字、下划线和中文」这句话用户完全不知道
 *   是在说哪个框。现在：错误钉在该字段下方 + 描边变红 + 焦点移到第一个错处。
 *   **Toast 保留**：既是冗余提示，也避免动到既有 200+ 调用点与回归断言。
 *
 * 文案一律 textContent，绝不进 innerHTML（全站转义铁律）。
 */
var FieldFeedback = {
    /** 找到（或建出）挂在该字段旁边的错误容器。 */
    holder: function(input) {
        if (!input) return null;
        var group = null;
        if (typeof input.closest === 'function') {
            group = input.closest('.form-group') || input.closest('.register-field') || input.parentElement;
        } else {
            group = input.parentElement;      // 降级：老浏览器 / DOM 桩没有 closest
        }
        if (!group || !group.appendChild) return null;
        var box = group.querySelector ? group.querySelector('.field-error') : null;
        if (!box) {
            box = document.createElement('p');
            box.className = 'field-error';
            box.setAttribute('aria-live', 'polite');
            var fid = input.id ? input.id : (input.name ? input.name : '');
            if (fid) box.id = fid + '-error';
            group.appendChild(box);
        }
        return box;
    },

    /** 报一个字段级错误。恒返回 false，方便写 `return FieldFeedback.error(el, '…')`。 */
    error: function(input, message) {
        if (!input) return false;
        var box = this.holder(input);
        if (box) box.textContent = message || '';
        if (typeof input.setAttribute === 'function') {
            input.setAttribute('aria-invalid', 'true');
            if (box && box.id) input.setAttribute('aria-describedby', box.id);
        }
        // 用户一开始改这个字段就撤掉错误，不留「红框 + 已经改对了」的矛盾态
        if (!input._fieldAutoClear && typeof input.addEventListener === 'function') {
            input._fieldAutoClear = true;
            var self = this;
            input.addEventListener('input', function() { self.clear(input); });
        }
        return false;
    },

    clear: function(input) {
        if (!input) return;
        var box = this.holder(input);
        if (box) box.textContent = '';
        if (typeof input.removeAttribute === 'function') {
            input.removeAttribute('aria-invalid');
            input.removeAttribute('aria-describedby');
        }
    },

    /** 清掉整个容器里的字段错误（切 Tab / 重新提交前用）。 */
    clearForm: function(root) {
        if (!root || !root.querySelectorAll) return;
        var inputs = root.querySelectorAll('[aria-invalid]');
        for (var i = 0; i < inputs.length; i++) this.clear(inputs[i]);
        var boxes = root.querySelectorAll('.field-error');
        for (var j = 0; j < boxes.length; j++) boxes[j].textContent = '';
    },

    /**
     * 按钮忙碌态（登录 / 注册 / 找回密码 / 重置 这四页都不加载 js/utils.js，
     * 拿不到 setBtnState，所以共享实现挂在这里）。契约与 utils.js::setBtnState 逐字一致：
     * `.is-busy`（spinner，样式在 css/components.css）+ `aria-busy` + disabled。
     * 找不到按钮时静默什么都不做（DOM 桩 / 页面改版都不至于抛错）。
     */
    setBusy: function(btn, busy, label) {
        if (!btn) return;
        if (busy) {
            if (typeof btn.textContent === 'string' && btn._idleText === undefined) {
                btn._idleText = btn.textContent;
            }
            if (label) btn.textContent = label;
            btn.disabled = true;
            if (btn.setAttribute) btn.setAttribute('aria-busy', 'true');
            if (btn.classList) btn.classList.add('is-busy');
        } else {
            btn.disabled = false;
            const idle = label || btn._idleText;
            if (idle && btn.textContent !== undefined) btn.textContent = idle;
            if (btn.removeAttribute) btn.removeAttribute('aria-busy');
            if (btn.classList) btn.classList.remove('is-busy');
        }
    },

    /** 焦点移到第一个出错的字段（键盘 / 读屏用户不会停在原地听不到解释）。 */
    focusFirstInvalid: function(root) {
        if (!root || !root.querySelector) return false;
        var bad = root.querySelector('[aria-invalid="true"]');
        if (bad && typeof bad.focus === 'function') { bad.focus(); return true; }
        return false;
    }
};

// ===== 全局挂载 =====
window.Toast = Toast;
window.FieldFeedback = FieldFeedback;
