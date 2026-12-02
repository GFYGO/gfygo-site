/**
 * js/user-view.js —— 「他人主页查看器」（user/view.html 专用）
 *
 * 与 u.html 的分工（2026-12-02 新增本页）：
 *   * 对外面 u.html?u=<slug> —— 对外的**公开主页**：可分享、可被搜索索引，只列「文档 + 公开组」。
 *   * 站内面 user/view.html —— 站内的**查看器**：同一个人，**分栏**看他的全部公开内容
 *     （公开文档 / 公开工具 / 发现条目 / 公开组），并内置「按主页地址 / 用户 ID / 用户名」找人的入口。
 *     整页 noindex（robots.txt 也已 Disallow /user/），取到资料后把 canonical 指向对应的
 *     u.html，不与公开主页抢索引。
 *
 * 地址形式（与 u.html 同一口径，u 优先）：
 *   user/view.html?u=<slug>       → GET /api/v0/user/profile/<slug>
 *   user/view.html?id=<user_id>   → GET /api/v0/user/profile/by-id/<id>
 *   &tab=<sectionId>              → 直达某个内容栏（docs / tools / discover / groups）
 *
 * ⭐ 扩展方式（本页刻意做成「注册表驱动」：加一块内容 = 加一条定义，不改任何既有函数）
 * ----------------------------------------------------------------------------------------------
 * 板块清单就是数组 window.UserViewSections。新增内容有两种写法：
 *
 *   A) 在本仓库里加：见文件底部 §7 的内置定义，复制一条改 id / label / load / card 即可。
 *   B) 不改本文件：在 user/view.html 里**早于** js/user-view.js 再挂一个脚本往里 push ——
 *      <script src="../js/user-view-extra.js?v=…"></script>   <!-- 先 -->
 *      <script src="../js/user-view.js?v=…"></script>         <!-- 后 -->
 *      同 id 的定义**后注册者覆盖先注册者**，所以 B 也能替换内置板块（换数据源 / 换卡片）。
 *      运行期还可以 window.UserView.registerSection(def) 追加（会立刻重画分栏）。
 *
 * 一条板块定义（只有 id / label / load / card 必填）：
 *   {
 *     id: 'skills',                  // 分栏 key，也是 ?tab= 的值：^[a-z][a-z0-9_-]{0,39}$
 *     label: '公开技能', icon: '🎯',  // 分栏标题
 *     order: 30,                     // 可选；排序，小的在前（内置 docs10 / tools20 / discover30 / groups40）
 *     layout: 'grid',                // 'grid'（默认，卡片网格）| 'list'（单列）| 'chips'（胶囊）
 *     requiresAuth: false,           // true → 匿名**不发请求**，只给一句「登录后可看」+ 登录链接
 *     note: '…' | (ctx) => '…',      // 可选；面板顶部说明
 *     warningOf: (rs) => '…',        // 可选；本轮加载的提醒（如「已扫描上限」）
 *     count: (profile) => 12,        // 可选；分栏徽标，只取 /user/profile 的 stats（不额外发请求）
 *     available: (ctx) => true,      // 可选；返回 false → 整栏不出现
 *     pageSize: 20,                  // 可选；「加载更多」页大小
 *     searchText: (item) => '…',     // 可选；栏内筛选用的文本（默认取 title/name/summary）
 *     match: (item, q, ctx) => bool, // 可选；完全自定义筛选
 *     load: async (ctx, page, size) => ({ items, total, hasMore, warning, error }),
 *     card: (item, ctx) => Element|null   // 一个条目 → 一个 DOM 节点（一律 textContent，不拼 innerHTML）
 *   }
 *   其中 ctx = { user, profile, stats, basePath, isLoggedIn }；page 从 1 起。
 *   load 返回值里 items 是**归一化后**的条目（形状由 card 自己决定），total/hasMore 缺省按
 *   items.length / false 处理；error 非空 → 该栏显示错误态 + 「重试」。
 *
 * 硬性约定（gfygo-site/AGENTS.md §3）：
 *   * 普通 <script>（非 ES module），只挂 window.UserView；无内联脚本 / 内联事件 / eval。
 *   * 网络一律走 window.apiRequest（自带 JWT 与 401 处理），本文件不裸 fetch。
 *   * ⭐ 未登录绝不发需要登录的请求 —— apiRequest 收到 401 会清 token 并整页跳登录，
 *     所以调用前先判 canCallAuthed()（见 §1）。
 *   * 后端字符串一律 textContent / 白名单 setAttribute，绝不进 innerHTML。
 *   * 错误响应没有 data 键 → 先判 code === 200 与形状再取字段。
 *
 * 用到的接口（字段级权威在 api-wiki/）：
 *   GET /api/v0/user/profile/<slug> · /profile/by-id/<id>      🌐  02 §3.1e
 *   GET /api/v0/document/list?scope=public&author_id=&folder_id=-1&page=&size=  🌐  05 §7.2
 *   GET /api/v0/discover/feed?section=&page=&size=             🌐  07 §9.3
 *   GET /api/v0/tool/public?page=&size=                        🔒  03 §M4
 *   GET /api/v0/tool/users/search?q=&limit=                    🔒  03 §M3
 */
