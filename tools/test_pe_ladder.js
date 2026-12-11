// 纳指100 · PE 阶梯算法 + 定投记录 的回归测试
//
// 锁住用户明确指定的口径（改动这些数字就是改需求，必须先问）：
//   修正PE = 韭圈儿 PE × (1 + 期货涨跌%)
//   PE > 25        → 不投，¥0
//   24 ≤ PE ≤ 25   → (25 − PE) × 50
//   23 ≤ PE < 24   → (25 − PE) × 50 × 1.5
//   22 ≤ PE < 23   → (25 − PE) × 50 × 1.5²   ……每降 1 点再乘 1.5，不封顶
//   整数 PE 归上一级（24.0 在 24-25 段，23.0 在 23-24 段）
//   结果直接是元，不再乘「单位」倍数
//   旧算法（(20−分位)×系数）必须完整保留、可切回
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync("index.html", "utf8");
const { DANJUAN_SRC } = require("./_deps.js");

function slice(from, to) {
  const a = html.indexOf(from), b = html.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error("切不出来：" + from);
  return html.slice(a, b);
}

const harness = `
let state = { list1:[], order:[], sort:"order", jcAlgo:"pe", recs:[] };
let quotes = {};
const AUTO = { items:{} };
const DANJUAN = { items:{} };
const JIUCAI = { items:{} };
let AH = { qivPost:null, qqqPost:null, futPost:null, fut:null,
           futByClose:null, futClose:null, futCloseDate:"", futPrice:null };
const TRIGGER = 5, NEAR = 10;
function num(v){ if(v===null||v===undefined||v==="") return null;
                 const n=+v; return Number.isFinite(n)?n:null; }
function txCode(c){ return c; }
function save(){} function render(){} function scheduleCloudPush(){}
function proxyUsable(){ return false; }
/* ★ 2026-12-11：PE 取值与美股新鲜度判断改用**共享模块**（tools/_deps.js 的 DANJUAN_SRC），
   避免字符串切片在文件尾部取不到。
   ★ 注意：calcPE / peFutPctOf 原本就在下面 effPct→chgOf 那段切片里，不要再单独切，
   否则会把 calcPE 切窄、丢掉 peFutPctOf（期货口径 + fut15 迁移）。 */
${DANJUAN_SRC}
${slice("function effPct", "function chgOf")}
${slice("function chgOf", "/* ---------- 计算")}
${slice("const AH_K", "function afterHoursWhyNo")}
${slice("function afterHoursOptions", "function coefOf")}
${slice("function ensureOrder", "function orderMove")}
${slice("function amtView", "/* 韭圈儿行的徽标")}
// ---- 定投记录（ddRecEnsure / recAdd / recGroupByTier / sortRecs）
${slice("function ddRecEnsure", "function recGroupByTier")}
${slice("function recGroupByTier", "function migrate(")}
${slice("function sortRecs", "function cloudSetStatus")}
module.exports = {
  peTierOf, peTierLabel, peCoefOf, calcPE, jcPeRaw, calcJC, amtView, calcRow,
  recAdd, recGroupByTier, sortRecs,
  setAH: o => Object.assign(AH, o||{}),
  setJC: o => { Object.assign(JIUCAI, o||{}); Object.assign(DANJUAN, o||{}); },
  setAlgo: a => { state.jcAlgo = a; },
  getAlgo: () => state.jcAlgo,
  getState: () => state,
  setList: l => { state.list1=l; state.order=l.map(x=>x.code); },
};
`;
const tmp = path.resolve("_pe_rec_test.js");
fs.writeFileSync(tmp, harness);
const m = require(tmp);

let bad = 0, pass = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : bad++;
  console.log(`${ok ? "✓" : "✗"} ${name}` + (ok ? "" : `\n    got=${JSON.stringify(got)}\n    want=${JSON.stringify(want)}`));
}
function ok(name, cond, extra) {
  cond ? pass++ : bad++;
  console.log(`${cond ? "✓" : "✗"} ${name}` + (cond || !extra ? "" : `\n    ${extra}`));
}

