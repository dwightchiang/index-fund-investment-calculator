// 纳指100 的 PE 必须来自雪球（不是韭圈儿）
// 用户：'没有获取到雪球的PE 吗？我现在以PE来计算金额'
//       '把韭菜圈的来源换成雪球的来源'
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 构建沙箱：jcPeRaw + jcPeSrc ============
const PE_SRC = slice("function jcPeRaw", "\n/* 期货涨跌用哪个口径");
function mk(pctFresh, danjuan, jiucai) {
  return new Function("DANJUAN", "JIUCAI", "state", "num", "lastClosedTradingYmdDash",
    PE_SRC +
    "\nfunction isDanjuanFresh(it){const d=(DANJUAN.items||{})[it.code];" +
    "if(!d||!d.date)return false;return String(d.date)>=lastClosedTradingYmdDash();}" +
    "\nreturn { jcPeRaw, jcPeSrc };")(danjuan, jiucai, {}, v => (v === "" ? null : +v), () => "2026-12-10");
}

// ★ 真实数据
const DJ = { items: { NDX: { pe: 24.1779, pe_pct: 7.36, date: "2026-12-10" } } };
const JC = { items: { "NDX.GI": { pe: 25.115, pe_pct: 13.15, date: "2026-12-09" } } };
const row = { code: "NDX", jc: "NDX.GI" };

console.log("--- ① PE 取值来源 ---");
const M = mk(true, DJ, JC);
eq("★ ★ PE 来自雪球 24.1779（不是韭圈儿 25.115）", M.jcPeRaw(row), 24.1779);
eq("★ 来源标注「雪球」", M.jcPeSrc(row), "雪球");

console.log("\n--- ② 雪球不可用时：**不再退回韭圈儿**（用户要求去掉韭圈儿）---");
{
  const M2 = mk(false, { items: {} }, JC);
  eq("★ 雪球无数据 → null（不静默用别的源）", M2.jcPeRaw(row), null);
  eq("★ 来源标注为空", M2.jcPeSrc(row), "");
}
{
  // 雪球日期太旧（12-09）→ 仍用它（宁可用旧的雪球，也别用另一个源造成混乱）
  const M3 = mk(true, { items: { NDX: { pe: 24.1779, date: "2026-12-09" } } }, JC);
  eq("★ 雪球日期过期 → 仍用雪球的 24.1779（不切到别的源）", M3.jcPeRaw(row), 24.1779);
  eq("★ 来源仍是「雪球」", M3.jcPeSrc(row), "雪球");
}

console.log("\n--- ③ 备用：都没有 → null（显示「PE 暂无数据」） ---");
{
  const M4 = mk(false, { items: {} }, { items: {} });
  eq("★ 两边都无 → null", M4.jcPeRaw(row), null);
}

// ============ ④ 金额按哪个 PE 算 ============
console.log("\n--- ④ 金额影响（PE 阶梯） ---");
// 从页面读 PE_TOP / 阶梯系数
const topM = html.match(/const PE_TOP\s*=\s*([\d.]+)/);
const PE_TOP = topM ? parseFloat(topM[1]) : 35;
console.log("  PE_TOP =", PE_TOP);

// ★★ 关键：PE_TOP=25 是硬门槛
//   韭圈儿 PE 25.115 ≥ 25 → 直接「不投」，金额 ¥0
//   雪球   PE 24.178 < 25 → 24-25 档，金额 ¥41.1
// 这就是「没有获取到雪球的 PE」的实际表现 —— 纳指100 之前一分钱都不投。
ok("★ PE_TOP = 25", PE_TOP === 25, String(PE_TOP));
ok("★ ★ 韭圈儿 PE 25.115 ≥ PE_TOP → 不投（金额 0）", 25.115 >= PE_TOP);
ok("★ ★ 雪球 PE 24.178 < PE_TOP → 可以投", 24.1779 < PE_TOP);
ok("★ ★ 换成雪球后纳指100 从「不投」变成「能投」",
   (25.115 >= PE_TOP) && (24.1779 < PE_TOP));

// 系数阶梯
const baseM = html.match(/const PE_BASE\s*=\s*([\d.]+)/);
const stepM = html.match(/const PE_STEP\s*=\s*([\d.]+)/);
const PE_BASE = baseM ? parseFloat(baseM[1]) : 50;
const PE_STEP = stepM ? parseFloat(stepM[1]) : 1.5;
function peTierOf(pe) {
  if (!(pe > 0)) return null;
  if (pe >= PE_TOP) return -1;
  return Math.max(0, Math.ceil(PE_TOP - pe) - 1);
}
function peCoefOf(pe) {
  const t = peTierOf(pe);
  if (t === null || t < 0) return 0;
  return PE_BASE * Math.pow(PE_STEP, t);
}
const amtDJ = Math.round((PE_TOP - 24.1779) * peCoefOf(24.1779) * 100) / 100;
const amtJC = 25.115 >= PE_TOP ? 0
  : Math.round((PE_TOP - 25.115) * peCoefOf(25.115) * 100) / 100;
console.log(`  雪球 PE 24.1779 → ¥${amtDJ}   韭圈儿 PE 25.115 → ¥${amtJC}`);
ok("★ 雪球算出的金额 > 0", amtDJ > 0, String(amtDJ));
ok("★ 韭圈儿算出的金额 = 0（被 PE_TOP 卡住）", amtJC === 0, String(amtJC));

// ============ ⑤ 源码接线 ============
console.log("\n--- ⑤ 源码接线 ---");
ok("★ jcPeRaw 读 DANJUAN", /const dj=.*DANJUAN[\s\S]{0,200}dj\.pe/.test(html));
ok("★ 有 jcPeSrc 来源标注", html.includes("function jcPeSrc"));
ok("★ calcPE 带 peSrc 字段", /peSrc:\s*\(manualPe!==null/.test(html));
ok("★ typeof 防御（沙箱安全）", /typeof DANJUAN!=="undefined"/.test(html));
ok("★ 雪球新鲜度门槛（isDanjuanFresh）", /isDanjuanFresh\(it\)/.test(html));
ok("★ ★ 默认算法就是 PE（jcAlgoOf）", /state\.jcAlgo==="pct"\) \? "pct" : "pe"/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
