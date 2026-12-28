/* 自算公式仅管理员可见。默认标记 hidden；角色由 STUDIO_GATE 对账号表核验后得出。
 * 这是静态前端的界面访问控制，不是对公开 JS/数据资源的服务端加密。
 */
(function () {
  'use strict';
  var guard = document.createElement('style');
  guard.id = 'solarAdminOnlyStyle';
  guard.textContent = '[data-admin-only][hidden]{display:none!important}';
  (document.head || document.documentElement).appendChild(guard);
  var ready = Promise.resolve(false);
  var state = false;
  function apply(isAdmin) {
    state = !!isAdmin;
    document.documentElement.setAttribute('data-studio-role', state ? 'admin' : 'user');
    var nodes = document.querySelectorAll('[data-admin-only]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (state) node.hidden = false;
      else {
        node.hidden = true;
        // 普通账号不保留静态公式节点；管理员仍可使用完整还原台账。
        if (node.parentNode) node.parentNode.removeChild(node);
      }
    }
  }
  try {
    var gate = window.STUDIO_GATE;
    ready = gate && gate.ready ? gate.ready.then(function (ok) {
      var role = document.documentElement.getAttribute('data-studio-role');
      var admin = ok === true && role === 'admin';
      apply(admin);
      return admin;
    }).catch(function () { apply(false); return false; }) : Promise.resolve(false);
  } catch (_) { apply(false); }
  window.SOLAR_ADMIN = Object.freeze({
    ready: ready,
    isAdmin: function () { return state; }
  });
})();