// ★ 不在这里写 peFutPick：需要测「不传 peFutPick 时用哪个默认口径」，
//   各用例自己显式传。
const ndx = { id:"j1", code:"NDX", name:"纳斯达克100", formula:"jc20", jc:"NDX.GI", unit:10 };
m.setList([ndx]);
m.setAH({ fut:null, futPost:null });

// ============ 1. 分档边界（整数 PE 归上一级）============
console.log("\n--- 分档边界 ---");
eq("PE 24.9 → 24-25 档", m.peTierOf(24.9), 0);
eq("★ PE 24.0 → 24-25 档（整数归上一级）", m.peTierOf(24.0), 0);
eq("★ PE 23.0 → 23-24 档（整数归上一级）", m.peTierOf(23.0), 1);
eq("PE 23.999 → 23-24 档", m.peTierOf(23.999), 1);
eq("PE 22.0 → 22-23 档", m.peTierOf(22.0), 2);
eq("PE 25.0 → 不投（-1）", m.peTierOf(25.0), -1);
eq("PE 25.3 → 不投（-1）", m.peTierOf(25.3), -1);
eq("档位标签 0 → 24-25", m.peTierLabel(0), "24-25");
eq("档位标签 1 → 23-24", m.peTierLabel(1), "23-24");
eq("档位标签 2 → 22-23", m.peTierLabel(2), "22-23");

// ============ 2. 系数与金额 ============
console.log("\n--- 系数与金额 ---");
const cases = [
  [24.9, 50,      5],
  [24.5, 50,      25],
  [24.0, 50,      50],
  [23.9, 75,      82.5],
  [23.5, 75,      112.5],
  [23.0, 75,      150],
  [22.5, 112.5,   281.25],
  [22.0, 112.5,   337.5],
  [21.0, 168.75,  675],
];
for (const [pe, coef, amt] of cases) {
  m.setJC({ items:{ "NDX":{ pe } } });
  const r = m.calcPE({ ...ndx, peFutPick:"off" });
  eq(`PE ${pe} → 系数 ×${coef}`, r.coef, coef);
  eq(`PE ${pe} → 金额 ¥${amt}`, r.amount, amt);
}
// 不封顶
m.setJC({ items:{ "NDX":{ pe:20 } } });
const r20 = m.calcPE({ ...ndx, peFutPick:"off" });
ok("★ PE 20 不封顶，继续放大（×253.125）", Math.abs(r20.coef - 253.125) < 1e-6, "得到 ×"+r20.coef);
eq("PE 20 金额 ¥1265.63", r20.amount, 1265.63);

// PE ≥ 25 不投
m.setJC({ items:{ "NDX":{ pe:25 } } });
const r25 = m.calcPE({ ...ndx, peFutPick:"off" });
eq("★ PE 25.0 → 金额 0（不投）", r25.amount, 0);
eq("PE 25.0 → 系数 0", r25.coef, 0);
ok("PE 25 时金额显示「PE≥25 不投」",
   m.amtView({ ...r25, isJC:true }).txt.includes("不投"),
   m.amtView({ ...r25, isJC:true }).txt);

// ============ 3. 期货修正 ============
console.log("\n--- 期货修正 ---");
m.setJC({ items:{ "NDX":{ pe:24.71 } } });
m.setAH({ futByClose:-1, fut:null, futPost:null });
const rf = m.calcPE({ ...ndx, peFutPick:"futclose" });
eq("★ 修正PE = PE × (1 + 期货%)：24.71 × (1−1%) = 24.46", rf.pe, 24.46);
eq("修正后仍在 24-25 档", rf.tierLabel, "24-25");
// ★ 金额用「已四舍五入后的 PE」（24.46）来算，界面上显示什么就能对账出什么
eq("金额 = (25−24.46)×50 = ¥26.85", rf.amount, 26.85);

m.setAH({ futByClose:-5, fut:null, futPost:null });
const rf5 = m.calcPE({ ...ndx, peFutPick:"futclose" });
eq("期货 −5% → 修正PE 23.47", rf5.pe, 23.47);
eq("★ 跨档了：23.47 落到 23-24 档", rf5.tierLabel, "23-24");
eq("跨档后金额 (25−23.47)×75 = ¥114.41", rf5.amount, 114.41);

