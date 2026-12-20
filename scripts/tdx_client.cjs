/**
 * tdx-client.cjs — 常驻 MCP 客户端（连接池 + 互斥锁 + 会话自愈）
 *
 * 设计要点：
 *   1. 全局单例：整个 DSH 进程共用一条 MCP 会话，避免每次工具调用重新握手。
 *      实测：复用 session ~170ms/次，每次 spawn 新进程 ~564ms/次。
 *   2. 互斥锁：重握手期间其他调用排队等待，防止拿到失效 sid。
 *   3. 会话自愈：检测 404 / 400 / -32000，重新 initialize 并重放。
 *   4. 懒初始化：首次调用才握手，避免插件加载时就发网络请求。
 *
 * 与 scripts/tdx_fetch.cjs 的关系：
 *   那个文件保留为独立 CLI（fetch_and_run.py 还在用），本文件是插件专用的常驻版本。
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ENDPOINT = 'https://txmcp.tdx.com.cn:3001/txmcp';
const PROTOCOL = '2024-11-05';

// ---------- 凭据 ----------

/**
 * 读取 Authorization。优先级：
 *   1. TDX_MCP_TOKEN 环境变量（发布版唯一方式）
 *   2. WorkBuddy 加密存储（本机开发期回退，需 TDX_CONNECTOR_UID）
 */
function readAuth() {
  const raw = process.env.TDX_MCP_TOKEN;
  if (raw && raw.trim()) {
    const t = raw.trim();
    return /^Bearer\s/i.test(t) ? t : `Bearer ${t}`;
  }

  const uid = process.env.TDX_CONNECTOR_UID;
  if (!uid) {
    const err = new Error('未配置 TDX_MCP_TOKEN');
    err.code = 'NO_TOKEN';
    throw err;
  }

  const dir = path.join(os.homedir(), '.workbuddy', 'connectors', uid);
  const states = JSON.parse(fs.readFileSync(path.join(dir, 'connector-states.json'), 'utf8'));
  const master = fs.readFileSync(path.join(dir, '.master.key'));
  const key = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.concat([master, Buffer.from(uid, 'utf8')]),
      Buffer.from(states.encryption.salt, 'base64'),
      Buffer.from('workbuddy-oauth-credentials-v1'),
      32,
    ),
  );
  const env = states.headerOverrides['tdx-connector'].Authorization;
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
  d.setAAD(Buffer.from(`${uid}|connector-states:headerOverrides:tdx-connector|Authorization`));
  d.setAuthTag(Buffer.from(env.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(env.ct, 'base64')), d.final()]).toString('utf8');
}

// ---------- 响应解析 ----------

