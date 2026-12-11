// 市场策略表：A股 / 港股 / 美股 的逻辑彻底分开
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { PROFILE_SRC } = require("./_deps.js");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const M = new Function(PROFILE_SRC +
  "\nreturn { MARKET_PROFILE, marketOf, profileOf };")();

// ============ ① 策略表存在且三个市场都有 ============
console.log("--- ① 策略表 ---");
ok("★ 有 MARKET_PROFILE", !!M.MARKET_PROFILE);
["A", "HK", "US"].forEach(k => {
  ok(`★ 有 ${k} 市场配置`, !!M.MARKET_PROFILE[k]);
});

// ============ ② 各市场参数不同（这是重点） ============
console.log("\n--- ② 三市场参数确实不同 ---");
const A = M.MARKET_PROFILE.A, HK = M.MARKET_PROFILE.HK, US = M.MARKET_PROFILE.US;

eq("★ A股公式 plain", A.formula, "plain");
eq("★ 港股公式 minOfPePbPs", HK.formula, "minOfPePbPs");
eq("★ 美股公式 jc20", US.formula, "jc20");
ok("★ 三个公式互不相同", new Set([A.formula, HK.formula, US.formula]).size === 3);

// 交易时段
eq("A股 09:30-11:30 / 13:00-15:00", A.hours, [[570, 690], [780, 900]]);
eq("港股 09:30-12:00 / 13:00-16:00", HK.hours, [[570, 720], [780, 960]]);
eq("美股 21:30-次日06:00", US.hours, [[1290, 1440], [0, 360]]);
ok("★ 港股收盘比 A 股晚（16:00 vs 15:00）",
   HK.hours[1][1] > A.hours[1][1]);
ok("★ 港股午休起点比 A 股晚（12:00 vs 11:30）",
   HK.hours[0][1] > A.hours[0][1]);

// 定投窗口：只有 A 股有
ok("★ A股有定投窗口", !!A.dcaWindow);
eq("  窗口是 14:40-15:00", A.dcaWindow, { startHm: 1440, endHm: 1500 });
eq("★ 港股没有定投窗口", HK.dcaWindow, null);
eq("★ 美股没有定投窗口", US.dcaWindow, null);

// 数据源
eq("★ A股分位来源 manual/auto/last", A.pctSources, ["manual", "auto", "last"]);
eq("★ 港股分位来源含 bfw", HK.pctSources, ["manual", "bfw", "last"]);
eq("★ 美股分位来源含 danjuan", US.pctSources, ["manual", "danjuan", "last"]);
ok("★ 三个市场的分位来源各不相同",
   new Set([A.pctSources.join(), HK.pctSources.join(), US.pctSources.join()]).size === 3);

// 新鲜度规则
eq("★ A股分位要求最近已收盘", A.pctFreshRule, "lastClosed");
eq("★ 港股同样", HK.pctFreshRule, "lastClosed");
eq("★ 美股只需前一交易日", US.pctFreshRule, "prevTradingDay");

// 都有说明文字
["A", "HK", "US"].forEach(k => {
  ok(`★ ${k} 有 note 说明`, typeof M.MARKET_PROFILE[k].note === "string"
     && M.MARKET_PROFILE[k].note.length > 5);
});

// ============ ③ marketOf 唯一入口 ============
console.log("\n--- ③ marketOf 判定 ---");
eq("399997 → A", M.marketOf("399997"), "A");
eq("931139 → A", M.marketOf("931139"), "A");
eq("1B0932 → A", M.marketOf("1B0932"), "A");
eq("980138 → A", M.marketOf("980138"), "A");
eq("★ H11136 → A（华证，国内指数，不能当港股）", M.marketOf("H11136"), "A");
eq("★ H11059 → A（华证）", M.marketOf("H11059"), "A");
eq("HSTECH → HK", M.marketOf("HSTECH"), "HK");
eq("HS2083 → HK", M.marketOf("HS2083"), "HK");
eq("NDX → US", M.marketOf("NDX"), "US");
eq("QQQ → US", M.marketOf("QQQ"), "US");
eq("KWEB → US", M.marketOf("KWEB"), "US");
eq("空 → A", M.marketOf(""), "A");
eq("小写 hstech → HK", M.marketOf("hstech"), "HK");

// ============ ④ profileOf ============
console.log("\n--- ④ profileOf ---");
eq("399997 → A股策略", M.profileOf("399997").id, "A");
eq("HSTECH → 港股策略", M.profileOf("HSTECH").id, "HK");
eq("NDX → 美股策略", M.profileOf("NDX").id, "US");
ok("★ 未知代码兜底到 A股", !!M.profileOf("XXX999").formula);

// ============ ⑤ 消除重复：三份正则合并成一份 ============
console.log("\n--- ⑤ 消除重复判断 ---");
ok("★ mktOfCode 委托给 marketOf",
   /function mktOfCode\(code\)\{\s*\n\s*return \(typeof marketOf === "function"\) \? marketOf\(code\) : "A";/.test(html));
ok("★ isOverseas 委托给 marketOf",
   /function isOverseas\(it\)\{[\s\S]{0,260}marketOf\(c\)/.test(html));
ok("★ MARKET_HOURS 从策略表读（getter）",
   /get A\(\)\s*\{\s*return \(MARKET_PROFILE\.A/.test(html));
ok("★ needFreshQuoteFor 用 profileOf",
   /const prof = \(typeof profileOf === "function"\) \? profileOf\(code\)/.test(html));
ok("★ 定投窗口从策略表读（不再硬编码 inDcaWindow）",
   /if\(prof\.dcaWindow\)\{/.test(html));

// 只剩一处市场正则
const regexes = (html.match(/\/\^\(HSTECH\|HS2083\)/g) || []).length;
ok("★ 市场正则只剩定义处（其它已委托 marketOf）", regexes <= 3, `出现 ${regexes} 次`);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