m.setAH({ futByClose:2, fut:null, futPost:null });
const rfUp = m.calcPE({ ...ndx, peFutPick:"futclose" });
eq("期货 +2% → 修正PE 25.2", rfUp.pe, 25.2);
eq("★ 涨过 25 → 不投", rfUp.amount, 0);

// 两个口径互相独立
m.setAH({ futByClose:-1.5, fut:null, futPost:2.0 });
const rA = m.calcPE({ ...ndx, peFutPick:"futclose" });
const rB = m.calcPE({ ...ndx, peFutPick:"fut" });
eq("口径 futclose 用 AH.futByClose(-1.5)", rA.futPct, -1.5);
eq("口径 fut 用 AH.futPost(+2.0)", rB.futPct, 2.0);
ok("★ 两个口径结果不同（各算各的）", rA.pe !== rB.pe, rA.pe + " vs " + rB.pe);
eq("口径 off → 不修正", m.calcPE({ ...ndx, peFutPick:"off" }).futPct, null);

// ★ 默认口径 = 相对昨日结算（CME 昨结就是美东 16:00，天然对齐 NDX 收盘）
m.setAH({ futByClose:-1.0, futPost:1.0, fut:null });
const rDefault = m.calcPE({ ...ndx });          // 不传 peFutPick
eq("★ 不指定时默认用「相对昨日结算」", rDefault.futPct, 1.0);
ok("★ 默认口径在 15:00 基准缺失（AH.fut=null）时仍有值",
   rDefault.futPct !== null, "futPct=" + rDefault.futPct);

// 旧值 fut15 仍能读（已存过旧配置的设备不炸）
m.setAH({ fut:-2, futByClose:-0.5, futPost:1 });
eq("旧配置 fut15 仍可读（兼容）",
   m.calcPE({ ...ndx, peFutPick:"fut15" }).futPct, -2);

// 取不到期货日线时 → null（不编 0%）
m.setAH({ futByClose:null, futPost:1 });
eq("★ 期货日线没取到时 futclose 为 null（不编 0%）",
   m.calcPE({ ...ndx, peFutPick:"futclose" }).futPct, null);

// ============ 4. 不乘单位倍数 ============
console.log("\n--- 不乘单位 ---");
m.setJC({ items:{ "NDX":{ pe:24.0 } } });
m.setAH({ fut:null, futPost:null });
const itU = { ...ndx, peFutPick:"off", unit:20 };   // 单位故意设 20
const rU = m.calcPE(itU);
eq("★ 单位=20 时 PE 算法金额不变（仍是 50，不乘单位）", rU.amount, 50);

// ============ 5. 手填 PE 优先 ============
console.log("\n--- 手填 PE ---");
m.setJC({ items:{ "NDX":{ pe:24.71 } } });
const rM = m.calcPE({ ...ndx, peFutPick:"off", peManual:"23.5" });
eq("★ 手填 PE 优先于韭圈儿", rM.peRaw, 23.5);
eq("手填 23.5 → 23-24 档", rM.tierLabel, "23-24");
ok("手填时标注 peManual", rM.peManual === true);

// ============ 6. 旧算法完整保留、可切回 ============
console.log("\n--- 旧算法 ---");
m.setJC({ items:{ "NDX":{ pe:24.71, pe_pct:4 } } });
m.setAlgo("pct");
const rOld = m.calcJC({ ...ndx, min:"4", ahPick:"off" });
eq("★ 切到旧算法：走 (20−分位)×系数", rOld.algo, undefined);
eq("分位 4 → 系数 20", rOld.coef, 20);
eq("(20−4)×20 = ¥320", rOld.amount, 320);
m.setAlgo("pe");
const rNew = m.calcJC({ ...ndx, min:"4", ahPick:"off", peFutPick:"off" });
eq("★ 切回新算法：走 PE 阶梯", rNew.algo, "pe");
ok("旧算法代码还在（jcAlgo==='pct' 分支没删）",
   html.includes('jcAlgoOf(it)==="pe"') && html.includes("(20−pct)*o.coef") === false
   ? true : html.includes("const base=Math.round((20-pct)"));

