/**
 * Cloudflare Worker：定投页面的行情代理
 *
 * 作用：由 Cloudflare 的服务器去拉腾讯/东财/同花顺，再把 JSON 返回给浏览器，
 *      绕开浏览器的跨域限制（CORS / Referer），手机上也能用。
 *
 * 部署（不用命令行，5 分钟）：
 *   1. 打开 https://dash.cloudflare.com/ → Workers & Pages → Create → Worker
 *   2. 把本文件内容整个粘进去，Deploy
 *   3. 记下地址，例如 https://dca-quote.你的账号.workers.dev
 *   4. 页面上 设置 → 行情代理地址 填：
 *        https://dca-quote.你的账号.workers.dev/quote
 *      点「保存代理」，再刷新即可
 *
 * 接口：GET /quote?code=931139  →  {price, prev, pct, date, src}
 */

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36";

const HELP_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>行情代理 · 自检</title>
<style>body{background:#0f172a;color:#e2e8f0;font:15px/1.6 -apple-system,"PingFang SC",sans-serif;padding:20px;max-width:640px;margin:0 auto}
code{background:#1e293b;padding:2px 6px;border-radius:4px;font-size:13px}
pre{background:#0b1220;border:1px solid #334155;border-radius:8px;padding:12px;overflow:auto;font-size:13px;white-space:pre-wrap}
.ok{color:#22c55e}.bad{color:#ef4444}</style></head><body>
<h2>这是「行情代理接口」，不是网页</h2>
<p>它的作用是替浏览器去拉行情。请把下面这个地址填到定投页面的
<b>设置 → 行情代理地址</b>：</p>
<pre id="fill">加载中…</pre>
<p><button onclick="t()" style="padding:8px 14px;border-radius:8px;border:1px solid #334155;background:#243044;color:#e2e8f0">测一下</button></p>
<pre id="out">测试中…</pre>
<script>
document.getElementById('fill').textContent = location.origin + '/quote';
async function t(){
  const o=document.getElementById('out'); o.textContent='请求中…';
  try{
    const r=await fetch('/quote?code=931139'); const j=await r.json();
    o.innerHTML = (j.price ? '<span class="ok">✅ 接口正常</span>\\n' : '<span class="bad">❌ 返回异常</span>\\n')
      + JSON.stringify(j,null,2);
  }catch(e){ o.innerHTML='<span class="bad">❌ '+e.message+'</span>'; }
}
t();
</script></body></html>`;

/* 给上游 URL 加一个每次都不同的参数：防止 Cloudflare 边缘 / 上游 CDN 把行情缓存住
   （之前 H11136 就是这样被冻在 11:29 的价，页面显示 4.28%，直连却是 4.23%） */
function bust(url) {
  return url + (url.includes("?") ? "&" : "?") + "_=" + Date.now() + Math.floor(Math.random() * 1000);
}

/* 每个上游都限时：CF 出口连雪球会挂住，不限时整个 /quote 能拖到 85 秒 */
async function fetchText(url, referer, extra, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms || 4500);
  try {
    const r = await fetch(bust(url), {
      headers: {
        "User-Agent": UA,
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...(referer ? { Referer: referer } : {}),
        ...(extra || {}),
      },
      signal: ctl.signal,
      cf: { cacheTtl: 0, cacheEverything: false },
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r;
  } catch (e) {
    throw new Error(e && e.name === "AbortError" ? "超时" : e.message || String(e));
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 雪球（中证 93xxxx / 华证 Hxxxx / 恒生 / 美股都在这里） ---------- */
let XQ_COOKIE = "";
const HS_MAP = { HS2083: "HKHSTECH", HSIII: "HKHSIII", HSI: "HKHSI",
                 HSTECH: "HKHSTECH", HSCEI: "HKHSCEI", HSTI: "HKHSTECH" };

function xqSymbol(code) {
  const c = code.toUpperCase();
  if (HS_MAP[c]) return HS_MAP[c];
  if (/^\d{6}$/.test(c)) {
    if (/^(93|95)/.test(c) || c.startsWith("005")) return "CSI" + c;
    return (c[0] === "0" || c[0] === "5" ? "SH" : "SZ") + c;
  }
  if (/^H\d{5}$/.test(c)) return "CSI" + c;
  if (/^[A-Z]{1,6}$/.test(c)) return c;
  return null;
}

/* 雪球 cookie：拿不到就记冷却，5 分钟内不再尝试。
   否则每个代码都要白等 1–3 秒去连 xueqiu.com，把整个 /quote 拖到 5–10 秒，
   前端超时后全变成「无行情」。 */
let XQ_COOKIE_DEAD = 0;
async function xqCookie() {
  if (XQ_COOKIE) return XQ_COOKIE;
  if (XQ_COOKIE_DEAD > Date.now()) return "";        // 冷却中，直接放弃雪球
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    try {
      const r = await fetch("https://xueqiu.com/", {
        headers: {
          "User-Agent": UA,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "zh-CN,zh;q=0.9",
          "Referer": "https://xueqiu.com/",
        },
        signal: ctl.signal,
        cf: { cacheTtl: 0 },
      });
      const list = typeof r.headers.getSetCookie === "function"
        ? r.headers.getSetCookie()
        : [r.headers.get("set-cookie") || ""];
      XQ_COOKIE = list.map((c) => String(c).split(";")[0]).filter(Boolean).join("; ");
    } finally { clearTimeout(timer); }
  } catch (e) { /* 忽略 */ }
  if (!XQ_COOKIE) XQ_COOKIE_DEAD = Date.now() + 5 * 60 * 1000;
  return XQ_COOKIE;
}

async function xq(code) {
  const sym = xqSymbol(code);
  if (!sym) return null;
  const cookie = await xqCookie();
  if (!cookie) throw new Error("雪球 cookie 拿不到");
  const r = await fetchText(
    `https://stock.xueqiu.com/v5/stock/quote.json?symbol=${sym}&extend=detail`,
    "https://xueqiu.com/",
    { Cookie: cookie, Accept: "application/json" },
    4000
  );
  const q = ((await r.json()).data || {}).quote || {};
  if (!q.current) return null;
  const ts = q.timestamp ? Math.floor(q.timestamp / 1000) : 0;
  let date = "";
  if (ts) {
    const d = new Date(ts * 1000 + 8 * 3600 * 1000);   // 北京时间
    date = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  return { price: +q.current, prev: 0, pct: +(q.percent || 0), date, ts, src: "雪球" };
}

/* 腾讯：v_sh000300="51~名称~代码~现价~昨收~..." */
async function tx(code) {
  const r = await fetchText("https://qt.gtimg.cn/q=" + code);
  const buf = await r.arrayBuffer();
  const txt = new TextDecoder("gbk").decode(buf);
  const m = txt.match(/="([^"]*)"/);
  if (!m) return null;
  const f = m[1].split("~");
  const price = +f[3], prev = +f[4];
  if (!(price > 0) || !(prev > 0)) return null;
  return { price, prev, pct: (price / prev - 1) * 100, date: (f[30] || "").slice(0, 8),
           ts: tsOf(f[30]), src: "腾讯" };
}

/* 20261105122900 → epoch 秒 */
function tsOf(s) {
  const t = String(s || "");
  if (t.length < 14) return 0;
  const ms = Date.parse(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}+08:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

/* 东财 ulist：中证 93xxxx / 华证 Hxxxx 走市场号 2，国证 98xxxx 走 0.
   镜像「短期内别再试」的时间要短：东财经常是一次慢/一次通，
   之前设 10 分钟，三个镜像被打进黑名单后整个 /quote 只能 404。 */
const EM_DEAD = {};
const EM_DEAD_MS = 45 * 1000;          // 45 秒后重新尝试该镜像
function emDead(h) { return EM_DEAD[h] && EM_DEAD[h] > Date.now(); }
function emMarkDead(h) { EM_DEAD[h] = Date.now() + EM_DEAD_MS; }
function emRevive(h) { delete EM_DEAD[h]; }

/* 秒级/毫秒级 epoch → YYYYMMDD（北京时间）。
 * ★ 东财的 f86 / f124 都是**秒级时间戳**，不是 "20261208" 这种日期串。
 *   直接 String(...).replace(/\D/g,"").slice(0,8) 会把 epoch 前 8 位
 *   当成日期，得到 "17967185" → 页面显示 1796-71-85。
 */
function tsToYmd(sec) {
  const n = +sec;
  if (!n || !isFinite(n)) return "";
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms + 8 * 3600 * 1000);       // 转成北京时间再看
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${dd}`;
}

async function em(secid, force) {
  const hosts = ["push2.eastmoney.com", "82.push2.eastmoney.com", "push2delay.eastmoney.com"];
  let lastErr = null;
  for (const h of hosts) {
    if (!force && emDead(h)) { lastErr = h + " 冷却中"; continue; }
    try {
      const r = await fetchText(
        `https://${h}/api/qt/ulist.np/get?secids=${secid}&fields=f2,f3,f12,f13,f14,f18,f124&fltt=2&invt=2`,
        "https://quote.eastmoney.com/",
        null,
        6000
      );
      const js = await r.json();
      const it = ((js.data || {}).diff || [])[0];
      if (!it || !(it.f2 > 0)) { lastErr = h + " 无数据"; continue; }
      emRevive(h);                    // 成功一次就解除该镜像的冷却
      // ★ f124 是「该行情的时间戳」（秒级 epoch）。
      //   以前 date 硬编码成 ""，页面判断「不是当天」就把数据丢掉了
      //   → 980138 明明取到了价格，却还是显示「待填」。
      const tsSec = it.f124 ? +it.f124 : 0;
      return {
        price: +it.f2, prev: +(it.f18 || 0), pct: +(it.f3 || 0),
        date: tsToYmd(tsSec),         // 从时间戳推出 YYYYMMDD
        ts: tsSec > 1e12 ? Math.floor(tsSec / 1000) : tsSec,
        src: h === "push2delay.eastmoney.com" ? "东财(延迟)" : "东财",
      };
    } catch (e) {
      lastErr = h + " " + e.message;
      if (!force) emMarkDead(h);      // force 模式不记黑名单
    }
  }
  if (lastErr) throw new Error(lastErr);
  return null;
}

