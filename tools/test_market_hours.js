// 按市场的交易时段 + 缓存判断（A股 / 港股 / 美股 各不相同）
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

// ============ ① 取出真实的 marketTrading 等函数 ============
const { PROFILE_SRC } = require("./_deps.js");
const src = PROFILE_SRC + slice("const MARKET_HOURS", "/* 批量取数：有代理/本地接口时一次问多个代码");
const F = new Function(src + `
return { MARKET_HOURS, marketTrading, anyMarketTrading, tradingNow, inRange };
`);
const M = F();

// 构造某个星期的某个时刻
function at(wd, hh, mm) {
  // 2026-12-07 是周一
  const base = new Date(2026, 11, 7);      // 周一
  const d = new Date(base);
  d.setDate(base.getDate() + (wd - 1));
  d.setHours(hh, mm, 0, 0);
  return d;
}

console.log("--- ① A股（周一~周五 09:30-11:30 / 13:00-15:00）---");
eq("周一 10:00 → 交易中", M.marketTrading("A", at(1, 10, 0)), true);
eq("周一 12:00 → 午休，不交易", M.marketTrading("A", at(1, 12, 0)), false);
eq("周一 14:00 → 交易中", M.marketTrading("A", at(1, 14, 0)), true);
eq("周一 15:30 → 收盘", M.marketTrading("A", at(1, 15, 30)), false);
eq("周六 10:00 → 周末不开盘", M.marketTrading("A", at(6, 10, 0)), false);

console.log("\n--- ② 港股（09:30-12:00 / 13:00-16:00）---");
eq("★ 周一 15:30 → 港股仍在交易（A股已收盘）", M.marketTrading("HK", at(1, 15, 30)), true);
eq("★ 周一 16:30 → 港股收盘", M.marketTrading("HK", at(1, 16, 30)), false);
eq("周一 11:45 → 港股仍在交易（A股午休）", M.marketTrading("HK", at(1, 11, 45)), true);
eq("周六 10:00 → 港股不开盘", M.marketTrading("HK", at(6, 10, 0)), false);

console.log("\n--- ③ 美股（北京 21:30-次日 06:00）---");
eq("★ 周一 23:00 → 美股交易中", M.marketTrading("US", at(1, 23, 0)), true);
eq("★ 周二 02:00 → 美股仍在交易（美东周一）", M.marketTrading("US", at(2, 2, 0)), true);
eq("★ 周二 02:00 那段，周一晚上是起点 → 有效", M.marketTrading("US", at(2, 4, 0)), true);
eq("周二 07:00 → 美股收盘", M.marketTrading("US", at(2, 7, 0)), false);
eq("周一 10:00 → 美股未开盘", M.marketTrading("US", at(1, 10, 0)), false);
eq("★ 周六 02:00 → 美股（美东周五晚）仍在交易", M.marketTrading("US", at(6, 2, 0)), true);
eq("周日 02:00 → 美股不开盘", M.marketTrading("US", at(7, 2, 0)), false);
eq("周六 23:00 → 美股不开盘", M.marketTrading("US", at(6, 23, 0)), false);

console.log("\n--- ④ anyMarketTrading 的合并 ---");
eq("★ 周一 15:30 → A股+美股都不开，但港股开 → true",
   M.anyMarketTrading(at(1, 15, 30)), true);
eq("★ 周一 20:00 → 全部收盘 → false",
   M.anyMarketTrading(at(1, 20, 0)), false);
eq("★ 周一 23:00 → 美股开 → true",
   M.anyMarketTrading(at(1, 23, 0)), true);
eq("周一 10:00 → A股开 → true", M.anyMarketTrading(at(1, 10, 0)), true);
// tradingNow() 不接受参数（内部用真实时间），所以只能验证它在同一时刻与
// anyMarketTrading() 结果一致 —— 不能传自定义时间比。
eq("tradingNow 与 anyMarketTrading 一致（此刻）",
   M.tradingNow(), M.anyMarketTrading());

console.log("\n--- ⑤ 源码接线 ---");
ok("★ 策略表里有三市场的交易时段（MARKET_HOURS 已改为从它读取）",
   /A:\s*\{[\s\S]{0,200}hours:\s*\[\[570, 690\], \[780, 900\]\]/.test(html) &&
   /HK:\s*\{[\s\S]{0,200}hours:\s*\[\[570, 720\], \[780, 960\]\]/.test(html) &&
   /US:\s*\{[\s\S]{0,200}hours:\s*\[\[1290, 1440\], \[0, 360\]\]/.test(html));
ok("★ cacheOk 按代码所属市场判断", html.includes("if(mktLive(c)) return age < 90000;"));
ok("★ 有 mktOpened（今天是否开过盘）", html.includes("const mktOpened = (c)=>"));
ok("★ mktOf 委托给 marketOf（唯一入口）",
   /const mktOf = \(c\)=> \(typeof marketOf === "function"\) \? marketOf\(c\) : "A";/.test(html));
ok("★ spotQuote 用 marketOpenedToday 判断 want8",
   /const want8 = marketOpenedToday\(codeMkt\) \?/.test(html));
ok("★ 注释写明了港股/美股收盘时间不同",
   html.includes("港股还在交易") && html.includes("美股更是晚上才开盘"));
ok("★ 注释写了夏令时处理", html.includes("夏令时"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
