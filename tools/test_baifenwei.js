// 恒生科技（baifenwei 百分位）专项测试
// 锁住：
//   · PE/PB/PS 三个百分位取最低
//   · 走普通 calc1 公式 (5 − 最低分位 + 当日跌幅) × 单位
//   · <5 绿色触发 / 5-10 黄色 / ≥10 不算
//   · 行情取不到时涨跌位置退化成输入框
//   · 数据新鲜度判断（要有「最近已收盘交易日」的数据）
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

let bad = 0, pass = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : bad++;
  console.log(`${cond ? "✓" : "✗"} ${name}` + (cond || !extra ? "" : `\n    ${extra}`));
};
const eq = (name, got, want) => {
  const s = JSON.stringify(got) === JSON.stringify(want);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${name}` + (s ? "" : `\n    got=${JSON.stringify(got)}\n    want=${JSON.stringify(want)}`));
};

// ---------- 1. 源码接线 ----------
console.log("--- 接线 ---");
ok("★ 有 BFW_ROWS（恒生科技行定义）", html.includes("const BFW_ROWS"));
ok("★ 恒生科技用 HSTECH 代码", /name:"恒生科技",\s*code:"HSTECH",\s*bfw:"HSTECH"/.test(html));
ok("★ 有 loadBaifenwei 加载函数", html.includes("function loadBaifenwei"));
ok("★ 启动时就加载（不等 11:30）",
   /Promise\.all\(\[loadPercentiles\(\)(, loadJiucai\(\))?, loadBaifenwei\(\), loadDanjuan\(\)(, loadNdxDaily\(\))?\]\)/.test(html));
ok("★ 有盘中定时刷新（10 分钟）",
   /10\*60\*1000/.test(html) && /loadBaifenwei\(\)\.catch/.test(html));
ok("★ 有直连源站兜底（fetchBaifenweiLive）",
   html.includes("function fetchBaifenweiLive") &&
   html.includes("baifenwei.com/index/"));
ok("★ effPct 恒生科技固定用 BFW 的 pe_pct/pb_pct/ps_pct 三者最低（2026-12-22）",
   /const use = \["pe_pct","pb_pct","ps_pct"\];/.test(html) && /恒生科技分位口径：以 <b>baifenwei<\/b> 为准/.test(html));
ok("★ SEED_VER 升到 10", /const SEED_VER = 10/.test(html));
ok("★ 迁移时只追加、不复活删掉的行",
   html.includes("const haveBfw = new Set"));

// ---------- 2. 取最低分位 ----------
console.log("\n--- 三个百分位取最低 ---");
const pickMin = (pe, pb, ps) => {
  const pcts = { PE: pe, PB: pb, PS: ps };
  let which = "", minV = Infinity;
  for (const k of Object.keys(pcts)) {
    const v = pcts[k];
    if (typeof v === "number" && v < minV) { minV = v; which = k; }
  }
  return { min: Math.round(minV * 100) / 100, which };
};
eq("PE 1.5 / PB 0.3 / PS 0.1 → 取 0.1（PS）", pickMin(1.5, 0.3, 0.1), { min: 0.1, which: "PS" });
eq("PE 0.5 / PB 0.3 / PS 0.9 → 取 0.3（PB）", pickMin(0.5, 0.3, 0.9), { min: 0.3, which: "PB" });
eq("三个相同时取第一个遇到的", pickMin(2, 2, 2).min, 2);

// ---------- 3. calc1 公式（走普通指数那套） ----------
console.log("\n--- 定投公式 (5 − 最低分位 + 当日跌幅) × 单位 ---");
const harness = `
const TRIGGER = 5, NEAR = 10;
let state = { last:{}, yw:false };
let quotes = {};
const AUTO = { items:{} };
const JIUCAI = { items:{} };
let BFW = { updated:"", items:{} };
function num(v){ if(v===null||v===undefined||v==="") return null;
                 const n=+v; return Number.isFinite(n)?n:null; }
function txCode(c){ return c; }
/* chgOf 现在会用到这两个（判断手填涨跌是否过期） */
function marketOpenedTodayAt(code){
  const d=new Date(), hm=d.getHours()*60+d.getMinutes(), wd=d.getDay();
  return wd>=1 && wd<=5 && hm>=570;
}
function lastClosedTradingYmdDash(now){
  const d=new Date(now||Date.now());
  const hm=d.getHours()*100+d.getMinutes();
  const iso=x=>x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");
  if(d.getDay()>=1 && d.getDay()<=5 && hm>=1610) return iso(d);
  d.setDate(d.getDate()-1);
  while(d.getDay()===0||d.getDay()===6) d.setDate(d.getDate()-1);
  return iso(d);
}
function save(){} function render(){}
${slice("function effPct", "/* 韭圈儿的数据日期")}
${slice("function minPctOf", "function remember")}
${slice("function chgOf", "/* ---------- 计算")}
${slice("function calc1", "function coefOf")}
${slice("function amtView", "/* 韭圈儿行的徽标")}
module.exports = { calc1, minPctOf, amtView, effPct,
  setBFW: o => { BFW = o; }, setQuotes: q => { quotes = q; },
  setState: s => { state = s; } };
`;
fs.writeFileSync("_bfw_test.js", harness);
const m = require(path.resolve("_bfw_test.js"));

// 造一行恒生科技：只有 BFW 提供 min_pct，没手填
const hs = { id: "h1", code: "HSTECH", bfw: "HSTECH", name: "恒生科技", unit: 10, min: "", pe: "", pb: "" };
m.setBFW({ items: { HSTECH: { name: "恒生科技", date: "2026-12-04",
                              pe_pct: 1.5, pb_pct: 0.3, ps_pct: 0.1,
                              min_pct: 0.1, min_which: "PS" } } });
m.setQuotes({ HSTECH: { pct: 0, price: 3469.14, date: "20261204" } });

eq("★ minPctOf 用 PE/PB/PS 三者最低（1.5 / 0.3 / 0.1 → 0.1）", m.minPctOf(hs), 0.1);
let r = m.calc1(hs);
eq("分位 0.1 + 涨跌 0 → score = 4.9", Math.round(r.score * 100) / 100, 4.9);
eq("金额 = 4.9 × 10 = ¥49", r.amount, 49);
eq("分位 <5 → tag=hit（绿色触发）", r.tag, "hit");

// 当日跌 1.38%（真实值）
m.setQuotes({ HSTECH: { pct: -1.38, price: 3469.14, date: "20261204" } });
r = m.calc1(hs);
eq("分位 0.1 + 跌 1.38% → score = 6.28", Math.round(r.score * 100) / 100, 6.28);
eq("金额 = ¥63（calc1 用 Math.round，62.8 → 63）", r.amount, 63);

// 当日涨 2%
m.setQuotes({ HSTECH: { pct: 2, price: 3469.14, date: "20261204" } });
r = m.calc1(hs);
eq("分位 0.1 + 涨 2% → score = 2.9", Math.round(r.score * 100) / 100, 2.9);
eq("金额 = ¥29（2.9 × 10）", r.amount, 29);

// 5–10 段：黄色 near
m.setBFW({ items: { HSTECH: { date: "2026-12-04", min_pct: 7.5 } } });
m.setQuotes({ HSTECH: { pct: 0, price: 3469.14, date: "20261204" } });
r = m.calc1(hs);
eq("分位 7.5 → tag=near（黄色）", r.tag, "near");
eq("金额照算：(5−7.5)×10 = −25", r.amount, -25);

// ≥10：不算
m.setBFW({ items: { HSTECH: { date: "2026-12-04", min_pct: 12 } } });
r = m.calc1(hs);
eq("分位 12 → tag=off（不计算）", r.tag, "off");
eq("分位 12 → 金额 0", r.amount, 0);
eq("金额显示「—」", m.amtView({ ...r, isJC: false }).txt, "—");

// ---------- 4. 行情取不到 → 退化成输入框 ----------
console.log("\n--- 行情取不到 ---");
m.setBFW({ items: { HSTECH: { date: "2026-12-04", min_pct: 0.1 } } });
m.setQuotes({});   // 没有任何行情
r = m.calc1(hs);
eq("没行情 → tag=na", r.tag, "na");
eq("没行情 → 金额 0", r.amount, 0);
ok("已填分位但没行情时显示「待填」而不是「—」",
   m.amtView({ ...r, isJC: false }).txt === "待填",
   m.amtView({ ...r, isJC: false }).txt);
// 手填涨跌后能算
const hsManual = (()=>{
  const t=new Date(), p=x=>String(x).padStart(2,"0");
  const today8 = `${t.getFullYear()}${p(t.getMonth()+1)}${p(t.getDate())}`;
  return { ...hs, mpct: "-1.38", mpctDay: today8 };   // ★ 带日期才生效
})();
m.setQuotes({});
r = m.calc1(hsManual);
eq("手填涨跌 −1.38% → 能算出 ¥63", r.amount, 63);

// ---------- 5. 数据新鲜度 ----------
console.log("\n--- 数据新鲜度 ---");
const freshSrc = slice("function lastClosedTradingYmdDash", "/* 直连源站");
ok("★ 有 lastClosedTradingYmdDash（最近已收盘交易日，带横杠）",
   freshSrc.includes("function lastClosedTradingYmdDash"));
ok("★ 有 bfwFresh 判断", freshSrc.includes("function bfwFresh"));
// 直接跑这两个纯函数
const fn = new Function("ymd", freshSrc + "\nreturn { lastClosedTradingYmdDash, bfwFresh };");
const ymdOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const F = fn(ymdOf);

// 2026-12-06 是周日 → 最近已收盘交易日应是周五 12-04
const sun = new Date(2026, 11, 6, 12, 0);
eq("周日 → 最近已收盘交易日 = 周五 12-04", F.lastClosedTradingYmdDash(sun), "2026-12-04");
// 周六 → 周五
eq("周六 → 周五 12-04", F.lastClosedTradingYmdDash(new Date(2026, 11, 5, 12, 0)), "2026-12-04");
// 周一 08:00（未收盘）→ 上一交易日周五
eq("周一 08:00 → 上周五 12-04", F.lastClosedTradingYmdDash(new Date(2026, 11, 7, 8, 0)), "2026-12-04");
// 周一 17:00（港股已收盘）→ 今天
eq("周一 17:00（已收盘）→ 今天 12-07", F.lastClosedTradingYmdDash(new Date(2026, 11, 7, 17, 0)), "2026-12-07");
// 周五 10:00（未收盘）→ 周四
eq("周五 10:00 → 周四 12-03", F.lastClosedTradingYmdDash(new Date(2026, 11, 4, 10, 0)), "2026-12-03");

ok("有 12-04 数据、现在是周日 → 算新鲜",
   F.bfwFresh({ date: "2026-12-04" }, sun) === true);
ok("只有 12-03 数据、现在周日 → 仍算新鲜（baifenwei 是周更，容忍 10 天）",
   F.bfwFresh({ date: "2026-12-03" }, sun) === true);
ok("没有 date → 不新鲜", F.bfwFresh({}, sun) === false);
ok("没有数据 → 不新鲜", F.bfwFresh(null, sun) === false);

// ---------- 6. Actions 文件存在 ----------
console.log("\n--- 产出与计划 ---");
ok("★ 有 tools/fetch_baifenwei.py", fs.existsSync("tools/fetch_baifenwei.py"));
ok("★ 已生成 data/baifenwei.json", fs.existsSync("data/baifenwei.json"));
if (fs.existsSync("data/baifenwei.json")) {
  const j = JSON.parse(fs.readFileSync("data/baifenwei.json", "utf8"));
  const it = (j.items || {}).HSTECH || {};
  ok("JSON 里有 HSTECH", !!j.items && !!j.items.HSTECH, JSON.stringify(Object.keys(j.items || {})));
  ok("★ 有 min_pct（三个取最低）", typeof it.min_pct === "number", String(it.min_pct));
  ok("★ 有 min_which（哪个指标最低）", !!it.min_which, String(it.min_which));
ok("★ min_pct = min(PE, PB, PS)（2026-12-22 起用 baifenwei 三者最低）",
     it.min_pct === Math.min(it.pe_pct, it.pb_pct, it.ps_pct) && it.pct_mode === "all" && it.date_from !== "danjuan",
     `${it.min_pct} vs ${Math.min(it.pe_pct, it.pb_pct, it.ps_pct)}`);
}
ok("★ 有 Actions 工作流 update-baifenwei.yml",
   fs.existsSync(".github/workflows/update-baifenwei.yml"));

fs.unlinkSync("_bfw_test.js");
console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
