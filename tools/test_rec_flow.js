// 端到端模拟：填实际投入 → 点「记为已投」→ 面板能查到 → 能删除
// 用最小 DOM 垫片跑真实的点击处理器，不依赖浏览器
const fs = require("fs");
const vm = require("vm");

const html = fs.readFileSync("index.html", "utf8");

class Cls {
  constructor() { this.set = new Set(); }
  add(c) { this.set.add(c); } remove(c) { this.set.delete(c); }
  toggle(c, v) { v ? this.set.add(c) : this.set.delete(c); }
  contains(c) { return this.set.has(c); }
}
class El {
  constructor(tag = "DIV") {
    this.tagName = tag; this.value = ""; this.textContent = ""; this.innerHTML = "";
    this.dataset = {}; this.style = {}; this.classList = new Cls();
    this.children = [];
  }
  addEventListener() {} removeEventListener() {}
  appendChild(c) { this.children.push(c); return c; }
  remove() {} closest() { return null; }
  querySelector() { return null; } querySelectorAll() { return []; }
  setAttribute() {} getAttribute() { return null; }
  focus() {} click() {} select() {} setSelectionRange() {}
  showModal() { this.open = true; } close() { this.open = false; }
  getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0 }; }
}

const cache = new Map(), store = new Map();
const $ = (s) => { if (!cache.has(s)) cache.set(s, new El()); return cache.get(s); };
const alerts = [];
const clickHandlers = [];

const doc = {
  querySelector: $, querySelectorAll: () => [],
  createElement: t => new El(t.toUpperCase()),
  addEventListener(t, f) { if (t === "click") clickHandlers.push(f); },
  get activeElement() { return null; }, visibilityState: "visible",
  head: { appendChild() {} }, body: new El("BODY"),
  documentElement: { style: { setProperty() {} } },
};

const sandbox = {
  console, document: doc,
  window: { addEventListener() {} },
  location: { pathname: "/index.html", hash: "", hostname: "127.0.0.1", origin: "http://127.0.0.1" },
  navigator: { clipboard: { writeText: async () => {} }, userAgent: "node" },
  localStorage: { getItem: k => (store.has(k) ? store.get(k) : null),
                  setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  fetch: () => Promise.reject(new Error("offline")),
  setTimeout, clearTimeout, setInterval: () => {}, clearInterval,
  alert: m => alerts.push(String(m)), confirm: () => true, prompt: () => null,
  Request, Response, Headers, URL, TextEncoder, TextDecoder, AbortController,
  btoa: s => Buffer.from(s, "binary").toString("base64"),
  atob: s => Buffer.from(s, "base64").toString("binary"),
  ResizeObserver: class { observe() {} },
};
sandbox.window = Object.assign({ addEventListener() {} }, sandbox);
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], sandbox, { filename: "inline" });

// —— 模拟一次点击：依次把所有 click 监听器都叫一遍
function fireClick(selector, dataset) {
  for (const h of clickHandlers) {
    h({ target: { closest: (q) => (q === selector ? { dataset } : null) } });
  }
}

let bad = 0, pass = 0;
const check = (name, cond, extra) => {
  cond ? pass++ : bad++;
  console.log(`${cond ? "✓" : "✗"} ${name}` + (cond || !extra ? "" : `\n    ${extra}`));
};

// 造一个 PE ≥ 25 的场景（用户当前的真实情况）
vm.runInContext(`
  state.jcAlgo = "pe";
  JIUCAI = { items: { "NDX.GI": { pe: 25.93, date: "2026-12-03" } } };
  AH = { futByClose:-0.17, futClose:27097.25, futCloseDate:"2026-12-04",
         futPost:-2.19, fut:null, futPrice:27050.73 };
  const nd = state.list1.find(x=>x.code==="NDX");
  nd.peFutPick = "fut15";
  nd.min = ""; nd.peManual = "";
  state.recs = [];
`, sandbox);

const ndx = vm.runInContext('state.list1.find(x=>x.code==="NDX")', sandbox);
const ID = ndx.id;
console.log("场景：PE 25.93（≥25 不投），旧配置 fut15\n");