/* 同花顺 JSONP：quotebridge_v6_line_<prefix>_<code>_01_today({...}) */
async function ths(code) {
  for (const pre of ["zs", "bk"]) {
    try {
      const t = await (await fetchText(`https://d.10jqka.com.cn/v6/line/${pre}_${code}/01/today.js`,
        "https://q.10jqka.com.cn/", null, 3000)).text();
      const m = t.match(/\((\{.*\})\)/s);
      if (!m) continue;
      const node = JSON.parse(m[1])[`${pre}_${code}`];
      if (!node) continue;
      const price = +node["11"], day = String(node["1"] || "");
      if (!(price > 0)) continue;

      const t2 = await (await fetchText(`https://d.10jqka.com.cn/v6/line/${pre}_${code}/01/last.js`,
        "https://q.10jqka.com.cn/", null, 3000)).text();
      const m2 = t2.match(/\((\{.*\})\)/s);
      if (!m2) continue;
      const rows = String(JSON.parse(m2[1]).data || "").split(";");
      let prev = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        const f = rows[i].split(",");
        if (f.length >= 5 && f[0] < day) { prev = +f[4]; break; }
      }
      if (!(prev > 0)) continue;
      return { price, prev, pct: (price / prev - 1) * 100, date: day, src: "同花顺" };
    } catch (e) {
      /* 换前缀 */
    }
  }
  return null;
}

