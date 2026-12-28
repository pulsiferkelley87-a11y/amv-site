/* 小太阳研究台 · 共享账号门禁
 * 复用站点根目录的 auth.js、accounts.json 与 amv_session_v1 会话。
 * 未通过会话校验前保持正文不可见；校验失败一律回到受控登录入口。
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var LOGIN_PAGE = 'studio-login.html';
  var SESSION_KEY = 'amv_session_v1';
  var file = location.pathname.split('/').pop() || 'amv.html';
  var returnTo = file + location.search + location.hash;
  var initial = root.getAttribute('data-studio-access') || 'checking';
  root.setAttribute('data-studio-access', 'checking');

  function loginUrl(reason) {
    return LOGIN_PAGE + '?next=' + encodeURIComponent(returnTo)
      + (reason ? '&reason=' + encodeURIComponent(reason) : '');
  }

  function toLogin(reason) {
    location.replace(loginUrl(reason));
  }

  function clearSession() {
    if (window.AUTH && typeof window.AUTH.clearSession === 'function') window.AUTH.clearSession();
  }

  function logout() {
    clearSession();
    location.replace(loginUrl('signedout'));
  }

  function addStyle() {
    if (document.getElementById('studioAuthGateStyle')) return;
    var style = document.createElement('style');
    style.id = 'studioAuthGateStyle';
    style.textContent = [
      '#studioAuthChip{position:fixed;right:14px;bottom:14px;z-index:9998;display:flex;align-items:center;gap:9px;',
      'max-width:calc(100vw - 24px);padding:7px 9px 7px 11px;border:1px solid rgba(210,183,128,.28);border-radius:999px;',
      'background:rgba(12,19,27,.9);color:#cdd8e3;box-shadow:0 8px 24px rgba(0,0,0,.32);backdrop-filter:blur(8px);',
      'font:500 12px/1.4 var(--sans,"Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif);letter-spacing:.01em}',
      '#studioAuthChip .studio-auth-dot{width:7px;height:7px;border-radius:50%;background:#63c8ac;box-shadow:0 0 0 3px rgba(99,200,172,.12);flex:none}',
      '#studioAuthChip .studio-auth-user{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:12rem}',
      '#studioAuthChip .studio-auth-logout{appearance:none;border:1px solid rgba(210,183,128,.3);border-radius:999px;background:rgba(239,185,92,.09);',
      'color:#efc879;padding:3px 9px;cursor:pointer;font:inherit;white-space:nowrap}',
      '#studioAuthChip .studio-auth-logout:hover{background:rgba(239,185,92,.17);border-color:rgba(239,185,92,.55)}',
      '#studioAuthChip .studio-auth-logout:focus-visible{outline:2px solid #efc879;outline-offset:2px}',
      '@media(max-width:430px){#studioAuthChip{right:10px;bottom:10px;gap:7px;font-size:11px}#studioAuthChip .studio-auth-user{max-width:9rem}}'
    ].join('');
    (document.head || root).appendChild(style);
  }

  function mountChip(session) {
    if (!document.body || document.getElementById('studioAuthChip')) return;
    addStyle();
    var chip = document.createElement('aside');
    chip.id = 'studioAuthChip';
    chip.setAttribute('aria-label', '当前登录账号');
    var dot = document.createElement('i');
    dot.className = 'studio-auth-dot';
    dot.setAttribute('aria-hidden', 'true');
    var user = document.createElement('span');
    user.className = 'studio-auth-user';
    user.textContent = String(session.u) + (session.r === 'admin' ? ' · 管理员' : '');
    user.title = '已登录：' + String(session.u);
    var out = document.createElement('button');
    out.type = 'button';
    out.className = 'studio-auth-logout';
    out.textContent = '退出登录';
    out.addEventListener('click', logout);
    chip.appendChild(dot);
    chip.appendChild(user);
    chip.appendChild(out);
    document.body.appendChild(chip);
  }

  function grant(session) {
    root.setAttribute('data-studio-access', 'granted');
    var ready = function () { mountChip(session); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
    else ready();
    try {
      document.dispatchEvent(new CustomEvent('studio:access-granted', { detail: { user: { u: session.u, r: session.r || 'user' } } }));
    } catch (_) {}
  }

  async function verify() {
    if (!window.AUTH || typeof window.AUTH.session !== 'function' || typeof window.AUTH.isValid !== 'function') {
      root.setAttribute('data-studio-access', 'checking');
      toLogin('unavailable');
      return false;
    }
    var session;
    try { session = window.AUTH.session(); } catch (_) { session = null; }
    if (!session || !session.u || !session.x || session.x <= Date.now()) {
      clearSession();
      toLogin(session ? 'expired' : 'login');
      return false;
    }
    try {
      var accounts = await window.AUTH.loadAccounts(true);
      var canonical = typeof window.AUTH.resolveSession === 'function'
        ? await window.AUTH.resolveSession(session, accounts) : null;
      var valid = canonical ? true : await window.AUTH.isValid(session, accounts);
      if (!valid) {
        clearSession();
        toLogin('invalid');
        return false;
      }
      // 一切权限显示都使用经账号表核验的 canonical 角色，而非可编辑的票据字段。
      session = canonical || Object.assign({}, session, { r: 'user' });
      root.setAttribute('data-studio-role', session.r === 'admin' ? 'admin' : 'user');
      if (root.getAttribute('data-studio-access') !== 'granted') grant(session);
      else mountChip(session);
      return true;
    } catch (_) {
      root.setAttribute('data-studio-access', 'checking');
      toLogin('unavailable');
      return false;
    }
  }

  window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
      root.setAttribute('data-studio-access', 'checking');
      verify();
    }
  });
  window.addEventListener('storage', function (event) {
    if (event.key === SESSION_KEY && !event.newValue) logout();
  });

  var ready = verify();
  window.STUDIO_GATE = Object.freeze({ verify: verify, logout: logout, loginUrl: loginUrl, ready: ready });
})();