/** 响应可能是 SSE（data: {...}）或裸 JSON，两种都吃。 */
function parseBody(text) {
  for (const line of text.split('\n')) {
    if (line.startsWith('data: ')) {
      try {
        return JSON.parse(line.slice(6));
      } catch {
        /* 可能是分片，继续找 */
      }
    }
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 从工具结果里取出人类可读文本。 */
function extractText(json) {
  const content = (json && json.result && json.result.content) || [];
  return content.map((c) => (typeof c.text === 'string' ? c.text : JSON.stringify(c))).join('\n');
}

/** 去掉 tdx 附加的候选元数据尾巴。 */
function stripTail(text) {
  const marker = '[MCP App候选元数据]';
  const i = text.indexOf(marker);
  return (i >= 0 ? text.slice(0, i) : text).trim();
}

/**
 * 精简 wenda_* 系列返回。
 *
 * 这批工具返回一个 JSON 信封，里面除数据外还有 request_url、elapsed_ms、
 * tool_name 等元数据。它们对模型判断没有价值，却要按 token 付费。
 * 这里只保留 data 主体，并把二维表还原成 markdown 表格。
 *
 * tdx_* 系列返回的已是排版好的文本，原样返回。
 */
function tidy(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return text;

  let env;
  try {
    env = JSON.parse(trimmed);
  } catch {
    return text; // 不是合法 JSON，原样返回
  }
  if (!env || !Array.isArray(env.data)) return text;

  const rows = env.data;
  if (rows.length === 0) return '（无记录）';

  // 第一行是表头，其余是数据
  const header = Array.isArray(rows[0]) ? rows[0] : null;
  const body = header ? rows.slice(1) : rows;

  if (header) {
    const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const line = (cells) => `| ${cells.map(esc).join(' | ')} |`;
    const sep = `|${header.map(() => '---').join('|')}|`;
    return [line(header), sep, ...body.map((r) => (Array.isArray(r) ? line(r) : line([r])))].join('\n');
  }
  return body.map((r) => (Array.isArray(r) ? r.join(' | ') : String(r))).join('\n');
}

/** 组装最终给模型的文本：去尾巴 → 精简 wenda → 截断。 */
const MAX_CHARS = 24_000;

function shape(json, hint) {
  let text = tidy(stripTail(extractText(json)));
  if (text.length <= MAX_CHARS) return text;
  return (
    text.slice(0, MAX_CHARS) +
    `\n\n[已截断] 原始 ${text.length.toLocaleString()} 字符，仅显示前 ${MAX_CHARS.toLocaleString()}。\n` +
    `建议：${hint || '缩小查询范围（指定代码 / 日期区间 / 分页）后重试。'}`
  );
}

// ---------- 错误分类 ----------

function classifyError(status, json, raw) {
  const msg = JSON.stringify(json || raw || '').slice(0, 400);
  if (status === 401 || /quota is below|leftValue/.test(msg)) {
    const m = /"leftValue":\s*(-?\d+)/.exec(msg);
    const e = new Error(
      `通达信 MCP 配额不足${m ? `（剩余 ${m[1]}）` : ''}。到 https://vip.tdx.com.cn 充值后即可恢复。`,
    );
    e.code = 'QUOTA_EXHAUSTED';
    return e;
  }
  if (json && json.error && json.error.code === -32000) {
    const e = new Error('MCP 会话失效且自动重建失败。');
    e.code = 'SESSION_EXPIRED';
    return e;
  }
  const e = new Error(`服务端返回 HTTP ${status}: ${msg}`);
  e.code = 'FETCH_FAILED';
  return e;
}

// ---------- 客户端 ----------

class TdxClient {
  constructor(auth, { endpoint = ENDPOINT } = {}) {
    this.auth = auth;
    this.endpoint = endpoint;
    this.sid = null;
    this.reinitCount = 0;
    this.handshakes = 0;
    /** 正在进行的握手；并发调用共享它，避免重复握手互相踢掉 session。 */
    this._pending = null;
    /**
     * JSON-RPC 请求 id 必须单调递增。
     * 用固定 id 时，并发请求会因 id 重复而永远等不到响应（实测卡死）。
     */
    this._rpcId = 0;
    /** 每次成功 initialize 自增；用来判断「这一轮是不是真的换到了新会话」。 */
    this._seq = 0;
  }

  get headers() {
    const h = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: this.auth,
    };
    if (this.sid) h['Mcp-Session-Id'] = this.sid;
    return h;
  }

  /**
   * 发一条 JSON-RPC 请求。
   *
   * @param {string} method
   * @param {object} params
   * @param {{withId?: boolean, sid?: string|null}} [opts]
   *   sid 显式传 null 表示本次请求不带 Mcp-Session-Id（握手用）；不传则用当前会话。
   */
  async _post(method, params, opts = {}) {
    const { withId = true, sid } = opts;
    const body = { jsonrpc: '2.0', method, params };
    // 每条请求独立 id：并发时重复 id 会让服务端无法匹配响应，导致挂起。
    if (withId) body.id = ++this._rpcId;

    const headers = { ...this.headers };
    const useSid = sid === undefined ? this.sid : sid;
    if (useSid) headers['Mcp-Session-Id'] = useSid;
    else delete headers['Mcp-Session-Id'];

    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const newSid = res.headers.get('mcp-session-id');
    // 只采信成功响应的会话 id：错误响应里可能带着失效的残留值，
    // 无条件覆盖会把刚建好的新会话又改回死 sid（实测并发下必现）。
    if (newSid && res.status === 200) this.sid = newSid;
    const text = await res.text();
    return { status: res.status, json: parseBody(text), raw: text };
  }

  /**
   * 建新会话。并发调用共享同一次握手。
   *
   * @param {boolean} [force] 为 true 时无视正在进行的握手，强制新建一条。
   *   重放前必须强制：否则可能直接拿到一条「已经 resolve、sid 没变」的握手，
   *   等于什么都没重建。
   */
  async handshake(force = false) {
    // 非强制且已有握手在跑：直接等它，绝不另起一个。
    if (!force && this._pending) return this._pending;

    const run = async () => {
      // 握手请求显式不带 sid，不去改动 this.sid —— 免得打空并发中的其他调用。
      const r = await this._post(
        'initialize',
        {
          protocolVersion: PROTOCOL,
          capabilities: {},
          clientInfo: { name: 'dsh-tdx-tools', version: '0.3.1' },
        },
        { sid: null },
      );
      if (r.status !== 200 || !this.sid) {
        throw classifyError(r.status, r.json, r.raw);
      }
      // 通知必须落在刚建的这条会话上，不能被并发握手改写的 this.sid 带偏。
      const fresh = this.sid;
      await this._post('notifications/initialized', {}, { withId: false, sid: fresh });
      this.handshakes += 1;
      this._seq += 1;
      return fresh;
    };

    // 注意：先赋 _pending 再 await，且 finally 里只在「仍是我自己」时才清空，
    // 否则会把后来者刚建立的新握手引用清掉。
    const p = run();
    this._pending = p;
    try {
      return await p;
    } finally {
      if (this._pending === p) this._pending = null;
    }
  }

  /**
   * 调用工具；会话失效则重建并重放，最多 3 轮。
   *
   * 旧实现只重放一次，且用「sid 有没有变」来判断重建是否成功 —— 并发下会拿到
   * 一条已 resolve 的握手（sid 没变），于是把一个本可以重放的请求直接判成
   * SESSION_EXPIRED。改成有界重试：只要还是会话类错误就换新会话再来一次，
   * 连续失败才真正报错。
   */
  async callTool(name, args) {
    const MAX_ATTEMPTS = 3;
    let last = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (attempt === 0) {
        if (!this.sid) await this.handshake();
      } else {
        // 先等共享握手（并发下只握一次）；只有当它是一条早就 resolve、
        // 并没有真正换到新会话的旧握手时，才强制新建一条。
        const seqBefore = this._seq;
        await this.handshake();
        if (this._seq === seqBefore) await this.handshake(true);
      }

      const r = await this._post('tools/call', { name, arguments: args });

      // 工具级错误：HTTP 200 但 result.isError=true。
      // 这类响应里的文本是错误说明，不是行情数据，必须当失败抛出去。
      if (r.status === 200 && r.json && r.json.result && r.json.result.isError === true) {
        const e = new Error(extractText(r.json).slice(0, 400) || '工具执行失败');
        e.code = 'TOOL_ERROR';
        throw e;
      }

      if (r.status === 200 && !(r.json && r.json.error)) return r.json;

      last = r;
      const expired =
        r.status === 404 ||
        r.status === 400 ||
        (r.json && r.json.error && r.json.error.code === -32000);
      if (!expired) throw classifyError(r.status, r.json, r.raw);
      this.reinitCount += 1;
    }

    throw classifyError(last.status, last.json, last.raw);
  }

  /** 主动结束会话（DSH 关闭时调用）。 */
  async close() {
    if (!this.sid) return;
    try {
      await fetch(this.endpoint, { method: 'DELETE', headers: this.headers, body: '' });
    } catch {
      /* best effort */
    }
    this.sid = null;
  }
}

// ---------- 全局单例 ----------

let singleton = null;

/**
 * 取得共享客户端。首次调用才握手（懒初始化）。
 * 凭证错误会立即抛出，不会静默降级。
 */
async function getClient() {
  if (!singleton) {
    const auth = readAuth();
    singleton = new TdxClient(auth);
  }
  if (!singleton.sid) await singleton.handshake();
  return singleton;
}

/** 观测用：当前会话统计。 */
function stats() {
  if (!singleton) return { ready: false, handshakes: 0, reinitCount: 0 };
  return {
    ready: Boolean(singleton.sid),
    handshakes: singleton.handshakes,
    reinitCount: singleton.reinitCount,
  };
}

async function closeClient() {
  if (!singleton) return;
  const c = singleton;
  singleton = null;
  await c.close();
}

module.exports = {
  TdxClient,
  getClient,
  closeClient,
  stats,
  readAuth,
  parseBody,
  extractText,
  stripTail,
  tidy,
  shape,
  classifyError,
  MAX_CHARS,
  ENDPOINT,
};