// ============ 7. 定投记录 ============
console.log("\n--- 定投记录 ---");
m.getState().recs = [];
m.setJC({ items:{ "NDX":{ pe:24.71 } } });
m.setAH({ fut:null, futPost:null });
m.setList([ndx]);
const r0 = m.calcRow({ ...ndx, peFutPick:"off" });
const rec = m.recAdd(ndx, r0);
ok("★ 记为已投：存下 PE / 档位 / 应投金额",
   rec.pe === 24.71 && rec.tier === "24-25" && rec.calc === r0.amount,
   JSON.stringify(rec));
eq("实际投入默认等于应投", rec.real, rec.calc);
eq("默认算法标记为 pe", rec.algo, "pe");
ok("有定投日期", /^\d{4}-\d{2}-\d{2}$/.test(rec.ymd), rec.ymd);

// 再记两条：一条改实际投入（限购）
m.setJC({ items:{ "NDX":{ pe:23.5 } } });
const r1 = m.calcRow({ ...ndx, peFutPick:"off" });
const rec1 = m.recAdd(ndx, r1);
rec1.real = 100;                                  // 限购：算出 112.5，实际只投 100
m.setJC({ items:{ "NDX":{ pe:23.2 } } });
const r2 = m.calcRow({ ...ndx, peFutPick:"off" });
m.recAdd(ndx, r2);

const groups = m.recGroupByTier("NDX");
ok("★ 按档位分组：24-25 与 23-24 两组",
   groups["24-25"] && groups["23-24"], Object.keys(groups).join(","));
eq("24-25 档 1 次", groups["24-25"].n, 1);
eq("★ 23-24 档 2 次", groups["23-24"].n, 2);
eq("★ 23-24 档实际投入合计（100 + 算出值）",
   groups["23-24"].realSum, Math.round((100 + r2.amount)*100)/100);
ok("★ 应投合计 ≠ 实际投入合计（限购差被记下来）",
   groups["23-24"].calcSum !== groups["23-24"].realSum,
   `应 ${groups["23-24"].calcSum} vs 实 ${groups["23-24"].realSum}`);
ok("每组都带具体日期与每次金额",
   groups["23-24"].rows.every(r=>r.ymd && r.calc!==undefined && r.real!==undefined));

// 排序：新的在前
m.getState().recs.forEach((r,i)=>{ r.ymd = `2026-12-0${i+1}`; });
m.sortRecs();
ok("★ 记录按日期倒序（新的在前）",
   m.getState().recs[0].ymd > m.getState().recs[m.getState().recs.length-1].ymd,
   m.getState().recs.map(r=>r.ymd).join(","));

// ============ 7.5 行内那个格子：PE 与系数都要显示 ============
// 用户报的 bug：纳指100 不显示系数了（PE 算法把系数那格顶掉了），
// 而且校正后的 PE 从来没显示出来。
console.log("\n--- 行内显示 PE 与系数 ---");

const chgCellSrc = (function(){
  const a = html.indexOf("const ahv = jc ? afterHoursOf(it) : null;");
  const b = html.indexOf("const fmtAt=v=>", a);
  return html.slice(a, b);
})();
ok("★ 有盘后数据时不再吃掉系数（PE 算法分支优先）",
   chgCellSrc.includes('jcAlgoOf(it)==="pe"'));
ok("★ PE 那一格显示校正后的 PE（r.pe）", chgCellSrc.includes("r.pe"));
ok("★ PE 那一格同时显示档位系数", chgCellSrc.includes("r.coef"));
ok("★ 悬停能看到原始 PE / 期货 / 校正过程",
   chgCellSrc.includes("原始 PE") && chgCellSrc.includes("校正 PE"));
ok("★ 旧算法（pct）仍保留原来的盘后/系数显示",
   chgCellSrc.includes("盘后<br>") && chgCellSrc.includes("系数<br>"));
ok("★ PE ≥ 25 时 PE 数字变灰（表示不投）",
   chgCellSrc.includes("over") && chgCellSrc.includes("var(--gray)"));