/* 东财单只接口 stock/get —— 中证/华证系列的**实时**行情（Worker 里用）
 *
 * ★ 为什么用这个而不是 ulist：
 *     ulist（批量）被东财限流得很凶（RemoteDisconnected），
 *     但 **stock/get（单只）经常能过** —— 实测 931139/930598/931071
 *     都能拿到 f43(最新价) / f60(昨收) / f170(涨跌幅)。
 *   Worker 的出口 IP 和你的本地 IP 不同，因此在这里请求成功率更高。
 *
 * ★ 为什么不用中证官网：
 *     中证官网 index-perf 是**日线收盘接口**，当天数据要 15:00 之后才有。
 *     用它算盘中涨跌 = 拿昨天的数据当今天 → 定投金额会算错（实际踩过）。
 *     csindex() 已删除，不要再加回来。
 *
 * 字段：f43=最新价 f58=名称 f60=昨收 f169=涨跌额 f170=涨跌幅 f86=时间戳(秒)
 *
 * ★ f86 是**秒级 epoch**，不是日期字符串！
 *   直接 replace(/\D/g,"") 会得到 "17967185" 这种 8 位假日期
 *   → 页面显示 1796-71-85。必须转成 YYYYMMDD。
 *
 * ★★ 实测东财单只接口「时快时慢」，同一个代码：
 *      980138 第 1 次 6.9 秒成功 / 第 2 次 53 秒超时 / 第 3 次 26 秒成功
 *   所以这里做 **2 轮 × 3 镜像 = 最多 6 次尝试**，
 *   单次 5 秒超时。总预算约 30 秒，成功一次就返回。
 *   （页面等 30~40 秒，太短会误判为失败。）
 */
