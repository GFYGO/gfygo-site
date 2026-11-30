/**
 * dashboard.permission.js
 * 权限解析器（前端版）
 * 对应后端 utils/permission.py 中的解析函数
 * Phase 2: 改为 ES Module
 *
 * ⚠️ 等级命名（UNTRUSTED.md C2）：本文件**不再自带一份等级名**。
 *   此前它用的是 `{2:'认证用户', 3:'高级用户', 4:'管理员'}`，与全站权威命名
 *   （`一级/二级/三级管理员`）不一致 —— 同一个身份在侧边栏显示「一级管理员」、
 *   在权限编辑器里显示「认证用户」。
 *   现在直接复用 `dashboard.auth.js` 导出的 `ROLE_NAMES`（它已对齐全站命名，
 *   与主站 `js/index.js::ROLE_NAMES` 逐字一致），避免**第三份**同名映射。
 */
import { ROLE_NAMES } from './dashboard.auth.js?v=20261130b';

function parseScope(scopeId) {
    if (!scopeId) return { type: null, id: null };
    const sid = String(scopeId).trim().toLowerCase();
    if (sid === 'default' || sid === 'level') return { type: 'level', id: null };
    if (/^\d+$/.test(sid)) return { type: 'user', id: parseInt(sid, 10) };
    if (/^[a-z]{3}$/.test(sid)) return { type: 'group', id: sid };
    return { type: null, id: null };
}

/**
 * 解析 5 字段规则字符串（可含 * 通配）
 * 格式：<对象id>.<级别>.<类别>.<权限>.<状态>；类别可含点（如 doc.private）
 * 返回 { target, level, category, action, state } 或 null
 */
function parseFullPermissionId(permId) {
    if (!permId) return null;
    const parts = String(permId).trim().split('.');
    if (parts.length < 5) return null;
    const target = parts[0];
    const level = parts[1];
    const action = parts[parts.length - 2];
    const state = parts[parts.length - 1];
    const category = parts.slice(2, parts.length - 2).join('.');

    if (state !== 'allow' && state !== 'deny' && state !== '*') return null;
    if (level !== '*' && (!/^\d$/.test(level) || level < 1 || level > 5)) return null;

    return {
        target: target || '*',
        level,
        category: category || '*',
        action: action || '*',
        state,
        rule: [target || '*', level, category || '*', action || '*', state].join('.'),
    };
}

function resolveScopeDisplay(type, id) {
    if (type === 'level') {
        // 等级名取自权威映射（dashboard.auth.js::ROLE_NAMES，与主站逐字一致）。
        // 未知等级回退到 `等级 N`，与原先行为一致。
        return ROLE_NAMES[id] || `等级 ${id}`;
    }
    if (type === 'user') return `用户 #${id}`;
    if (type === 'group') return `组 ${id.toUpperCase()}`;
    return '未知';
}

function resolveNodeName(nodeCode) {
    const nodeMap = {
        'admin.notify.view': '查看通知', 'admin.notify.create': '创建通知',
        'admin.notify.edit': '编辑通知', 'admin.notify.delete': '删除通知',
        'admin.user.view': '查看用户', 'admin.user.edit': '编辑用户',
        'admin.user.delete': '删除用户',
        'admin.doc.view': '查看文档', 'admin.doc.delete': '删除文档',
        'admin.invite.view': '查看邀请码', 'admin.invite.create': '创建邀请码',
        'admin.invite.manage': '管理邀请码',
        'admin.system.config': '系统配置',
        'admin.permission.view': '查看权限', 'admin.permission.assign': '分配权限',
        'admin.menu.view': '查看页面', 'admin.menu.edit': '编辑页面', 'admin.menu.manage': '管理页面',
        'admin.stats.view': '查看统计',
        'doc.public.view': '查看公共文档', 'doc.public.create': '创建公共文档',
        'doc.public.edit': '编辑公共文档', 'doc.public.delete': '删除公共文档',
        'doc.public.show': '在目录中显示公共文档',
        'doc.private.view': '查看私有文档', 'doc.private.create': '创建私有文档',
        'doc.private.edit': '编辑私有文档', 'doc.private.delete': '删除私有文档',
        'doc.private.show': '在目录中显示私有文档',
        'doc.group.show': '在目录中显示组文档',
    };
    return nodeMap[nodeCode] || nodeCode;
}

// ===== ES Module exports =====
const DashboardPermission = { parseScope, parseFullPermissionId, resolveScopeDisplay, resolveNodeName };
export default DashboardPermission;
export { parseScope, parseFullPermissionId, resolveScopeDisplay, resolveNodeName, DashboardPermission };

// ===== 兼容层 =====
window.DashboardPermission = DashboardPermission;