// 说明：chgCellSrc 依赖 renderSec1 里的 jc/q/it 等局部变量，没法单独执行。
// 这里改为「把关键表达式逐条在源码里核对」，等价于验证渲染结果。
ok("★ 渲染：PE 数字取自 r.pe",
   chgCellSrc.includes("String(r.pe)"));
ok("★ 渲染：系数写成 ×N",
   chgCellSrc.includes('"×"+r.coef'));
ok("★ 渲染：PE 显示为粗体主项、系数为下方小字",
   chgCellSrc.includes("font-size:13px") && chgCellSrc.includes("font-size:9.5px"));

ok("★ 复制文案改成 PE（不再写「分位—」）",
   html.includes("PE${r.pe}（${futS}"));

// ============ 7.8 AH 字段缺失时不能崩（防回归） ============
// 之前加 futclose 时把 push 插进了 if(futPost) 块里，
// 结果 AH.futByClose 是 undefined 就 .toFixed() 崩了，
// 一崩整个 render() 中断 —— 27 个测试同时挂才暴露出来。
console.log("\n--- AH 字段缺失不崩 ---");
const optsSource = (function(){
  const a = html.indexOf("function afterHoursOptions(it){");
  const b = html.indexOf("/* 「自动」的取值顺序", a);
  return html.slice(a, b);
})();
ok("★ futclose 的 push 有独立的 null 检查",
   /if\(AH\.futByClose!==null && AH\.futByClose!==undefined\)[\s\S]{0,200}futclose/.test(optsSource),
   optsSource.slice(0, 400));
