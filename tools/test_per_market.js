// 分市场新鲜度判断（23:14 美股在交易，但 A 股已收盘）
// 用户 23:14 反馈：盘后大部分指数明明拿到过数据却显示待填
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC  } = require("./_deps.js");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}
const SRC = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC +
            slice("function mktOfCode", "\n/* 一条报价在定投窗口里够不够新鲜");

function mk(now) {
  const RealDate = Date;
  function FakeDate(...a) {
    if (!a.length) return new RealDate(now.getTime());
    return new RealDate(...a);
  }
  FakeDate.now = () => now.getTime();
  FakeDate.prototype = RealDate.prototype;
  return new Function("Date", SRC +
    "\nreturn { mktOfCode, needFreshQuoteFor, needFreshQuote, marketTrading, anyMarketTrading, inDcaWindow };")(FakeDate);
}
function at(hh, mm, wd) {
  const base = new Date(2026, 11, 9);   // 周三
  const d = new Date(base);
  if (wd !== undefined) d.setDate(base.getDate() + (wd - 3));
  d.setHours(hh, mm, 0, 0);
  return d;
}

console.log("--- ① mktOfCode 市场识别 ---");
eq("399997 → A", mk(at(10,0)).mktOfCode("399997"), "A");
eq("1B0932 → A", mk(at(10,0)).mktOfCode("1B0932"), "A");
eq("H11136 → A（华证属于A股）", mk(at(10,0)).mktOfCode("H11136"), "A");
eq("HSTECH → HK", mk(at(10,0)).mktOfCode("HSTECH"), "HK");
eq("HS2083 → HK", mk(at(10,0)).mktOfCode("HS2083"), "HK");
eq("NDX   → US", mk(at(10,0)).mktOfCode("NDX"), "US");
eq("QQQ   → US", mk(at(10,0)).mktOfCode("QQQ"), "US");

console.log("\n--- ② ★ 核心场景：23:14（美股开着，A股/港股已收盘）---");
const M = mk(at(23, 14));
eq("  全局 needFreshQuote() = true（美股在交易）", M.needFreshQuote(), true);
eq("★ A股指数 399997    → 不需要新鲜", M.needFreshQuoteFor("399997"), false);
eq("★ A股指数 1B0932    → 不需要新鲜", M.needFreshQuoteFor("1B0932"), false);
eq("★ A股指数 H11136    → 不需要新鲜", M.needFreshQuoteFor("H11136"), false);
eq("★ 港股 HSTECH       → 不需要新鲜", M.needFreshQuoteFor("HSTECH"), false);
eq("★ 美股 NDX          → 需要新鲜", M.needFreshQuoteFor("NDX"), true);

console.log("\n--- ③ 其它时段 ---");
const M2 = mk(at(10, 0));    // A股交易中
eq("10:00 A股指数 → 需新鲜", M2.needFreshQuoteFor("399997"), true);
eq("10:00 港股     → 需新鲜", M2.needFreshQuoteFor("HSTECH"), true);
eq("10:00 美股     → 不需新鲜", M2.needFreshQuoteFor("NDX"), false);

const M3 = mk(at(15, 30));   // A股收盘、港股还开着
eq("15:30 A股指数 → 不需新鲜", M3.needFreshQuoteFor("399997"), false);
eq("15:30 港股     → 需新鲜", M3.needFreshQuoteFor("HSTECH"), true);

const M4 = mk(at(14, 50));   // 定投窗口
eq("★ 14:50 A股指数 → 强制需新鲜（用户要求）", M4.needFreshQuoteFor("399997"), true);

const M5 = mk(at(2, 0, 4));  // 周四凌晨，美股开
eq("02:00 美股 → 需新鲜", M5.needFreshQuoteFor("NDX"), true);
eq("02:00 A股  → 不需新鲜", M5.needFreshQuoteFor("399997"), false);

const M6 = mk(at(12, 30));   // 双午休
eq("12:30 A股 → 不需新鲜", M6.needFreshQuoteFor("399997"), false);
eq("12:30 港股 → 不需新鲜", M6.needFreshQuoteFor("HSTECH"), false);

console.log("\n--- ④ 源码接线 ---");
ok("★ 有 needFreshQuoteFor", html.includes("function needFreshQuoteFor(code, now)"));
ok("★ 有 mktOfCode", html.includes("function mktOfCode(code)"));
ok("★ hasQuote 用按市场版本", html.includes("needFreshQuoteFor(it.code) && !dcaFresh"));
ok("★ chgOf 用按市场版本",
   /function chgOf\(it\)\{[\s\S]{0,1600}needFreshQuoteFor\(it\.code\)/.test(html));
ok("★ cacheOk 用按市场版本", /if\(needFreshQuoteFor\(c\)\) return dcaFresh\(q\)\.ok;/.test(html));
ok("★ putQuote 闸门用按市场版本",
   /const tradingNow2 = \(typeof needFreshQuoteFor === "function"\) && needFreshQuoteFor\(c\);/.test(html));
ok("★ 全局版本保留（刷新调度用）", html.includes("function needFreshQuote(now)"));
ok("★ 注释写明了 23:14 的坑", html.includes("23:14") && html.includes("美股在交易"));

console.log("\n--- ⑤ 重试成功后如实报告 ---");
ok("★ 检查 putQuote 返回值", /const accepted = putQuote\(diagCode, r\);/.test(html));
ok("★ 被拦时说明原因", html.includes("取到了数据，但被校验拦下"));
ok("★ 只有 accepted 才说成功", /if\(accepted\)\{[\s\S]{0,1600}拿到数据了/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