const r0 = vm.runInContext('calcRow(state.list1.find(x=>x.code==="NDX"))', sandbox);
console.log(`  calcRow → pe=${r0.pe} amount=¥${r0.amount} coef=${r0.coef}`);
check("PE 25.89 ≥ 25 → 金额 0", r0.amount === 0);
check("★ 期货已计入（−2.19%，fut15 迁移到「相对昨日结算」）",
      r0.futPct === -2.19, "futPct=" + r0.futPct);

// —— 场景 1：不填金额直接点 → 提示并拒绝，不产生记录
alerts.length = 0;
fireClick("[data-recadd]", { recadd: ID });
let recs = vm.runInContext("state.recs", sandbox);
check("★ 算出 0 且没填金额 → 拒绝记录 + 给出说明",
      recs.length === 0 && alerts.length >= 1,
      `recs=${recs.length} alerts=${alerts.length}`);
check("提示里告诉他去填「本次实际投入」",
      alerts.some(a => a.includes("本次实际投入")),
      alerts.join(" | ").slice(0, 100));

// —— 场景 2：填了 200 → 记一条
const inp = new El("INPUT");
inp.dataset = { k: "recReal", id: ID };
inp.value = "200";
const origQ = doc.querySelector;
sandbox.document.querySelector = (sel) => (String(sel).includes("recReal") ? inp : origQ(sel));

fireClick("[data-recadd]", { recadd: ID });
recs = vm.runInContext("state.recs", sandbox);
check("★ 填了 200 → 成功记一条", recs.length === 1, "recs=" + recs.length);
if (recs.length === 1) {
  const rec = recs[0];
  console.log(`  记录：${rec.ymd}  PE=${rec.pe}  档位「${rec.tier}」  算 ¥${rec.calc}  实 ¥${rec.real}`);
  check("★ 实际投入 = 200", rec.real === 200);
  check("★ 应投仍记 0（规则说不投，但实际投了）", rec.calc === 0);
  check("★ 档位有明确名字（不掉进「—」）", rec.tier && rec.tier !== "—", rec.tier);
  check("★ 备注写明实投 200", (rec.note || "").includes("实投"), rec.note);
  check("输入框被清空", inp.value === "");
}

// —— 场景 3：定投记录面板能显示
fireClick("[data-reclist]", { reclist: ID });
const mem = cache.get("#recList");
check("★ 面板被填充（能查到记录）", mem && mem.innerHTML.includes("200"),
      mem ? mem.innerHTML.replace(/\s+/g, " ").slice(0, 200) : "null");
const summary = cache.get("#recSummary");
check("★ 顶部合计显示实际投入 200", summary && summary.textContent.includes("200"),
      summary && summary.textContent);

// —— 场景 4：能删除
vm.runInContext("confirm = () => true", sandbox);
const recId = recs[0].id;
fireClick("[data-recdel]", { recdel: recId });
recs = vm.runInContext("state.recs", sandbox);
check("★ 点「删」能删掉记录", recs.length === 0, "recs=" + recs.length);
const mem2 = cache.get("#recList");
check("★ 删完面板显示「暂无记录」", mem2 && mem2.innerHTML.includes("暂无记录"),
      mem2 ? mem2.innerHTML.replace(/\s+/g, " ").slice(0, 120) : "null");

// —— 场景 5：留空时按计算值记（PE 调到 24.5，金额 >0）
vm.runInContext(`
  JIUCAI.items["NDX.GI"].pe = 24.5;
  state.recs = [];
`, sandbox);
alerts.length = 0;
inp.value = "";
fireClick("[data-recadd]", { recadd: ID });
recs = vm.runInContext("state.recs", sandbox);
check("★ 留空 → 按计算值记一条", recs.length === 1, "recs=" + recs.length);
if (recs.length === 1) {
  const rec = recs[0];
  console.log(`  记录：PE=${rec.pe} 档位「${rec.tier}」 算 ¥${rec.calc} 实 ¥${rec.real}`);
  check("★ 实际投入 = 算出金额", Math.abs(rec.real - rec.calc) < 0.005,
        `real=${rec.real} calc=${rec.calc}`);
  // PE 24.5 经期货 −2.19% 修正 → 23.96，落在 23-24 档（不是 24-25）
  check("★ 档位是 23-24（24.5 经 −2.19% 修正后 23.96）", rec.tier === "23-24", rec.tier);
  check("金额 > 0", rec.calc > 0);
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