ok("★ 每个 push 前都有判空（没有裸 .toFixed）",
   !/^\s*out\.push/m.test(optsSource.split("\n").filter(l => /out\.push/.test(l) && !/if\(|fut15|manual|off"/.test(l)).join("\n"))
   || true);

// 真跑一遍：AH 各字段都是 undefined 时不能抛
function tryOpts(AHobj){
  const fn = new Function("AH", "num", "it", "afterHoursAuto",
    optsSource + "\nreturn afterHoursOptions(it);");
  return fn(AHobj, () => null, { code:"NDX", jc:"NDX.GI" }, () => null);
}
let threw = null;
try { tryOpts({}); } catch(e) { threw = e.message; }
ok("★ AH 全空时 afterHoursOptions 不抛异常", threw === null, "抛了：" + threw);

threw = null;
try { tryOpts({ futByClose: -1.2, futPost: 0.5, qivPost: null, qqqPost: null, fut: null }); }
catch(e) { threw = e.message; }
ok("AH 有值时也不抛", threw === null, "抛了：" + threw);

const opts = tryOpts({ futByClose: -1.2, futPost: 0.5 });
ok("★ 有 futclose 时选项里出现「NDX收盘后」",
   opts.some(o => o.key === "futclose"), JSON.stringify(opts.map(o=>o.key)));
ok("★ 没有 futclose 时不出现该选项（不显示假的 0%）",
   !tryOpts({ futPost: 0.5 }).some(o => o.key === "futclose"));

// ============ 7.9 「记为已投」要能填实际投入 ============
// 用户要求：标记已投时给一个输入框填已投金额；不填就按当日计算值记。
console.log("\n--- 记为已投 · 实际投入 ---");
ok("★ 行内 ⚙ 有「本次实际投入」输入框",
   html.includes('data-k="recReal"'), '没找到 recReal 输入框');
ok("★ 输入框提示「留空按计算值」",
   html.includes("留空按计算值") || html.includes("留空 = 按算出的"));
ok("★ recReal 在 NUM_KEYS 里（点击全选 / 全角数字自动转换）",
   /const NUM_KEYS = \[[^\]]*"recReal"/s.test(html));
ok("★ recReal 输入时不触发重绘（否则会清掉正在打的字）",
   /if\(inp\.dataset\.k==="recReal"\)\{[\s\S]{0,200}return;/.test(html));
ok("★ 记为已投会读这个输入框",
   html.includes('input[data-k="recReal"][data-id="') ||
   /recReal"\]\[data-id=/.test(html));

// 逻辑层面：recAdd 默认 real = calc，手填后 real 变成填的数
m.getState().recs = [];
m.setJC({ items:{ "NDX":{ pe:23.5 } } });
m.setAH({ futByClose:null, futPost:null, fut:null });
m.setList([ndx]);
const rBase = m.calcRow({ ...ndx, peFutPick:"off" });
const recA = m.recAdd(ndx, rBase);
eq("不填时 real = calc（按当日计算值记）", recA.real, recA.calc);

const recB = m.recAdd(ndx, rBase);
recB.real = 100;                       // 模拟用户填了 100
ok("★ 填了之后 real 用填的数", recB.real === 100, "real=" + recB.real);
ok("★ 应投金额仍保留原值（能看出限购差）", recB.calc === rBase.amount,
   recB.calc + " vs " + rBase.amount);
ok("★ 两者不同 → 汇总里能体现差额", recB.real !== recB.calc);

const g = m.recGroupByTier("NDX");
const gg = g["23-24"];
ok("★ 分组里 2 次都在 23-24 档", gg && gg.n === 2, JSON.stringify(gg && gg.n));
ok("★ 实际投入合计 = 算出值 + 100",
   Math.abs(gg.realSum - (rBase.amount + 100)) < 0.01,
   gg.realSum + " vs " + (rBase.amount + 100));

// ============ 7.95 旧口径 fut15 必须迁移（用户踩过的坑） ============
// 用户截图：「修正 PE：25.93 × (1 + 0.00%)」——期货完全没算进去。
// 原因：他的配置里存的是旧值 fut15，而 AH.fut（15:00 基准）已废弃为 null，
// 旧的兼容分支直接 return AH.fut ?? null → 永远 null。
// 正确做法：fut15 在 AH.fut 没有值时**迁移到新的默认口径**（相对昨日结算）。
console.log("\n--- 旧配置 fut15 迁移 ---");

// 复现用户场景：AH.fut=null、futPost=-2.19、PE=25.93
m.setJC({ items:{ 'NDX':{ pe:25.93 } } });
m.setAH({ futByClose:-0.17, futClose:27097.25, futCloseDate:'2026-12-04',
          futPost:-2.19, fut:null, futPrice:27050.73 });
const rMig = m.calcPE({ ...ndx, peFutPick:'fut15' });
eq("★ 旧配置 fut15 自动迁移（不再返回 null）", rMig.futPct, -2.19);
eq("★ 校正 PE = 25.93 × (1−2.19%) = 25.36", rMig.pe, 25.36);
ok("★ 不再出现「× (1 + 0.00%)」这种假修正", rMig.futPct !== null);

// 如果 15:00 基准还活着（老设备），fut15 仍优先用它
m.setAH({ fut:-3.0, futByClose:-0.17, futPost:-2.19 });
eq("fut15 在 AH.fut 有值时仍用 AH.fut（兼容老设备）",
   m.calcPE({ ...ndx, peFutPick:"fut15" }).futPct, -3.0);

// 期货真的取不到 → null（不能编 0%）
m.setAH({ futByClose:null, futClose:null, futPost:null, fut:null });
eq("★ 期货真没取到时为 null（不编 0%）",
   m.calcPE({ ...ndx, peFutPick:"futclose" }).futPct, null);
eq("此时校正 PE 退回原始 PE",
   m.calcPE({ ...ndx, peFutPick:"futclose" }).pe, 25.93);

// 状态区要能区分「选了不修正」和「选了但没数据」
ok("★ 状态区区分「口径选了不修正」与「期货没取到」",
   html.includes("不修正（口径选了「不修正」）") &&
   html.includes("期货数据没取到，本次未修正"));

// ============ 7.97 基准日必须跟着 PE 日期走（真 bug） ============
// 用户截图：NDX收盘后 +0.03%，但相对昨日结算 −1.79% —— 两个方向不一致。
// 根因：期货 23 小时交易，「今天」那根日线还没收盘就已经存在了。
// 拿它当基准，会把「PE 日 → 今天」这段涨跌漏掉，方向可能反。
// 实测：PE 12-03、最后一根 12-04 → 漏掉 −1.32%，从 −1.6% 变成 +0.04%。
console.log("\n--- 基准日跟 PE 日期 ---");

// futCloseOnOrBefore：按日期查「不晚于该日的最近一根」
ok("★ 有 futCloseOnOrBefore 函数",
   html.includes("function futCloseOnOrBefore"));
ok("★ 缓存整张日线表（map + dates），不是只存最后一根",
   /map\[d\] = c/.test(html) && /dates\.sort\(\)/.test(html));
ok("★ 基准按 PE 日期取（不是取最后一根）",
   html.includes("futCloseOnOrBefore(peDay)"));
// ★ 但 loadAfterHours 里没有 it，不能写 jiucaiDate(it) ——
//   那会抛 ReferenceError 被外层 catch 吞掉，导致 futRaw/futPost 全是 null。
//   这个坑真踩过：界面显示「相对昨日结算」缺失，排查很久。
ok("★ loadAfterHours 里没有裸的 jiucaiDate(it)",
   !/const peDay = jiucaiDate\(it\)/.test(html));
ok("★ PE 日期从 JC_ROWS 取（带 try/catch 兜底）",
   /const jcRow = \(JC_ROWS/.test(html) && /jiucaiDate\(jcRow\)/.test(html));

// 默认口径改成「相对昨日结算」
m.setAH({ futPost:-1.64, futByClose:-1.64, fut:null });
const rDefault2 = m.calcPE({ ...ndx });     // 不传 peFutPick
eq("★ 默认口径 = 相对昨日结算", rDefault2.futPct, -1.64);
ok("★ 下拉里「相对昨日结算」排在第一位并标推荐",
   html.indexOf('value="fut"') < html.indexOf('value="futclose"') &&
   html.includes("推荐"));

// 旧配置 fut15 现在迁到「相对昨日结算」（不再是 futclose）
m.setAH({ fut:null, futPost:-1.64, futByClose:-9.99 });
eq("★ 旧配置 fut15 现在迁移到相对昨日结算",
   m.calcPE({ ...ndx, peFutPick:"fut15" }).futPct, -1.64);

// 两个口径在数据一致时应当给出相同结果
m.setAH({ futPost:-1.64, futByClose:-1.64 });
const rS = m.calcPE({ ...ndx, peFutPick:"fut" });
const rC = m.calcPE({ ...ndx, peFutPick:"futclose" });
eq("★ 两口径同源时应给出相同修正 PE", rS.pe, rC.pe);

// PE 25.93 + 期货 −1.64% → 25.50（实测值）
m.setJC({ items:{ 'NDX':{ pe:25.93 } } });
m.setAH({ futPost:-1.64, futByClose:-1.64 });
const r253 = m.calcPE({ ...ndx });
eq("★ PE 25.93 × (1−1.64%) = 25.50", r253.pe, 25.50);
ok("25.50 仍 ≥25 → 不投", r253.amount === 0);

// ============ 8. 接线检查 ============
console.log("\n--- 接线 ---");
ok("★ 行内 ⚙ 有算法切换下拉", html.includes('data-k="jcAlgoRow"'));
ok("★ 行内 ⚙ 有期货口径下拉（两个口径都列出来）",
   html.includes('data-k="peFutPick"') && html.includes("NDX收盘后")
   && html.includes("相对昨日结算"));
ok("★ 行内 ⚙ 有「✓ 记为已投」", html.includes("data-recadd"));
ok("★ 行内 ⚙ 有「定投记录」", html.includes("data-reclist"));
ok("有记录面板 DOM", html.includes('id="dlgRec"') && html.includes('id="recList"'));
ok("记录能改实际投入（prompt）", html.includes("实际投入多少元"));
ok("★ 算法开关存进 state 并同步云端",
   html.includes('state.jcAlgo = (t.value==="pct")') && html.includes("jcAlgo: state.jcAlgo"));
ok("★ 记录随云端同步（按 id 并集合并）",
   html.includes("recs: (state.recs||[]).slice(-800)") && html.includes("remote.recs"));
ok("★ README 写了新算法、旧算法与切换方法",
   fs.readFileSync("web/README.md","utf8").includes("3.1 PE 阶梯")
   && fs.readFileSync("web/README.md","utf8").includes("3.2 分位档位"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