(function (window, document) {
  'use strict';

  // =========================================
  // §0 常量
  // =========================================

  /** 站点根前缀：user/view.html 在 user/ 下 → js/config.js 算出 '..' */
  var BASE = window.BASE_PATH || '..';
  var TITLE_SUFFIX = ' | GWL';

  /** 公开文档的页大小（与 u.html 同口径，后端默认 20） */
  var DOC_PAGE_SIZE = 20;
  /** 发现流 / 工具目录按归属过滤 → 只能翻页扫，单页取后端上限 100 */
  var SCAN_SIZE = 100;
  /** 扫描页数上限（个人平台量级足够；触顶时在面板顶部给一句可见提醒，不静默截断） */
  var SCAN_MAX_PAGES = 5;
  /** 「按用户名找人」的候选条数 */
  var SEARCH_LIMIT = 8;
  var SEARCH_DEBOUNCE_MS = 300;

  var SECTION_ID_RE = /^[a-z][a-z0-9_-]{0,39}$/;
  var DEFAULT_ORDER = 100;

  /** 发现板块 key → 静态详情页（与 utils/discover_rules.DISCOVER_SECTIONS 对齐） */
  var DISCOVER_DETAIL = { doc: 'document', group: 'group', org: 'organization', tool: 'tool' };
  var GROUP_DETAIL_PATH = { group: '/discover/group/details.html', org: '/discover/org/details.html' };
  var PUBLISHER_LABELS = { official: '官方', third_party: '第三方', user: '用户' };
  var ROLE_LABELS = { owner: '创建者', admin: '管理员', member: '成员' };
  var SECTION_LABELS = { doc: '文档', group: '组', org: '组织', tool: '工具' };

  var MSG = {
    loading: '正在加载…',
    missingParam: '要查看谁的主页？',
    missingParamHint: '在上面的输入框里填对方的主页地址（slug）或用户 ID，'
      + '也可以直接问：' + 'user/view.html?u=<主页地址>。',
    noPublicProfile: '该用户没有开启公开主页',
    noPublicProfileHint: '可能是对方没打开「公开主页」开关，也可能这个 ID / 地址不存在。'
      + '平台不会区分这两种情况（防枚举），所以只能靠对方给你的地址。',
    loadFailed: '加载失败，请稍后重试',
    emptyAll: '这个人还没有公开任何东西',
    authRequired: '这一栏需要登录',
    network: '网络异常'
  };

  // =========================================
  // §1 小工具
  // =========================================

  function byId(id) { return document.getElementById(id); }

  /** 建元素：标签 + 类名 + 文本（文本一律 textContent，绝不当标记解析） */
  function mk(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null && text !== '') el.textContent = String(text);
    return el;
  }

  /**
   * 清空子节点。
   * ⚠️ 刻意不用 `while (el.firstChild) el.removeChild(el.firstChild)`：
   * 回归桩（tools/dom-stub.mjs）的元素没有 firstChild，那样写在测试里**一个节点都清不掉**，
   * 「整块替换」会退化成「不断追加」，而线上是好的 —— 正是最难查的那类假绿。
   */
  function clear(el) {
    if (!el || !el.children) return;
    var kids = Array.prototype.slice.call(el.children);
    for (var i = 0; i < kids.length; i++) el.removeChild(kids[i]);
  }

  /** null / undefined → ''，其余 String()（**不要** v || ''：会吞掉数字 0） */
  function str(v) { return (v === null || v === undefined) ? '' : String(v); }

  function trimStr(v) {
    if (typeof v === 'string') return v.trim();
    if (v === null || v === undefined) return '';
    return String(v).trim();
  }

  /** 第一个「非空串」候选 */
  function firstText() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v !== null && v !== undefined && String(v) !== '') return String(v);
    }
    return '';
  }

  /** 正整数（含 0 的「有数量」判断）：非数字 → null */
  function numOf(v) {
    var n = (typeof v === 'number') ? v : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  /** 头像/图片 src 白名单：只放 http(s) 与站内相对路径 */
  function setImageSrc(img, url) {
    var raw = trimStr(url);
    if (!raw) return false;
    if (/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(raw) && !/^https?:/i.test(raw)) return false;
    img.src = raw;
    return true;
  }

  /** 外链白名单（javascript: / data: 一律丢弃） */
  function safeHref(url) {
    var raw = trimStr(url);
    if (!raw) return '';
    if (raw.indexOf('//') === 0) return 'https:' + raw;      // 协议相对 → 补 https
    if (/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(raw)) {
      return /^https?:/i.test(raw) ? raw : '';
    }
    return raw;                                            // 站内相对路径
  }

  function setDefaultAvatarImage(img) {
    img.onerror = null;
    img.src = BASE + '/favicon.png';
  }

  /** 头像缺失时的兜底：就地画首字母圆（不请求网络），与 u.html 同一观感 */
  function buildInitialAvatar(label) {
    var ch = trimStr(label).charAt(0) || '👤';
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 96 96');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '默认头像');
    var circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', '48'); circle.setAttribute('cy', '48'); circle.setAttribute('r', '48');
    circle.setAttribute('fill', 'var(--color-bg-section-alt)');
    var text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', '48'); text.setAttribute('y', '48');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('font-size', '40');
    text.setAttribute('font-weight', '700');
    text.setAttribute('fill', 'var(--color-primary)');
    text.textContent = ch;
    svg.appendChild(circle);
    svg.appendChild(text);
    return svg;
  }

  /** ISO 串 → YYYY-MM-DD（纯字符串切片：后端存的是 UTC naive，过 Date 会跨日） */
  function formatDay(iso) {
    var s = trimStr(iso);
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
  }

  function formatYearMonth(iso) {
    var s = trimStr(iso);
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
  }

  /** 时间戳兜底：让重复注册同一板块时也按注册顺序稳定排序 */
  var registrySeq = 0;

  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg, 'error');
  }

  // =========================================
  // §2 登录态与请求封装
  // =========================================

  /** 有可用 token 才允许调「需登录」接口（否则 401 会被 apiRequest 当成会话失效整页跳登录） */
  function canCallAuthed() {
    return !!(window.AuthGuard && typeof window.AuthGuard.getToken === 'function'
      && window.AuthGuard.getToken());
  }

  function loginHref() {
    if (window.AuthGuard && typeof window.AuthGuard.loginUrlWithRedirect === 'function') {
      return window.AuthGuard.loginUrlWithRedirect();
    }
    return BASE + '/login.html';
  }

  /** 统一 GET：非 200 / 网络失败一律返回 null，调用方按「拿不到」处理 */
  async function api(path, params) {
    if (typeof window.apiRequest !== 'function') return null;
    try {
      var res = await window.apiRequest(path, { params: params, silent: true });
      if (!res || typeof res !== 'object' || Number(res.code) !== 200) return null;
      return res.data || null;
    } catch (e) {
      return null;
    }
  }

  /** 归一化分页包络：{items,page,size,total,hasMore}（缺键按保守值） */
  function envelope(data, fallbackPage) {
    var items = (data && Array.isArray(data.items)) ? data.items : [];
    return {
      items: items,
      page: numOf(data && data.page) || fallbackPage || 1,
      total: numOf(data && data.total),
      hasMore: !!(data && data.has_more),
      scanTruncated: !!(data && data.scan_truncated)
    };
  }

  // =========================================
  // §3 数据源（每个函数只做「请求 + 归一化」，不碰 DOM）
  // =========================================

  /** 公开主页资料；返回 {ok,status,msg,data} */
  async function fetchProfile(target) {
    var path = target.kind === 'id'
      ? '/api/v0/user/profile/by-id/' + encodeURIComponent(target.value)
      : '/api/v0/user/profile/' + encodeURIComponent(target.value);
    if (typeof window.apiRequest !== 'function') {
      return { ok: false, status: 0, msg: MSG.network, data: null };
    }
    var res = null;
    try { res = await window.apiRequest(path, { silent: true }); } catch (e) { res = null; }
    if (!res || typeof res !== 'object') return { ok: false, status: 0, msg: MSG.loadFailed, data: null };
    var code = Number(res.code);
    if (code === 200 && res.data && res.data.user) return { ok: true, status: 200, msg: '', data: res.data };
    return { ok: false, status: Number.isFinite(code) ? code : 0, msg: trimStr(res.msg) || MSG.loadFailed, data: null };
  }

  /** 某作者的公开文档（真分页；folder_id=-1 = 全部，见 user-profile.js 的 E2 注） */
  async function fetchAuthorDocs(userId, page, size) {
    var data = await api('/api/v0/document/list', {
      scope: 'public', author_id: userId, folder_id: -1, page: page, size: size
    });
    if (!data || !Array.isArray(data.items)) return { ok: false, env: envelope(null, page) };
    return { ok: true, env: envelope(data, page) };
  }

  /**
   * 某人挂到「发现」的条目：/discover/feed **没有**归属参数，只能翻页扫描后按 owner_id 过滤。
   * （与 js/discover-tool.js 的取数方式一致：size=100、限页、触顶要说明。）
   */
  async function fetchDiscoverOwned(section, ownerId) {
    var want = String(ownerId);
    var picked = [];
    var page = 1;
    var scanned = 0;
    var truncated = false;
    while (page <= SCAN_MAX_PAGES) {
      var data = await api('/api/v0/discover/feed', {
        section: section || 'all', page: page, size: SCAN_SIZE
      });
      if (!data || !Array.isArray(data.items)) break;
      var env = envelope(data, page);
      scanned += env.items.length;
      picked = picked.concat(env.items.filter(function (item) {
        return item && String(item.owner_id) === want;
      }));
      if (env.scanTruncated) truncated = true;
      if (!env.hasMore) break;
      page += 1;
    }
    return { items: picked, scanned: scanned, truncated: truncated || page > SCAN_MAX_PAGES };
  }

  /** 某人在「公开工具目录」里的自定义工具（需登录；同样只能按 author 用户名过滤） */
  async function fetchDirectoryOwned(username) {
    if (!canCallAuthed()) return { items: [], skipped: 'auth', failed: false };
    var want = String(username || '').toLowerCase();
    var picked = [];
    var page = 1;
    var truncated = false;
    var failed = false;
    while (page <= SCAN_MAX_PAGES) {
      var data = await api('/api/v0/tool/public', { page: page, size: SCAN_SIZE, sort: 'new' });
      // 第一页就拿不到 → 记为「目录加载失败」；后续页失败只算「没扫完」
      if (!data || !Array.isArray(data.items)) { failed = page === 1; break; }
      var env = envelope(data, page);
      picked = picked.concat(env.items.filter(function (item) {
        return item && String(item.author || '').toLowerCase() === want;
      }));
      if (env.scanTruncated) truncated = true;
      if (!env.hasMore) break;
      page += 1;
    }
    return { items: picked, truncated: truncated || page > SCAN_MAX_PAGES, failed: failed };
  }

  /** 按用户名/昵称找人（需登录） */
  async function searchUsers(keyword) {
    if (!canCallAuthed()) return [];
    var data = await api('/api/v0/tool/users/search', { q: keyword, limit: SEARCH_LIMIT });
    return (data && Array.isArray(data.items)) ? data.items : [];
  }

  // =========================================
  // §4 页面级状态（整页加载中 / 缺参 / 404 / 失败）
  // =========================================

  function showPageState(text, hint, isError, actionLabel, onAction) {
    var box = byId('uvPageState');
    if (!box) return;
    clear(box);
    box.hidden = false;
    box.className = 'state-block uv-page-state' + (isError ? ' state-block--error' : '');
    box.appendChild(mk('span', 'state-block__icon', isError ? '⚠️' : '👀'));
    box.appendChild(mk('p', 'state-block__title', text || MSG.loading));
    if (trimStr(hint)) box.appendChild(mk('p', 'state-block__text', hint));
    if (trimStr(actionLabel) && typeof onAction === 'function') {
      var btn = mk('button', 'state-block__action', actionLabel);
      btn.type = 'button';
      btn.addEventListener('click', onAction);
      box.appendChild(btn);
    }
    var profile = byId('uvProfile');
    if (profile) profile.hidden = true;
  }

  function hidePageState() {
    var box = byId('uvPageState');
    if (box) box.hidden = true;
    var profile = byId('uvProfile');
    if (profile) profile.hidden = false;
  }

  function setRobots(content) {
    var el = document.querySelector('meta[name="robots"]');
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', 'robots');
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  }

  /**
   * canonical 指向 u.html 的公开主页（同一份内容的「正身」），本页恒 noindex。
   * 这样从站内查看器产生的 URL 不会被搜索引擎当成公开主页的重复页。
   */
  function setCanonicalToPublicProfile(user) {
    var slug = trimStr(user && user.slug);
    var uid = trimStr(user && user.id);
    var q = slug ? '?u=' + encodeURIComponent(slug) : (uid ? '?id=' + encodeURIComponent(uid) : '');
    var abs = '';
    try { abs = new URL(BASE + '/u.html' + q, window.location.href).href; } catch (e) { abs = ''; }
    var link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    if (abs) link.setAttribute('href', abs);
    setRobots('noindex');
  }

  function setDocumentTitle(name) {
    var n = trimStr(name);
    document.title = n ? n + ' 的主页' + TITLE_SUFFIX : '查看他人主页' + TITLE_SUFFIX;
  }

  // =========================================
  // §5 通用卡片构造器（内置板块与扩展板块共用）
  // =========================================

  /**
   * 条目卡片：opts = { href, external, icon, title, desc, meta[], badges[], tags[], actions[] }
   * actions[] 里每项 = { text, href, external }。返回 Element（永不返回 innerHTML 串）。
   */
  function buildCard(opts) {
    opts = opts || {};
    var card = mk('article', 'uv-item');
    card.appendChild(mk('div', 'uv-item__icon', firstText(opts.icon, '📄')));

    var body = mk('div', 'uv-item__body');
    var titleText = firstText(opts.title, '（未命名）');
    var href = safeHref(opts.href);
    // 标题即链接：h3 里只放一个 a，标题文本只出现一次
    var titleEl = mk('h3', 'uv-item__title');
    if (href) {
      var link = document.createElement('a');
      link.href = href;
      link.textContent = titleText;
      if (opts.external) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      titleEl.appendChild(link);
    } else {
      titleEl.textContent = titleText;
    }
    body.appendChild(titleEl);

    var desc = trimStr(opts.desc);
    if (desc) body.appendChild(mk('p', 'uv-item__desc', desc));

    var badges = (opts.badges || []).filter(function (b) { return b && trimStr(b.text); });
    var tags = (opts.tags || []).map(trimStr).filter(Boolean).slice(0, 8);
    if (badges.length || tags.length) {
      var row = mk('div', 'uv-item__tags');
      badges.forEach(function (b) {
        row.appendChild(mk('span', 'uv-badge uv-badge--' + firstText(b.kind, 'plain'), b.text));
      });
      tags.forEach(function (t) { row.appendChild(mk('span', 'uv-badge uv-badge--tag', '#' + t)); });
      body.appendChild(row);
    }

    var meta = (opts.meta || []).map(trimStr).filter(Boolean);
    if (meta.length) body.appendChild(mk('p', 'uv-item__meta', meta.join(' · ')));

    var actions = (opts.actions || []).filter(function (x) { return x && safeHref(x.href); });
    if (actions.length) {
      var bar = mk('div', 'uv-item__actions');
      actions.forEach(function (x) {
        var an = document.createElement('a');
        an.className = 'uv-action';
        an.href = safeHref(x.href);
        an.textContent = firstText(x.text, '打开');
        if (x.external) { an.target = '_blank'; an.rel = 'noopener noreferrer'; }
        bar.appendChild(an);
      });
      body.appendChild(bar);
    }

    card.appendChild(body);
    return card;
  }

  /** 胶囊（chips 布局用）：opts = { href, text, sub } */
  function buildChip(opts) {
    opts = opts || {};
    var href = safeHref(opts.href);
    var el = document.createElement(href ? 'a' : 'span');
    el.className = 'uv-chip';
    if (href) el.href = href;
    el.appendChild(mk('span', 'uv-chip__name', firstText(opts.text, '（未命名）')));
    var sub = trimStr(opts.sub);
    if (sub) el.appendChild(mk('span', 'uv-chip__sub', sub));
    return el;
  }

  // 挂到 window：扩展板块的 card 也要能用同一套观感
  window.UserViewCards = { buildCard: buildCard, buildChip: buildChip };

  // =========================================
  // §6 条目归一化（后端形状 → 卡片入参）
  // =========================================

  /** 文档（document/list 的 to_meta_dict_for） */
  function docCard(doc, ctx) {
    if (!doc || typeof doc !== 'object') return null;
    var slug = trimStr(doc.slug);
    // 没有 slug 就整条不画（与 js/user-profile.js 同口径：公共文档一律有 slug，
    // 画出来只会是一张点了没反应的死卡）
    if (!slug) return null;
    var href = BASE + '/document.html?slug=' + encodeURIComponent(slug);
    var day = formatDay(doc.updated_at);
    var reads = numOf(doc.view_count);
    return buildCard({
      href: href,
      icon: firstText(doc.icon, '📄'),
      title: firstText(doc.title, '（未命名文档）'),
      desc: firstText(doc.summary, day ? '更新于 ' + day : ''),
      badges: [{ text: '公开文档', kind: 'doc' }],
      meta: [day ? '更新 ' + day : '', reads !== null ? '阅读 ' + reads : '']
    });
  }

  /** 发现条目（07 §9.2 的 CARD） */
  function discoverCard(item, ctx) {
    if (!item || typeof item !== 'object') return null;
    var section = trimStr(item.section || item.type).toLowerCase();
    var id = trimStr(item.id);
    var href = (GROUP_DETAIL_PATH[section] && section !== 'tool')
      ? BASE + GROUP_DETAIL_PATH[section] + '?id=' + encodeURIComponent(id)
      : (DISCOVER_DETAIL[section]
        ? BASE + '/discover/' + section + '/details.html?id=' + encodeURIComponent(id)
        : '');
    if (!href) {
      var src = safeHref(item.source_url);
      href = src ? BASE + '/' + src.replace(/^\.\.\//, '').replace(/^\//, '') : '';
    }
    var link = safeHref(item.link_url);
    var pub = PUBLISHER_LABELS[trimStr(item.publisher_type)] || '';
    var actions = [];
    if (link) actions.push({ text: '打开 ↗', href: link, external: /^https?:/i.test(link) });
    return buildCard({
      href: href,
      icon: firstText(item.icon, '🧭'),
      title: firstText(item.title, '（未命名条目）'),
      desc: firstText(item.summary, ''),
      badges: [{ text: '发现 · ' + firstText(item.section_label, SECTION_LABELS[section] || section || '条目'), kind: 'discover' }]
        .concat(pub ? [{ text: pub, kind: 'publisher-' + trimStr(item.publisher_type) }] : []),
      tags: item.tags,
      meta: [formatDay(item.created_at) ? '加入 ' + formatDay(item.created_at) : '',
        numOf(item.view_count) !== null ? '浏览 ' + numOf(item.view_count) : ''],
      actions: actions
    });
  }

  /** 工具：合并「发现 · 工具板块」与「公开工具目录」两种来源 */
  function toolCard(item, ctx) {
    if (!item || typeof item !== 'object') return null;
    if (item.__dir) {                                   // /tool/public 的条目
      var rating = item.rating || {};
      var avg = numOf(rating.avg);
      var votes = numOf(rating.count);
      return buildCard({
        href: BASE + '/user/dashboard.html#panel-tool-manage',
        icon: firstText(item.icon, '🧰'),
        title: firstText(item.name, '（未命名工具）'),
        desc: firstText(item.summary, ''),
        badges: [{ text: '自定义工具', kind: 'lua' }].concat(item.owner ? [{ text: '本人', kind: 'me' }] : []),
        tags: item.tags,
        meta: [item.version ? 'v' + item.version : '',
          avg !== null ? '评分 ' + avg + (votes ? '（' + votes + ' 人）' : '') : '暂无评分',
          numOf(item.runs) !== null ? '运行 ' + numOf(item.runs) + ' 次' : '',
          formatDay(item.updated_at) ? '更新 ' + formatDay(item.updated_at) : ''],
        actions: [{ text: '在工具管理里安装 / 使用', href: BASE + '/user/dashboard.html#panel-tool-manage' }]
      });
    }
    var link = safeHref(item.link_url);
    var detail = BASE + '/discover/tool/details.html?id=' + encodeURIComponent(trimStr(item.id));
    var pub = PUBLISHER_LABELS[trimStr(item.publisher_type)] || '';
    var actions = [];
    if (link) actions.push({ text: '打开工具 ↗', href: link, external: /^https?:/i.test(link) });
    return buildCard({
      href: detail,
      icon: firstText(item.icon, '🧰'),
      title: firstText(item.title, '（未命名工具）'),
      desc: firstText(item.summary, ''),
      badges: [{ text: '工具', kind: 'tool' }].concat(pub ? [{ text: pub, kind: 'publisher-' + trimStr(item.publisher_type) }] : []),
      tags: item.tags,
      meta: [formatDay(item.updated_at) ? '更新 ' + formatDay(item.updated_at) : '',
        numOf(item.view_count) !== null ? '浏览 ' + numOf(item.view_count) : ''],
      actions: actions
    });
  }

  /** 公开组（profile.groups 的 {id,name,kind,role}） */
  function groupCard(group, ctx) {
    if (!group || typeof group !== 'object') return null;
    var id = trimStr(group.id);
    if (!id) return null;
    var kind = trimStr(group.kind).toLowerCase();
    var href = GROUP_DETAIL_PATH[kind] ? BASE + GROUP_DETAIL_PATH[kind] + '?id=' + encodeURIComponent(id) : '';
    return buildChip({
      href: href,
      text: firstText(group.name, '未命名'),
      sub: firstText(kind === 'org' ? '组织' : (kind === 'group' ? '组' : kind), '')
        + (trimStr(group.role) ? ' · ' + (ROLE_LABELS[group.role] || group.role) : '')
    });
  }

  // =========================================
  // §7 板块注册表
  // =========================================

  /** ⭐ 扩展点：这就是给外部脚本 push 的那个数组（见文件头注释） */
  var SECTIONS = window.UserViewSections = Array.isArray(window.UserViewSections)
    ? window.UserViewSections : [];
  var builtinsAdded = {};

  function registerSection(def, opts) {
    opts = opts || {};
    if (!def || typeof def !== 'object') return null;
    var id = trimStr(def.id);
    if (!SECTION_ID_RE.test(id)) return null;
    if (typeof def.load !== 'function' || typeof def.card !== 'function') return null;
    var entry = {
      id: id,
      label: trimStr(def.label) || id,
      icon: trimStr(def.icon) || '📦',
      order: Number.isFinite(Number(def.order)) ? Number(def.order) : DEFAULT_ORDER,
      layout: ['grid', 'list', 'chips'].indexOf(def.layout) >= 0 ? def.layout : 'grid',
      requiresAuth: !!def.requiresAuth,
      note: def.note || '',
      warningOf: typeof def.warningOf === 'function' ? def.warningOf : null,
      count: typeof def.count === 'function' ? def.count : null,
      available: typeof def.available === 'function' ? def.available : null,
      pageSize: numOf(def.pageSize) || DOC_PAGE_SIZE,
      searchText: typeof def.searchText === 'function' ? def.searchText : null,
      match: typeof def.match === 'function' ? def.match : null,
      load: def.load,
      card: def.card,
      __seq: registrySeq++
    };
    if (!opts.keep) {
      // 同 id 覆盖：后注册者赢（外部脚本可以替换内置板块）
      for (var i = SECTIONS.length - 1; i >= 0; i--) {
        if (SECTIONS[i] && SECTIONS[i].id === id) SECTIONS.splice(i, 1);
      }
    }
    SECTIONS.push(entry);
    return entry;
  }

  function addBuiltin(def) {
    if (builtinsAdded[def.id]) return;
    builtinsAdded[def.id] = true;
    registerSection(def);
  }

  // ---- 内置板块 1：公开文档（真分页）----
  addBuiltin({
    id: 'docs', label: '公开文档', icon: '📚', order: 10, layout: 'grid',
    count: function (profile) { return numOf((profile || {}).stats && profile.stats.public_docs); },
    note: '来源 /document/list?scope=public&author_id=：公共文档 + 他自己公开的个人文档，逐条按你的等级判过权。',
    pageSize: DOC_PAGE_SIZE,
    searchText: function (d) { return firstText(d.title, d.slug, d.summary); },
    load: async function (ctx, page, size) {
      if (!trimStr(ctx.user.id)) return { items: [], error: '缺少用户 ID' };
      var r = await fetchAuthorDocs(ctx.user.id, page, size);
      if (!r.ok) return { items: [], error: page === 1 ? '公开文档加载失败，请稍后重试' : '' };
      return {
        items: r.env.items, total: r.env.total === null ? r.env.items.length : r.env.total,
        hasMore: r.env.hasMore
      };
    },
    card: docCard
  });

  // ---- 内置板块 2：公开工具（两个来源合并去重）----
  addBuiltin({
    id: 'tools', label: '公开工具', icon: '🧰', order: 20, layout: 'grid',
    note: '合并两个来源：他在「发现 · 工具」挂出的条目，以及他发布到公开工具目录的自定义工具。',
    warningOf: function (rs) {
      var bits = [];
      if (rs.skippedAuth) bits.push('工具目录需登录，本次只统计了「发现 · 工具」的条目');
      if (rs.truncated) bits.push('来源没有按人过滤的接口，已扫描到上限 '
        + (SCAN_MAX_PAGES * SCAN_SIZE) + ' 条，极少数情况下会漏');
      return bits.join('；');
    },
    load: async function (ctx) {
      var mine = String(ctx.user.id);
      var disc = await fetchDiscoverOwned('tool', mine);
      var dir = await fetchDirectoryOwned(ctx.user.username);
      var items = [];
      var seen = {};
      disc.items.forEach(function (item) {
        var key = 'u:' + (trimStr(item.link_url) || trimStr(item.ref_id) || trimStr(item.title)).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        items.push(item);
      });
      (dir.items || []).forEach(function (item) {
        var key = 'd:' + trimStr(item.tool_key).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        item.__dir = true;
        items.push(item);
      });
      return {
        items: items, total: items.length, hasMore: false,
        warning: '', skippedAuth: dir.skipped === 'auth',
        truncated: !!(disc.truncated || dir.truncated),
        error: disc.scanned === 0 && dir.failed ? '公开工具加载失败，请稍后重试' : ''
      };
    },
    card: toolCard
  });

  // ---- 内置板块 3：发现条目（全部板块）----
  addBuiltin({
    id: 'discover', label: '发现条目', icon: '🧭', order: 30, layout: 'grid',
    note: '他主动加入「发现」广场的内容（文档 / 组 / 组织 / 工具），按板块徽标区分。',
    warningOf: function (rs) {
      return rs.truncated ? '已扫描到上限 ' + (SCAN_MAX_PAGES * SCAN_SIZE) + ' 条，可能未列全' : '';
    },
    searchText: function (i) { return firstText(i.title, i.summary); },
    load: async function (ctx) {
      var r = await fetchDiscoverOwned('all', String(ctx.user.id));
      return {
        items: r.items, total: r.items.length, hasMore: false,
        truncated: r.truncated,
        error: r.scanned === 0 ? '发现内容加载失败，请稍后重试' : ''
      };
    },
    card: discoverCard
  });

  // ---- 内置板块 4：公开组（零请求，直接用 /user/profile 带回来的 groups）----
  addBuiltin({
    id: 'groups', label: '公开组', icon: '👥', order: 40, layout: 'chips',
    note: '他加入的公开组 / 组织（与 u.html 同一份数据，不再额外请求）。',
    count: function (profile) { return numOf((profile || {}).stats && profile.stats.public_groups); },
    available: function (ctx) { return (((ctx.profile || {}).groups) || []).length > 0; },
    searchText: function (g) { return firstText(g.name, g.id); },
    load: async function (ctx) {
      var list = ((ctx.profile || {}).groups) || [];
      return { items: list.slice(), total: list.length, hasMore: false };
    },
    card: groupCard
  });

  /** 当前可见板块（available 过滤 + order 排序） */
  function visibleSections() {
    var ctx = sectionCtx();
    return SECTIONS.filter(function (s) {
      if (!s || !SECTION_ID_RE.test(s.id)) return false;
      try { return s.available ? !!s.available(ctx) : true; } catch (e) { return false; }
    }).sort(function (a, b) {
      return (a.order - b.order) || (a.__seq - b.__seq);
    });
  }

  // =========================================
  // §8 运行状态
  // =========================================

  var state = {
    profile: null,
    target: null,
    active: '',
    runtime: {},      // sectionId -> {items,total,page,hasMore,loaded,loading,error,warning,filter,truncated,skippedAuth}
    loadSeq: 0,
    // 每次换人就 +1：板块的异步响应回来时对比它，避免「上一个用户的列表画到下一个用户身上」
    profileSeq: 0
  };

  function newRuntime() {
    return { items: [], total: 0, page: 0, hasMore: false, loaded: false, loading: false,
      error: '', warning: '', filter: '', truncated: false, skippedAuth: false };
  }

  function runtimeOf(id) {
    if (!state.runtime[id]) state.runtime[id] = newRuntime();
    return state.runtime[id];
  }

  function sectionCtx() {
    var profile = state.profile || {};
    var user = profile.user || {};
    return {
      user: user, profile: profile, stats: profile.stats || {},
      basePath: BASE, isLoggedIn: canCallAuthed()
    };
  }

  function sectionById(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i] && SECTIONS[i].id === id) return SECTIONS[i];
    return null;
  }

  // =========================================
  // §9 分栏与面板
  // =========================================

  function panelOf(id) { return byId('uv-panel-' + id); }

  /** 分栏条（role=tablist）：注册表变了就重画 */
  function renderTabs() {
    var bar = byId('uvTabs');
    if (!bar) return;
    var ctx = sectionCtx();
    var list = visibleSections();
    clear(bar);
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', '该用户公开内容的分类');
    list.forEach(function (s) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'uv-tab';
      btn.id = 'uv-tab-' + s.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'uv-panel-' + s.id);
      btn.dataset.section = s.id;
      btn.appendChild(mk('span', 'uv-tab__icon', s.icon));
      btn.appendChild(mk('span', 'uv-tab__label', s.label));
      var n = null;
      try { n = s.count ? s.count(ctx.profile) : null; } catch (e) { n = null; }
      var rt = state.runtime[s.id];
      if (n === null && rt && rt.loaded) n = rt.items.length;
      if (n !== null && n !== undefined) btn.appendChild(mk('span', 'uv-tab__count', String(n)));
      btn.setAttribute('aria-selected', String(s.id === state.active));
      btn.tabIndex = s.id === state.active ? 0 : -1;
      btn.addEventListener('click', function () { activate(s.id); });
      bar.appendChild(btn);
    });
  }

  function updateTabCounts() {
    var bar = byId('uvTabs');
    if (!bar) return;
    var ctx = sectionCtx();
    Array.prototype.forEach.call(bar.querySelectorAll('.uv-tab'), function (btn) {
      var s = sectionById(btn.dataset.section);
      if (!s) return;
      var badge = btn.querySelector('.uv-tab__count');
      var n = null;
      try { n = s.count ? s.count(ctx.profile) : null; } catch (e) { n = null; }
      var rt = state.runtime[s.id];
      if ((n === null || n === undefined) && rt && rt.loaded) n = rt.items.length;
      if (n === null || n === undefined) { if (badge) badge.hidden = true; return; }
      if (!badge) { badge = mk('span', 'uv-tab__count', ''); btn.appendChild(badge); }
      badge.hidden = false;
      badge.textContent = String(n);
    });
  }

  /** 为每个可见板块建一个面板（外壳统一：标题 + 筛选 + 说明 + 状态 + 列表 + 加载更多） */
  function renderPanels() {
    var host = byId('uvPanels');
    if (!host) return;
    var ctx = sectionCtx();
    visibleSections().forEach(function (s) {
      if (panelOf(s.id)) return;
      var panel = mk('section', 'uv-panel');
      panel.id = 'uv-panel-' + s.id;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', 'uv-tab-' + s.id);
      panel.hidden = true;

      var head = mk('div', 'uv-panel__head');
      var title = mk('h2', 'uv-panel__title');
      title.appendChild(mk('span', 'uv-panel__icon', s.icon));
      title.appendChild(mk('span', '', s.label));
      head.appendChild(title);

      var filter = document.createElement('input');
      filter.type = 'search';
      filter.className = 'uv-filter';
      filter.placeholder = '在' + s.label + '里筛选…';
      filter.setAttribute('aria-label', '在' + s.label + '结果中筛选');
      filter.addEventListener('input', function () {
        runtimeOf(s.id).filter = filter.value;
        renderSection(s.id);
      });
      head.appendChild(filter);
      panel.appendChild(head);

      panel.appendChild(mk('p', 'uv-panel__note', typeof s.note === 'function' ? str(s.note(ctx)) : str(s.note)));

      var stateBox = mk('div', 'state-block uv-panel__state');
      stateBox.hidden = true;
      panel.appendChild(stateBox);

      var list = mk('div', 'uv-list uv-list--' + s.layout);
      list.id = 'uv-list-' + s.id;
      panel.appendChild(list);

      var more = mk('div', 'uv-more');
      more.hidden = true;
      more.appendChild(mk('span', 'uv-more__info', ''));
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'uv-more__btn';
      btn.textContent = '加载更多';
      btn.addEventListener('click', function () { loadMore(s.id); });
      more.appendChild(btn);
      panel.appendChild(more);

      host.appendChild(panel);
    });
  }

  /** 画一个板块的列表 / 状态 / 加载更多 */
  function renderSection(id) {
    var s = sectionById(id);
    var panel = panelOf(id);
    if (!s || !panel) return;
    var rt = runtimeOf(id);
    var ctx = sectionCtx();
    var list = byId('uv-list-' + id);
    var stateBox = panel.querySelector('.uv-panel__state');
    var more = panel.querySelector('.uv-more');
    var note = panel.querySelector('.uv-panel__note');

    var q = trimStr(rt.filter).toLowerCase();
    var visible = rt.items.filter(function (item) {
      if (!q) return true;
      if (s.match) { try { return !!s.match(item, q, ctx); } catch (e) { return true; } }
      var text = s.searchText ? s.searchText(item) : firstText(item.title, item.name, item.summary);
      return String(text).toLowerCase().indexOf(q) >= 0;
    });

    if (note) {
      var noteText = typeof s.note === 'function' ? str(s.note(ctx)) : str(s.note);
      var warn = rt.warning || (s.warningOf ? str(s.warningOf(rt)) : '');
      note.textContent = [noteText, warn].filter(Boolean).join(' ');
      note.hidden = !note.textContent;
    }

    if (list) {
      clear(list);
      var frag = document.createDocumentFragment();
      var rendered = 0;
      visible.forEach(function (item) {
        var el = null;
        try { el = s.card(item, ctx); } catch (e) { el = null; }
        if (el) { frag.appendChild(el); rendered++; }
      });
      list.appendChild(frag);
      list.hidden = rendered === 0;
    }

    if (stateBox) {
      clear(stateBox);
      stateBox.hidden = true;
      stateBox.className = 'state-block uv-panel__state';
      if (rt.loading && !rt.loaded) {
        stateBox.hidden = false;
        stateBox.appendChild(mk('span', 'state-block__icon', '⏳'));
        stateBox.appendChild(mk('p', 'state-block__title', '正在加载' + s.label + '…'));
      } else if (rt.error) {
        stateBox.hidden = false;
        stateBox.classList.add('state-block--error');
        stateBox.appendChild(mk('span', 'state-block__icon', '⚠️'));
        stateBox.appendChild(mk('p', 'state-block__title', rt.error));
        var retry = mk('button', 'state-block__action', '重试');
        retry.type = 'button';
        retry.addEventListener('click', function () { reloadSection(id); });
        stateBox.appendChild(retry);
      } else if (rt.loaded && rendered === 0) {
        stateBox.hidden = false;
        stateBox.appendChild(mk('span', 'state-block__icon', q ? '🔍' : '🫥'));
        stateBox.appendChild(mk('p', 'state-block__title',
          q ? '筛选后没有匹配项（共 ' + rt.items.length + ' 条）' : '这里还没有内容'));
        if (rt.skippedAuth) {
          var login = mk('a', 'state-block__action', '登录后再看工具目录');
          login.href = loginHref();
          stateBox.appendChild(login);
        }
      }
    }

    if (more) {
      var showMore = rt.hasMore && rendered > 0;
      more.hidden = !showMore;
      if (showMore) {
        var info = more.querySelector('.uv-more__info');
        var btn = more.querySelector('.uv-more__btn');
        if (info) {
          info.textContent = rt.total ? ('已加载 ' + rt.items.length + ' / ' + rt.total + ' 条')
            : ('已加载 ' + rt.items.length + ' 条');
        }
        if (btn) {
          btn.disabled = !!rt.loading;
          btn.textContent = rt.loading ? '加载中…' : '加载更多';
        }
      }
    }
  }

  function renderAllSections() {
    visibleSections().forEach(function (s) { renderSection(s.id); });
    updateTabCounts();
    renderEmptyAllHint();
  }

  /** 全部板块都空 → 给一句总话（板块自身仍各自显示空态） */
  function renderEmptyAllHint() {
    var box = byId('uvEmptyAll');
    if (!box) return;
    var list = visibleSections();
    var anyContent = list.some(function (s) {
      var rt = state.runtime[s.id];
      return rt && rt.loaded && rt.items.length > 0;
    });
    var allLoaded = list.every(function (s) {
      var rt = state.runtime[s.id];
      return !rt || rt.loaded || !!rt.error;
    });
    box.hidden = !(list.length && !anyContent && allLoaded);
  }

  // =========================================
  // §10 加载
  // =========================================

  async function ensureLoaded(id, force) {
    var s = sectionById(id);
    if (!s) return;
    var rt = runtimeOf(id);
    var ctx = sectionCtx();
    if (!force && (rt.loaded || rt.loading)) { renderSection(id); return; }
    if (s.requiresAuth && !canCallAuthed()) {
      rt.loaded = true; rt.loading = false; rt.items = []; rt.skippedAuth = true;
      renderSection(id);
      return;
    }
    var seq = ++state.loadSeq;
    var profileSeq = state.profileSeq;
    rt.loading = true;
    rt.error = '';
    if (force) { rt.items = []; rt.page = 0; rt.total = 0; rt.hasMore = false; rt.skippedAuth = false; }
    renderSection(id);
    try {
      var res = await s.load(ctx, 1, s.pageSize) || {};
      if (profileSeq !== state.profileSeq) return;   // 已经换人：旧响应直接丢弃，别画到新主页上
      rt.items = Array.isArray(res.items) ? res.items : [];
      rt.total = numOf(res.total) === null ? rt.items.length : numOf(res.total);
      rt.hasMore = !!res.hasMore;
      rt.page = 1;
      rt.error = trimStr(res.error);
      rt.warning = trimStr(res.warning);
      rt.truncated = !!res.truncated;
      rt.skippedAuth = !!res.skippedAuth;
      rt.loaded = true;
    } catch (e) {
      rt.error = '加载失败，请稍后重试';
      rt.loaded = true;
      rt.items = [];
    }
    rt.loading = false;
    renderSection(id);
    updateTabCounts();
    renderEmptyAllHint();
  }

  async function loadMore(id) {
    var s = sectionById(id);
    if (!s) return;
    var rt = runtimeOf(id);
    if (rt.loading || !rt.hasMore) return;
    rt.loading = true;
    renderSection(id);
    try {
      var res = await s.load(sectionCtx(), rt.page + 1, s.pageSize) || {};
      var more = Array.isArray(res.items) ? res.items : [];
      rt.items = rt.items.concat(more);
      rt.page += 1;
      rt.hasMore = !!res.hasMore && more.length > 0;
      if (numOf(res.total) !== null) rt.total = numOf(res.total);
    } catch (e) {
      toast('加载更多失败，请稍后重试');
      rt.hasMore = false;
    }
    rt.loading = false;
    renderSection(id);
    updateTabCounts();
  }

  function reloadSection(id) { ensureLoaded(id, true); }

  function activate(id, opts) {
    opts = opts || {};
    var list = visibleSections();
    var target = list.filter(function (s) { return s.id === id; })[0];
    if (!target && list.length) target = list[0];
    if (!target) return;
    state.active = target.id;
    list.forEach(function (s) {
      var panel = panelOf(s.id);
      var tab = byId('uv-tab-' + s.id);
      var on = s.id === target.id;
      if (panel) panel.hidden = !on;
      if (tab) {
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
      }
    });
    if (opts.pushUrl !== false) writeTabToUrl(target.id);
    ensureLoaded(target.id);
  }

  /** ?tab= 写回地址栏（replaceState：不产历史栈，刷新/分享都能停在同一栏） */
  function writeTabToUrl(id) {
    try {
      var url = new URL(window.location.href);
      if (id) url.searchParams.set('tab', id);
      window.history.replaceState(window.history.state || null, '', url.toString());
    } catch (e) { /* URL/replaceState 不可用就放弃同步，不影响功能 */ }
  }

  function readTabParam() {
    var raw = '';
    try { raw = trimStr(new URLSearchParams(window.location.search).get('tab')); } catch (e) { return ''; }
    return SECTION_ID_RE.test(raw) ? raw : '';
  }

  // =========================================
  // §11 资料头部
  // =========================================

  function renderProfileHead(data) {
    var user = (data && data.user) || {};
    var stats = (data && data.stats) || {};
    var displayName = firstText(user.display_name, user.username, '未命名用户');
    var username = trimStr(user.username);

    var avatarBox = byId('uvAvatar');
    if (avatarBox) {
      clear(avatarBox);
      if (trimStr(user.avatar)) {
        var img = document.createElement('img');
        img.className = 'uv-avatar__img';
        img.alt = displayName;
        img.addEventListener('error', function () { setDefaultAvatarImage(img); });
        if (setImageSrc(img, user.avatar)) avatarBox.appendChild(img);
        else avatarBox.appendChild(buildInitialAvatar(displayName));
      } else {
        avatarBox.appendChild(buildInitialAvatar(displayName));
      }
    }

    setDocumentTitle(displayName);
    var nameEl = byId('uvDisplayName');
    if (nameEl) nameEl.textContent = displayName;
    var usernameEl = byId('uvUsername');
    if (usernameEl) usernameEl.textContent = username ? '@' + username : '';

    var editLink = byId('uvEditLink');
    if (editLink) editLink.hidden = !user.is_me;
    var shareLink = byId('uvShareLink');
    if (shareLink) {
      var slug = trimStr(user.slug);
      var uid = trimStr(user.id);
      shareLink.href = slug ? BASE + '/u.html?u=' + encodeURIComponent(slug)
        : (uid ? BASE + '/u.html?id=' + encodeURIComponent(uid) : BASE + '/u.html');
      shareLink.hidden = false;
    }

    var introEl = byId('uvIntro');
    if (introEl) introEl.textContent = trimStr(user.introduction);
    var locEl = byId('uvLocation');
    if (locEl) locEl.textContent = trimStr(user.location) ? '📍 ' + user.location : '';
    var idEl = byId('uvFactId');
    if (idEl) idEl.textContent = trimStr(user.id) || '未知';
    var slugEl = byId('uvFactSlug');
    if (slugEl) slugEl.textContent = trimStr(user.slug) || '未设置';
    var joinedEl = byId('uvFactJoined');
    if (joinedEl) joinedEl.textContent = formatYearMonth(user.joined_at) || formatYearMonth(user.created_at) || '未知';

    var docs = numOf(stats.public_docs);
    var groups = numOf(stats.public_groups);
    var statsEl = byId('uvStats');
    if (statsEl) {
      statsEl.textContent = (docs === null ? 0 : docs) + ' 篇公开文档 · '
        + (groups === null ? 0 : groups) + ' 个公开组'
        + (canCallAuthed() ? '' : ' · 未登录（工具目录/自定义工具计数会偏少）');
    }

    setCanonicalToPublicProfile(user);
  }

  // =========================================
  // §12 主流程
  // =========================================

  /** 解析 ?u= / ?id=（u 优先；允许粘整串主页 URL） */
  function readTarget() {
    var params = null;
    try { params = new URLSearchParams(window.location.search); } catch (e) { params = null; }
    var rawU = trimStr(params && params.get('u'));
    var rawId = trimStr(params && params.get('id'));
    // 粘整串：…/u.html?u=alice 或 …/view.html?id=12
    if (rawU && /[?&]/.test(rawU)) {
      var m = /[?&](?:u|slug|id)=([^&#]+)/.exec(rawU);
      if (m) {
        rawU = decodeURIComponent(m[1]);
        if (/^\d+$/.test(rawU)) { rawId = rawU; rawU = ''; }
      }
    }
    if (rawU) {
      try { return { kind: 'slug', value: decodeURIComponent(rawU) }; }
      catch (e) { return { kind: 'slug', value: rawU }; }
    }
    if (/^\d+$/.test(rawId)) return { kind: 'id', value: rawId };
    return { kind: 'none', value: '' };
  }

  /** 把 target 写进地址栏（pushState：让「返回」能回到上一个人的主页） */
  function writeTargetToUrl(target) {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete('u');
      url.searchParams.delete('id');
      url.searchParams.set(target.kind === 'id' ? 'id' : 'u', target.value);
      var tab = readTabParam();
      if (tab) url.searchParams.set('tab', tab); else url.searchParams.delete('tab');
      window.history.pushState(window.history.state || null, '', url.toString());
    } catch (e) { /* 忽略：地址栏只是便利 */ }
  }

  function resetPanels() {
    state.runtime = {};
    var host = byId('uvPanels');
    if (host) clear(host);
    var bar = byId('uvTabs');
    if (bar) clear(bar);
    var empty = byId('uvEmptyAll');
    if (empty) empty.hidden = true;
  }

  async function load() {
    var target = readTarget();
    if (target.kind === 'none') {
      state.profile = null;
      resetPanels();
      showPageState(MSG.missingParam, MSG.missingParamHint, false, '回到首页', function () {
        window.location.href = BASE + '/index.html';
      });
      setDocumentTitle('');
      setRobots('noindex');
      return;
    }
    state.profile = null;
    state.target = target;
    state.loadSeq++;
    state.profileSeq++;
    resetPanels();
    showPageState(MSG.loading, '', false);

    var res = await fetchProfile(target);
    if (!res.ok) {
      if (res.status === 404) {
        showPageState(MSG.noPublicProfile, MSG.noPublicProfileHint, false);
      } else {
        showPageState(MSG.loadFailed, res.msg || '', true, '重试', function () { load(); });
      }
      setDocumentTitle('');
      setRobots('noindex');
      return;
    }
    state.profile = res.data;
    renderProfileHead(res.data);
    hidePageState();
    renderTabs();
    renderPanels();
    var want = readTabParam();
    activate(want || (visibleSections()[0] ? visibleSections()[0].id : ''));
  }

  /** 打开某个人的主页（输入框 / 候选列表都走这里） */
  function openTarget(target) {
    if (!target || !target.kind || target.kind === 'none') return Promise.resolve();
    writeTargetToUrl(target);
    return load();
  }

  /** 「查看他人主页」输入框：纯数字 → 按 ID；否则按 slug；支持粘整串 URL */
  function lookupValueToTarget(raw) {
    var v = trimStr(raw);
    if (!v) return { kind: 'none', value: '' };
    if (/[?&](?:u|id|slug)=/.test(v)) {
      try {
        var u = new URL(v, window.location.href);
        var slug = trimStr(u.searchParams.get('u') || u.searchParams.get('slug'));
        var id = trimStr(u.searchParams.get('id'));
        if (slug) return { kind: 'slug', value: slug };
        if (/^\d+$/.test(id)) return { kind: 'id', value: id };
      } catch (e) { /* 不是 URL，按普通输入处理 */ }
    }
    v = v.replace(/^@/, '').replace(/\/+$/, '');
    if (/^\d+$/.test(v)) return { kind: 'id', value: v };
    // 原样返回：**只**由 fetchProfile / URLSearchParams 各编码一次，这里编码会双层
    return { kind: 'slug', value: v };
  }

  function doLookup() {
    var input = byId('uvLookupInput');
    var target = lookupValueToTarget(input ? input.value : '');
    if (target.kind === 'none') {
      var hint = byId('uvLookupHint');
      if (hint) hint.textContent = '填主页地址（如 alice）、用户 ID（如 12），或直接把主页链接粘进来。';
      if (input) input.focus();
      return;
    }
    hideCandidates();
    openTarget(target);
  }

  // ---- 用户名候选（需登录；匿名不发请求，见文件头 §硬性约定）----
  var searchTimer = null;
  var searchSeq = 0;

  function hideCandidates() {
    var box = byId('uvLookupResults');
    if (box) { box.hidden = true; clear(box); }
  }

  function renderCandidates(list, keyword) {
    var box = byId('uvLookupResults');
    if (!box) return;
    clear(box);
    if (!list.length) {
      box.hidden = false;
      box.appendChild(mk('p', 'uv-candidates__empty',
        canCallAuthed() ? '没有匹配「' + keyword + '」的用户名或昵称' : '登录后可按用户名搜索'));
      return;
    }
    list.forEach(function (item) {
      var id = trimStr(item.id);
      if (!id) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'uv-candidate';
      btn.appendChild(mk('span', 'uv-candidate__name', firstText(item.display_name, item.username, '未命名')));
      btn.appendChild(mk('span', 'uv-candidate__user', trimStr(item.username) ? '@' + item.username : ''));
      btn.appendChild(mk('span', 'uv-candidate__id', 'ID ' + id));
      btn.addEventListener('click', function () {
        var input = byId('uvLookupInput');
        if (input) input.value = trimStr(item.username) || id;
        hideCandidates();
        openTarget({ kind: 'id', value: id });
      });
      box.appendChild(btn);
    });
    box.hidden = false;
  }

  async function runUserSearch() {
    var input = byId('uvLookupInput');
    var box = byId('uvLookupResults');
    if (!input) return;
    var keyword = trimStr(input.value).replace(/^@/, '');
    if (!canCallAuthed()) {
      if (box) {
        clear(box);
        var hint = mk('p', 'uv-candidates__empty', '按用户名搜索需要登录；也可以直接输入对方的主页地址或用户 ID。');
        var a = mk('a', 'uv-candidates__login', '去登录');
        a.href = loginHref();
        hint.appendChild(a);
        box.appendChild(hint);
        box.hidden = false;
      }
      return;
    }
    if (keyword.length < 1 || /^\d+$/.test(keyword)) { hideCandidates(); return; }
    var seq = ++searchSeq;
    var list = await searchUsers(keyword);
    if (seq !== searchSeq) return;                 // 已经有更新的输入
    if (trimStr(input.value).replace(/^@/, '') !== keyword) return;
    renderCandidates(list, keyword);
  }

  function bindLookup() {
    var input = byId('uvLookupInput');
    var go = byId('uvLookupGo');
    if (go && !go.dataset.uvBound) {
      go.dataset.uvBound = '1';
      go.addEventListener('click', doLookup);
    }
    if (input && !input.dataset.uvBound) {
      input.dataset.uvBound = '1';
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); doLookup(); }
        else if (ev.key === 'Escape') hideCandidates();
      });
      input.addEventListener('input', function () {
        if (searchTimer) window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(runUserSearch, SEARCH_DEBOUNCE_MS);
      });
    }
    document.addEventListener('click', function (ev) {
      var box = byId('uvLookupResults');
      if (!box || box.hidden) return;
      var t = ev.target;
      if (box.contains(t) || (input && (t === input || box.contains(t)))) return;
      hideCandidates();
    });
  }

  function bindTabsKeyboard() {
    var bar = byId('uvTabs');
    if (!bar || bar.dataset.uvKb) return;
    bar.dataset.uvKb = '1';
    bar.addEventListener('keydown', function (ev) {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(ev.key) < 0) return;
      var list = visibleSections();
      if (!list.length) return;
      var idx = list.findIndex(function (s) { return s.id === state.active; });
      if (idx < 0) idx = 0;
      var next = ev.key === 'ArrowLeft' ? (idx - 1 + list.length) % list.length
        : ev.key === 'ArrowRight' ? (idx + 1) % list.length
          : ev.key === 'Home' ? 0 : list.length - 1;
      ev.preventDefault();
      activate(list[next].id);
      var btn = byId('uv-tab-' + list[next].id);
      if (btn) btn.focus();
    });
  }

  // =========================================
  // §13 装配 + 全局挂载
  // =========================================

  function init() {
    bindLookup();
    bindTabsKeyboard();
    return load();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 浏览器前进/后退（?u= 变了）→ 重新取
  window.addEventListener('popstate', function () { load(); });

  /**
   * 全局挂载（普通 <script>；回归测试可直接驱动）
   *   registerSection(def)  追加 / 覆盖一个内容板块 —— ⭐ 未来的「公开技能 / 公开题目 / …」都走这里
   *   openTarget(target)    换一个人（不刷新页面）
   *   activate(id) / reload(id) / load()
   */
  window.UserView = {
    SECTIONS: SECTIONS,
    registerSection: registerSection,
    load: load,
    openTarget: openTarget,
    activate: activate,
    reload: reloadSection,
    readTarget: readTarget,
    renderTabs: renderTabs,
    renderPanels: renderPanels,
    renderSection: renderSection,
    _internals: {
      api: api,
      fetchProfile: fetchProfile,
      fetchAuthorDocs: fetchAuthorDocs,
      fetchDiscoverOwned: fetchDiscoverOwned,
      fetchDirectoryOwned: fetchDirectoryOwned,
      searchUsers: searchUsers,
      docCard: docCard,
      toolCard: toolCard,
      discoverCard: discoverCard,
      groupCard: groupCard,
      buildCard: buildCard,
      buildChip: buildChip,
      lookupValueToTarget: lookupValueToTarget,
      canCallAuthed: canCallAuthed,
      // 小工具也一并暴露：扩展板块的 card 常常要格式化日期 / 判外链
      formatDay: formatDay,
      formatYearMonth: formatYearMonth,
      safeHref: safeHref,
      firstText: firstText,
      envelope: envelope,
      MSG: MSG,
      SCAN_SIZE: SCAN_SIZE,
      SCAN_MAX_PAGES: SCAN_MAX_PAGES,
      BASE: BASE
    }
  };
})(window, document);