async function emSingle(secid) {
  const hosts = ["push2.eastmoney.com", "82.push2.eastmoney.com",
                 "push2delay.eastmoney.com"];
  // 两轮：第一轮按顺序试三个镜像；都失败再来一轮（东财经常"抖一下就好"）
  for (let round = 0; round < 2; round++) {
    for (const h of hosts) {
      try {
        const url = `https://${h}/api/qt/stock/get?secid=${secid}`
          + `&fields=f43,f57,f58,f60,f169,f170,f86&fltt=2&invt=2`;
        const txt = await (await fetchText(url, "https://quote.eastmoney.com/", null, 5000)).text();
        const j = JSON.parse(txt.replace(/^[^(]*\(/, "").replace(/\)\s*;?\s*$/, ""));
        const d = (j && j.data) || null;
        if (!d) continue;
        const price = +d.f43;
        const prev = +d.f60;
        if (!(price > 0)) continue;
        // 涨跌幅：优先用字段，没有就用 price/prev 算
        let pct = d.f170 == null ? null : +d.f170;
        let p = prev;
        if (pct == null || !isFinite(pct)) {
          if (!(prev > 0)) continue;
          pct = (price / prev - 1) * 100;
        } else if (!(p > 0)) {
          p = price / (1 + pct / 100);          // 反推，保证 (price/prev-1) 一致
        }
        if (!(p > 0) || !isFinite(pct)) continue;
        // f86 是秒级 epoch，同时给两个字段：
        //   date = YYYYMMDD（页面判断"是不是当天"用）
        //   ts   = 秒级时间戳（页面判断"是不是缓存旧价"用，没有它只能显示
        //          「无源时间戳」警告）
        const tsSec = +d.f86 || 0;
        return {
          price,
          prev: p,
          pct,
          date: tsToYmd(tsSec),
          ts: tsSec > 1e12 ? Math.floor(tsSec / 1000) : tsSec,
          src: round === 0 ? "东财单只" : "东财单只(重试)",
          name: d.f58 || "",
        };
      } catch (e) {
        /* 换镜像 / 换轮次 */
      }
    }
  }
  return null;
}

async function resolve(code) {
  const c = String(code || "").trim().toUpperCase();
  const tries = [];
  const csi = /^\d{6}$/.test(c) && (/^(93|95)/.test(c) || c.startsWith("005"));
  const huazheng = /^H\d{5}$/.test(c);
  const dig6 = /^\d{6}$/.test(c);

  if (/^\d{6}$/.test(c)) {
    if (/^[0135]/.test(c)) tries.push(() => tx((c[0] === "0" || c[0] === "5" ? "sh" : "sz") + c));
    if (/^98/.test(c)) tries.push(() => tx("sz" + c));
  }
  // 中证/华证：★ 东财 stock/get 优先（唯一能给实时数据的），再兜底
  //   （中证官网已删除 —— 它只给日线，盘中用了会算错钱）
  if (csi || huazheng) {
    tries.push(() => emSingle("2." + c));
    tries.push(() => emSingle("1." + c));
    tries.push(() => em("2." + c));
    tries.push(() => xq(c));
    tries.push(() => em("1." + c));      // 部分中证指数在沪市 1.
  } else if (dig6 && c.startsWith("98")) {
    /* 国证 98xxxx：雪球没有（CSI980138 实测为空），只能靠东财深市 0.
     *
     * ★ 这里原来用 em("0."+c, true) 的「强制重试」绕过冷却，
     *   结果每次都硬等到底：实测 980138 单次 6~36 秒，还经常超时。
     *   页面 30 秒就放弃了 → 用户看到「待填」。
     *   现在：先试 emSingle（单只接口，快），再走 em 但**不强制重试**，
     *   让冷却生效 —— 快速失败好过卡住页面。
     */
    tries.push(() => emSingle("0." + c));
    tries.push(() => emSingle("2." + c));
    tries.push(() => em("0." + c));
    tries.push(() => em("2." + c));
  } else if (c.startsWith("HS")) {
    tries.push(() => xq(c));
    tries.push(() => em("100." + c));
  } else if (/^[A-Z]{1,6}$/.test(c)) {
    tries.push(() => xq(c));
    tries.push(() => tx("us" + c));
    tries.push(() => em("105." + c));
  } else {
    tries.push(() => xq(c));
  }
  tries.push(() => ths(c));

  for (const fn of tries) {
    try {
      const got = await fn();
      if (got) return got;
    } catch (e) { /* 继续 */ }
  }
  return null;
}

/* =============== 腾讯云 OCR（通用印刷体识别）===============
   用 TC3-HMAC-SHA256 签名调 /ocr 接口，返回每行文字。
   ImageBase64 直接传 base64（不超 7MB）。

   密钥只从 Worker 环境变量读，**绝不写在这里**。
*/
async function sha256hex(msg) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(key, msg) {
  const k = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const c = await crypto.subtle.importKey("raw", k, { name: "HMAC", hash: "SHA-256" },
                                          false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", c, new TextEncoder().encode(msg)));
}
/* 腾讯云 OCR 可用 Region（访问点）
   ★ 用户要求：「Region 按访问点就近选择，例如广州 ap-guangzhou、上海 ap-shanghai」
   → 现在可以通过环境变量 TENCENT_OCR_REGION 指定；
     不设置则按 Cloudflare Worker 出口 IP 所在大区自动就近选。

   注意：腾讯云文档建议按「用户实际所在」选最近节点，
   但 Worker 的出口 IP 通常在 Cloudflare 的全球节点上，
   与你本地所在城市无关 —— 所以默认走「离出口最近」这个策略，
   并允许手动覆盖。 */
const OCR_REGIONS = [
  "ap-guangzhou",   // 广州
  "ap-shanghai",    // 上海
  "ap-beijing",     // 北京
  "ap-chengdu",     // 成都
  "ap-hongkong",    // 香港
  "ap-singapore",   // 新加坡
  "ap-jakarta",     // 雅加达
  "ap-seoul",       // 首尔
  "ap-tokyo",       // 东京
  "ap-bangkok",     // 曼谷
  "ap-mumbai",      // 孟买
  "ap-ashburn",     // 美东（弗吉尼亚）
  "us-west-2",      // 美西（俄勒冈）
  "eu-frankfurt",   // 法兰克福
];
/* 按 Worker 出口 IP 粗略判断所在大区（Cloudflare 常用段）
   判断不了就用广州（国内线路通常更稳）。 */
function guessOcrRegion(request){
  try{
    const ip = request.headers.get("cf-connecting-ip") || "";
    // Cloudflare 出口 IP 段（部分已知的机房段）
    const CF_REGION_HINT = [
      [/^1\.[0-9]+\./,        "ap-hongkong"],   // 香港段
      [/\b1[0-9]{2}\./,       "ap-tokyo"],      // 日本段
      [/\b2(1[3-9]|2[0-9]|3[0-9]|4[0-9]|5[0-9]|6[0-9])\./, "ap-singapore"],
      [/\b5(2[0-9]|3[0-9]|4[0-9])\./, "ap-jakarta"],
      [/\b4[1-9]\./,           "ap-seoul"],
      [/\b17\./,               "us-west-2"],
      [/\b23\./,               "us-east"],      // 美东
      [/\b18\./,               "us-east"],
    ];
    for(const [re, r] of CF_REGION_HINT){
      if(re.test(ip)) return r;
    }
  }catch(e){}
  return "ap-guangzhou";
}
async function tencentOcr(imageBase64, secretId, secretKey, regionIn) {
  const host = "ocr.tencentcloudapi.com";
  const service = "ocr";
  const action = "GeneralBasicOCR";
  const version = "2018-11-19";
  /* ★ Region 可配置：
       1) 优先用环境变量 TENCENT_OCR_REGION（手动指定，如 ap-shanghai）
       2) 否则按 Worker 出口 IP 自动就近选
       3) 都拿不到 → ap-guangzhou（国内线路通常更稳）
     腾讯云的 Region 必须与账号开通的服务所在地域匹配，否则会报
     "UnsupportedRegion" 之类 —— 所以如果自动选出来的节点没开通，
     手动设 TENCENT_OCR_REGION=ap-guangzhou 即可。 */
  const region = regionIn || "ap-guangzhou";
  const payload = JSON.stringify({ ImageBase64: imageBase64 });

  // ① 时间戳（秒）与日期（UTC）
  const now = Math.floor(Date.now() / 1000);
  const date = new Date(now * 1000).toISOString().slice(0, 10);

  // ② 拼接规范请求串
  const ct = "application/json; charset=utf-8";
  const canonicalHeaders = `content-type:${ct}\nhost:${host}\n`;
  const signedHeaders = "content-type;host";
  const hashedPayload = await sha256hex(payload);
  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders,
                            hashedPayload].join("\n");

  // ③ 拼接待签名字符串
  const algorithm = "TC3-HMAC-SHA256";
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [algorithm, now, credentialScope,
                        await sha256hex(canonicalRequest)].join("\n");

  // ④ 计算签名
  const kDate = await hmac("TC3" + secretKey, date);
  const kService = await hmac(kDate, service);
  const kSigning = await hmac(kService, "tc3_request");
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    await crypto.subtle.importKey("raw", kSigning, { name: "HMAC", hash: "SHA-256" },
                                  false, ["sign"]),
    new TextEncoder().encode(stringToSign));
  const signature = [...new Uint8Array(sigBuf)].map(b => b.toString(16).padStart(2, "0")).join("");

  // ⑤ Authorization
  const authorization = `${algorithm} Credential=${secretId}/${credentialScope}, `
    + `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const resp = await fetch(`https://${host}/`, {
    method: "POST",
    headers: {
      "Authorization": authorization,
      "Content-Type": ct,
      "Host": host,
      "X-TC-Action": action,
      "X-TC-Version": version,
      "X-TC-Timestamp": String(now),
      "X-TC-Region": region,
    },
    body: payload,
  });
  const txt = await resp.text();
  let j;
  try { j = JSON.parse(txt); } catch (e) { throw new Error("OCR 返回不是 JSON: " + txt.slice(0, 120)); }
  const r = j.Response || {};
  if (r.Error) throw new Error(`${r.Error.Code}: ${r.Error.Message}`);
  const dets = r.TextDetections || [];
  return dets.map(d => String(d.DetectedText || "")).filter(Boolean);
}

export default {
  async fetch(request, env) {    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";   // 容忍结尾斜杠
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "CDN-Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    /* ---------- OCR：把截图上的「指数名 + 涨跌%」识别成文字 ----------
       为什么放在 Worker 而不是浏览器：
         ① 腾讯云 OCR 的 SecretId/SecretKey 绝不能出现在前端代码里
            （仓库是公开的，页面任何人都能看到）
         ② 浏览器直连腾讯云有 CORS 限制
         → 密钥存在 Cloudflare 的 Worker 环境变量里（加密存储，不进仓库）

       需要在 Cloudflare 后台设置环境变量（Settings → Variables → 加密）：
           TENCENT_SECRET_ID      必填
           TENCENT_SECRET_KEY     必填
           TENCENT_OCR_REGION    选填，如 ap-shanghai / ap-guangzhou
       没设置时返回 503，页面会提示"OCR 未配置"，不影响其它功能。

       ★ Region（访问点）选择顺序（2026-12-11 用户要求「按访问点就近选择」）：
           1) 请求参数 ?region=ap-shanghai   ← 页面可传，优先级最高
           2) 环境变量 TENCENT_OCR_REGION     ← 手动指定
           3) 按 Worker 出口 IP 自动就近（guessOcrRegion）
           4) 兜底 ap-guangzhou
         可用节点见 OCR_REGIONS。
         ★ 注意：Region 必须与你在腾讯云开通 OCR 服务的地域一致，
           否则会报 UnsupportedRegion —— 自动选错时用 TENCENT_OCR_REGION 指定即可。

       请求：POST /ocr   body = { image: "<base64，不带 data: 前缀>" }
       返回：{ ok:true, lines:[...], region:"ap-guangzhou" }
              或 { ok:false, error:"...", region:"..." }
    */
    if (path === "/ocr") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ ok: false, error: "请用 POST" }),
          { headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
      }
      const sid = env && env.TENCENT_SECRET_ID;
      const skey = env && env.TENCENT_SECRET_KEY;
      if (!sid || !skey) {
        return new Response(JSON.stringify({
          ok: false, code: "NO_KEY",
          error: "Worker 未配置 TENCENT_SECRET_ID / TENCENT_SECRET_KEY",
        }), { headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
      }
      /* ★ Region 选择（2026-12-11，用户要求「按访问点就近选择」）：
           1) 请求里显式指定 region（页面可传 ?region=ap-shanghai）
           2) 环境变量 TENCENT_OCR_REGION
           3) 按 Worker 出口 IP 自动就近
           4) 兜底 ap-guangzhou */
      const _envRegion = env && env.TENCENT_OCR_REGION;
      const _urlRegion = url.searchParams.get("region");
      const region = (_urlRegion && OCR_REGIONS.includes(_urlRegion))
        ? _urlRegion
        : (_envRegion && OCR_REGIONS.includes(_envRegion))
          ? _envRegion
          : guessOcrRegion(request);
      try {
        const body = await request.json();
        const img = String((body && body.image) || "").replace(/^data:[^,]*,/, "");
        if (!img) throw new Error("没有图片数据");
        const lines = await tencentOcr(img, sid, skey, region);
        return new Response(JSON.stringify({ ok: true, lines, region }), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: String(e && e.message || e), region }),
          { headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
      }
    }

    // 根路径给一个自检页，避免“打开是空白/报错”的困惑
    if (path === "/") {
      return new Response(HELP_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8", ...cors },
      });
    }

    if (path === "/ping") {
      return new Response(JSON.stringify({ ok: true, v: "2026-11-25", quote: "/quote?code=399997",
                                           batch: "/quotes?codes=399997,931139",
                                           dbg: "/dbg?code=H11136",
                                           qiv: "/qiv", fut: "/fut?code=hf_NQ" }), {
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
      });
    }

    /* ---------- 新浪期货（纳指期货 hf_NQ 等） ----------
       为什么必须代理：
         新浪 hq.sinajs.cn 校验 Referer，必须是新浪自己的域名；
         浏览器从 GitHub Pages 请求时 Referer 是 dwightchang.github.io → 403。
         而 Worker 里可以自定义 Referer，所以这里代取。

       腾讯 qt.gtimg.cn 没有收录纳指期货（实测 hf_ 系列只有
         hf_ES 标普 / hf_HSI 恒指 / hf_GC 黄金 / hf_CL 原油 / hf_SI 白银 / hf_HG 美铜），
         所以纳指期货只能走新浪。

       返回字段（与新浪原始顺序一致，页面按索引取）：
         0 最新  1 涨跌%  2 买  3 卖  4 最高  5 最低  6 时间
         7 昨结  8 昨收  9..11 备用  12 日期  13 名称
       页面用法：盘后涨跌 = 最新/昨结 − 1（期货「昨结」= 上一交易日收盘时的价） */
    /* ---------- 雪球（蛋卷）指数估值 ---------- 2026-12-13
       为什么需要代理：蛋卷的接口没有 CORS 头，浏览器直连会被拦；
         而且它要求 Referer 是 danjuanfunds.com 自己。
       → 放在 Worker 里代取，页面就不用等 GitHub Actions 刷新文件。

       用法：GET /danjuan?code=NDX
       返回：{ ok:true, code, name, pe, pb, pe_pct, pb_pct, date }
              pe_pct / pb_pct 是**百分数**（雪球原始给的是小数） */
    if (path === "/danjuan") {
      const t0 = Date.now();
      const raw = (url.searchParams.get("code") || "NDX").trim().toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(raw)) {
        return new Response(JSON.stringify({ error: "bad-code", code: raw }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      }
      try {
        const apiUrl = `https://danjuanfunds.com/djapi/index_eva/detail/${raw}`;
        const resp = await fetch(apiUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                          + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0",
            "Referer": "https://danjuanfunds.com/",
          },
        });
        const txt = await resp.text();
        let j = null;
        try { j = JSON.parse(txt); } catch (e) { /* 非 JSON */ }
        const d = (j && j.data) || null;
        if (!d || d.pe === undefined || d.pe === null) {
          return new Response(JSON.stringify({
            ok: false, error: "no-data", code: raw, ms: Date.now() - t0,
          }), { headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
        }
        // 雪球给的是小数（0.0876 → 8.76）
        const pct100 = (v) => {
          if (v === null || v === undefined) return null;
          const f = Number(v);
          if (!isFinite(f)) return null;
          return Math.abs(f) <= 1.5 ? Math.round(f * 100 * 100) / 100
                                    : Math.round(f * 100) / 100;
        };
        const out = {
          ok: true, code: raw, name: d.name || raw,
          pe: d.pe, pb: d.pb,
          pe_pct: pct100(d.pe_percentile),
          pb_pct: pct100(d.pb_percentile),
          date: (() => {
            if (d.ts && d.ts > 1e11) {
              const dt = new Date(d.ts);
              const p = (x) => String(x).padStart(2, "0");
              return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
            }
            if (d.date) {
              const s = String(d.date);
              if (/^\d{2}-\d{2}$/.test(s)) return `${new Date().getFullYear()}-${s}`;
              return s;
            }
            return "";
          })(),
          ms: Date.now() - t0,
        };
        return new Response(JSON.stringify(out), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      } catch (e) {
        return new Response(JSON.stringify({
          ok: false, error: String((e && e.message) || e), code: raw, ms: Date.now() - t0,
        }), { headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
      }
    }

    if (path === "/fut") {
      const t0 = Date.now();
      // 用户可能传 hf_NQ / HF_NQ；校验时统一大写，请求新浪时用**规范大小写** hf_NQ
      // ★ 实测：新浪只认 hf_NQ（小写 hf_nq 会返回空值 hq_str_hf_nq=""）
      const raw = (url.searchParams.get("code") || "hf_NQ").trim();
      const upper = raw.toUpperCase().replace(/[^A-Z0-9_]/g, "");
      if (!/^HF_[A-Z0-9]{2,10}$/.test(upper)) {
        return new Response(JSON.stringify({ error: "bad-code", code: raw }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      }
      // HF_NQ → hf_NQ（前缀小写，代号保留大写）
      const sinaCode = upper.replace(/^HF_/, "hf_");
      try {
        const r = await fetch("https://hq.sinajs.cn/list=" + sinaCode, {
          headers: {
            "User-Agent": UA,
            // ★ 关键：新浪要求 Referer 是自家域名，否则 403
            "Referer": "https://finance.sina.com.cn/",
            "Accept": "*/*",
          },
          cf: { cacheTtl: 20, cacheEverything: true },
        });
        if (!r.ok) throw new Error("sina-http-" + r.status);
        const body = await r.text();
        // 变量名大小写不敏感匹配
        const m = new RegExp('hq_str_' + sinaCode + '="([^"]*)"', "i").exec(body);
        if (!m || !m[1]) throw new Error("sina-empty");
        const p = m[1].split(",");
        const num = (i) => {
          const v = parseFloat(p[i]);
          return isFinite(v) ? v : null;
        };
        const last = num(0), prev = num(7);
        const out = {
          code: upper,
          last,
          prevSettle: prev,
          prevClose: num(8),
          high: num(4),
          low: num(5),
          time: p[6] || "",
          date: p[12] || "",
          name: p[13] || "",
          // 对昨结涨跌% —— 期货「昨结」就是上一交易日收盘时的价，
          // 所以这个值本身就是「上一交易日收盘 → 现在」的变动（盘后涨跌）
          pct: (last !== null && prev) ? Math.round((last / prev - 1) * 10000) / 100 : null,
          ms: Date.now() - t0,
        };
        if (out.last === null) throw new Error("sina-null-last");
        return new Response(JSON.stringify(out), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: String(e.message || e), code: upper, ms: Date.now() - t0 }), {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      }
    }

    /* ---------- QIV：纳斯达克100 盘后指标 ----------
       官方站没有 CORS，浏览器直连拿不到，必须走这里。
       页面 HTML 里直接带现成的值：
         data-current-value="26,735.49"      ← QIV 指数值（含盘后）
         data-numerical-change="1,706.51"    ← 相对前一日收盘的当日涨跌（点数）
         id="pctChange" > 0.00%              ← ★ 这个字段是假的，恒为 0，别用
         DATA AS OF 11/23/2026

       用法：盘后涨跌 = qiv / NDX当日收盘 − 1
       （因为 QIV − change = 前一日收盘，QIV 本身就是含盘后的当日指数值） */
    if (path === "/qiv") {
      const t0 = Date.now();
      try {
        const r = await fetch("https://indexes.nasdaqomx.com/Index/Overview/QIV", {
          headers: { "User-Agent": UA, "Accept": "text/html" },
          cf: { cacheTtl: 60, cacheEverything: true },
        });
        if (!r.ok) throw new Error("qiv-http-" + r.status);
        const html = await r.text();
        const cur = html.match(/data-current-value="([\d,.]+)"/);
        const chg = html.match(/data-numerical-change="(-?[\d,.]+)"/);
        const pct = html.match(/id="pctChange"[\s\S]{0,200}?>\s*([-+]?[\d.]+)%/);
        const dt = html.match(/DATA AS OF\s*([\d/]+)/);
        if (!cur) throw new Error("qiv-parse");
        const num = (s) => (s === undefined || s === null) ? null : Number(String(s).replace(/,/g, ""));
        const out = {
          qiv: num(cur[1]),                 // ★ 主力字段：指数值（含盘后）
          change: chg ? num(chg[1]) : null, // 相对前一日收盘的涨跌点数
          pct: pct ? Number(pct[1]) : null, // 已知不可靠（常为 0），仅保留
          date: dt ? dt[1] : "",
          ms: Date.now() - t0,
        };
        return new Response(JSON.stringify(out), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: String(e.message || e), ms: Date.now() - t0 }), {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
        });
      }
    }

    // 逐个数据源单独试，看谁给了什么价（排查"两个客户端数据不一样"用）
    if (path === "/dbg") {
      const c = (url.searchParams.get("code") || "").toUpperCase();
      /* ★★★ 2026-12-10 修复：HS 开头的港股要映射到东财的市场号。
         原来这里只处理 H\d{5}（华证）/ 93 / 95 / 98，
         HS 开头直接透传 → 东财收到裸 "HSTECH" → 一律 404。

         实测（12-10 13:0x）Worker /dbg?code=HSTECH：
           emSecid: "HSTECH"     ← 没有市场号
           东财: push2delay.eastmoney.com HTTP 502
         而东财对港股指数的正确 secid 是 **124.HSTECH**（我 12-10 凌晨实测过
         quote.eastmoney.com 的 URL 就是 2.H11136 / 124.HSTECH 这种格式）。

         映射表（东财港股指数市场号 = 124）：
           HSTECH / HS2083 → 124.HSTECH   （恒生科技）
           HSI             → 124.HSI      （恒生指数）
           HSCEI           → 124.HSCEI    （国企指数）
           HSIII           → 124.HSIII    （恒生综合） */
      const HK_EM = {
        HSTECH: "124.HSTECH", HS2083: "124.HSTECH", HSTI: "124.HSTECH",
        HSI: "124.HSI", HSCEI: "124.HSCEI", HSIII: "124.HSIII",
      };
      const emSecids = [HK_EM[c]
        ? HK_EM[c]
        : (/^H\d{5}$/.test(c) || /^(93|95)/.test(c) || c.startsWith("005")
            ? "2." + c
            : (c.startsWith("98") ? "0." + c : c))];
      const cands = [
        ["腾讯", () => tx((c[0] === "0" || c[0] === "5" ? "sh" : "sz") + c)],
        ["雪球", () => xq(c)],
        ["东财", () => em(emSecids[0])],
        ["同花顺", () => ths(c)],
      ];
      const rows = [];
      for (const [name, fn] of cands) {
        const t = Date.now();
        try {
          const r = await fn();
          rows.push(r ? { src: name, ok: true, ...r, ms: Date.now() - t }
                      : { src: name, ok: false, err: "无数据", ms: Date.now() - t });
        } catch (e) {
          rows.push({ src: name, ok: false, err: String(e.message || e), ms: Date.now() - t });
        }
      }
      return new Response(JSON.stringify({
        code: c,
        now: Math.floor(Date.now() / 1000),
        emSecid: emSecids[0],
        emDead: Object.keys(EM_DEAD).filter(emDead),
        rows,
      }, null, 2), {
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
      });
    }

    if (path === "/quotes") {
      const codes = (url.searchParams.get("codes") || "").split(",").map((s) => s.trim()).filter(Boolean);
      const items = {};

      /* ★★★ 2026-12-10 快路径：东财 ulist 一次问多个 secid
         背景（用户给的页面 URL 揭示的）：
           quote.eastmoney.com/zs980138.html        → secid = 0.980138
           quote.eastmoney.com/zz/2.H11136.html     → secid = 2.H11136
         实测：一次问 20 个 secid，82–234ms 全部返回，包括
           980138（存储芯片）、H11136（中国互联网）、H11059、931139 等
         而原来 /quotes 是**串行**逐个 resolve()（每个 5–30 秒），
         8 个代码 18 秒预算根本跑不完 → 全报"超时"。

         所以先走这条：一次 ulist 拿全部，剩下的（没拿到的）再走逐个。 */
      /* secid 推导规则（2026-12-10 用东财 suggest 接口实测 40/40 校准）
           1B0932 → 1.000932   ★ 是 1. 不是 2.（1B 都是沪市 000xxx）
           980138 → 0.980138   （国证/深市）
           399997 → 0.399997   （深市）
           931139 → 2.931139   （中证 93xxxx）
           000922 → 1.000922   （沪市指数）
           H11136 → 2.H11136   （华证）
           HSTECH → 124.HSTECH （港股）
           NDX    → 100.NDX    （美股） */
      const secidOf = (c) => {
        const up = c.toUpperCase();
        if (/^1B\d{4}$/.test(up)) return "1." + "00" + up.slice(2);      // 1B0932 → 1.000932
        if (/^\d{6}$/.test(up)) {
          if (/^(399|980|981|982)/.test(up)) return "0." + up;           // 深市（含国证 98）
          if (/^(93|94|95)/.test(up)) return "2." + up;                  // 中证
          if (/^000/.test(up)) return "1." + up;                         // 沪市指数
          return "0." + up;
        }
        if (/^H\d{5}$/.test(up)) return "2." + up;                       // 华证
        if (up === "HSTECH" || up === "HS2083") return "124.HSTECH";     // 港股
        if (/^(NDX|QQQ|KWEB)$/.test(up)) return "100." + up;             // 美股
        return null;
      };
      const want = {};
      codes.forEach((c) => {
        const s = secidOf(c);
        if (s) want[s] = c.toUpperCase();
      });
      const secids = Object.keys(want);
      let gotFast = 0;
      if (secids.length) {
        /* ★★★ 2026-12-10 修正：快路径**必须无视冷却**。
           实测 Worker 的东财单只其实一直可用（5 次全成功，7.5–24.7 秒），
           但冷却状态让它"0ms 就返回冷却中"——因为之前某次单只超时
           把 push2delay 标记成 dead 了。
           冷却的本意是"别再问了别卡住"，但 ulist 批量是一条独立的路：
             一个请求问 40 个，成功就是全成功，失败也就一个请求。
           所以这里直接绕开 emDead()，自己判断成败。 */
        const hosts = ["push2.eastmoney.com", "82.push2.eastmoney.com",
                       "push2delay.eastmoney.com"];
        for (const h of hosts) {
          try {
            const u = `https://${h}/api/qt/ulist.np/get?secids=${secids.join(",")}`
              + `&fields=f2,f3,f12,f13,f14,f18,f124&fltt=2&invt=2`;
            const js = await (await fetchText(u, "https://quote.eastmoney.com/",
                                             null, 9000)).json();
            const diff = ((js.data || {}).diff) || [];
            for (const it of diff) {
              const key = `${it.f13}.${it.f12}`;
              const c = want[key];
              if (!c) continue;
              if (!(it.f2 > 0)) continue;
              const tsSec = it.f124 ? +it.f124 : 0;
              items[c] = {
                price: +it.f2, prev: +(it.f18 || 0), pct: +(it.f3 || 0),
                date: tsToYmd(tsSec),
                ts: tsSec > 1e12 ? Math.floor(tsSec / 1000) : tsSec,
                src: h === "push2delay.eastmoney.com" ? "东财批量(延迟)" : "东财批量",
                name: it.f14 || "",
              };
              gotFast++;
            }
            // 成功就不要继续试下一个镜像
            if (gotFast) { emRevive(h); break; }
          } catch (e) { /* 换镜像 */ }
        }
      }

      /* 剩下的走原来逐个的逻辑 */
      const queue = codes.filter((c) => !items[c.toUpperCase()]);
      const deadline = Date.now() + 18000;       // 18 秒还不完就先返回，别把页面拖死
      const run = async () => {
        while (queue.length) {
          const c = queue.shift().toUpperCase();
          if (Date.now() > deadline) { items[c] = { error: "超时" }; continue; }
          try {
            items[c] = (await resolve(c)) || { error: "取不到" };
          } catch (e) { items[c] = { error: "取不到" }; }
        }
      };
      // 并发 4：东财能扛，雪球并发高了才拒绝
      await Promise.all(Array.from({ length: Math.min(4, queue.length || 1) }, run));
      return new Response(JSON.stringify({ items, fast: gotFast,
                                           now: Math.floor(Date.now() / 1000) }), {
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
      });
    }

    const code = url.searchParams.get("code");
    if (!code) {
      return new Response(JSON.stringify({ error: "缺少 code" }), {
        status: 400, headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
      });
    }
    const got = await resolve(code);
    const body = got ? JSON.stringify({ ...got, code, now: Math.floor(Date.now() / 1000) })
                     : JSON.stringify({ error: code + " 取不到" });
    return new Response(body, {
      status: got ? 200 : 404,
      headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
    });
  },
};
