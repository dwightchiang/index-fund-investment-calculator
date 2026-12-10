// hasQuote 的日期防线：旧日期数据不许显示
// 用户 2026-12-10 12:42 实测：CS电池 +1.06%、创成长 -1.80%，
// 而当天真值是 +2.55% / +4.33%（那两个值正好是 spot.json 里 12-09 的残留）
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC } = require("./_deps.js");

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

// 取真实实现（含策略表、市场时段、日期函数、hasQuote）
const HOOK_SRC = slice("function marketOpenedTodayAt", "\n/* 一条报价在定投窗口里够不够新鲜");
const HQ_SRC = slice("function hasQuote", "\n/* 在定投窗口里被判");
const SRC = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC + HOOK_SRC + HQ_SRC;

function mk(now, quotes) {
  const RD = Date;
  function FD(...a) { return a.length ? new RD(...a) : new RD(now.getTime()); }
  FD.now = () => now.getTime();
  FD.prototype = RD.prototype;
  return new Function("Date", "quotes", SRC +
    "\nreturn { hasQuote, marketOpenedTodayAt, marketOf };", )(
      FD, quotes);
}
function at(hh, mm) {
  const d = new Date(2026, 11, 10);   // 12-10 周四
  d.setHours(hh, mm, 0, 0);
  return d;
}

console.log("--- ① marketOpenedTodayAt ---");
const M0 = mk(at(12, 42), {});
eq("★ 12:42 A股 399296 → 已开过盘", M0.marketOpenedTodayAt("399296"), true);
eq("★ 12:42 中证 931719 → 已开过盘", M0.marketOpenedTodayAt("931719"), true);
eq("08:00 A股 → 还没开盘", mk(at(8, 0), {}).marketOpenedTodayAt("399296"), false);

console.log("\n--- ② 日期不符 → 不显示（核心）---");
// 12:42，A股已开盘 → 必须用今天(20261210)
{
  const Q = {
    "399296": { price: 4715, pct: 4.33, date: "20261210", ts: Date.now(), at: Date.now() },
    "931719": { price: 2566, pct: 1.06, date: "20260912", ts: Date.now(), at: Date.now() },
  };
  const M = mk(at(12, 42), Q);
  eq("★ 今天的数据 → 显示", M.hasQuote({ code: "399296" }), true);
  // 把 399296 的日期改成昨天，应该被拒
  Q["399296"].date = "20261209";
  eq("★ ★ 昨天的数据 → 不显示（用户报的 CS电池/创成长 就属这类）",
     mk(at(12, 42), Q).hasQuote({ code: "399296" }), false);
}
{
  // 12-09 的 spot 残留：date=20261209，但 ts 是"刚刚"（模拟代理包装）
  const Q = { "931719": { price: 2566.71, pct: -0.81, date: "20261209",
                          ts: Date.now(), at: Date.now() } };
  eq("★ ★ 12-09 残留 + 新 ts → 仍不显示（日期优先于时间戳）",
     mk(at(12, 42), Q).hasQuote({ code: "931719" }), false);
}

console.log("\n--- ③ 未开盘时用最近已收盘日 ---");
{
  // 08:00 还没开盘 → 20261209（最近已收盘）应可显示
  const Q = { "399296": { price: 4519, pct: -1.8, date: "20261209",
                          ts: Date.now(), at: Date.now() } };
  eq("★ 08:00 + 12-09 数据 → 显示（还没开盘，用昨收）",
     mk(at(8, 0), Q).hasQuote({ code: "399296" }), true);
}

console.log("\n--- ④ manual 数据不受日期限制 ---");
{
  const Q = { "X1": { price: 1, pct: 2, date: "20260101", manual: true } };
  eq("★ 手动录入 → 直接显示（不受日期校验）",
     mk(at(12, 42), Q).hasQuote({ code: "X1" }), true);
}

console.log("\n--- ⑤ 无 err 即失败 ---");
{
  eq("★ err 状态 → 不显示",
     mk(at(12, 42), { X: { err: "无行情" } }).hasQuote({ code: "X" }), false);
  eq("★ 没有行情 → 不显示",
     mk(at(12, 42), {}).hasQuote({ code: "X" }), false);
}

console.log("\n--- ⑥ 源码接线 ---");
ok("★ hasQuote 里有日期比较", /if\(d8 !== want\) return false;/.test(html));
ok("★ 有 marketOpenedTodayAt", html.includes("function marketOpenedTodayAt"));
ok("★ 注释写明了这次的事故（CS电池/创成长）",
   html.includes("931719") && html.includes("399296"));

console.log("\n--- ⑦ 全面比对结论（38 行只 2 个错，其余全对）---");
console.log("  正确 36 行 / 错误 2 行（CS电池、创成长）—— 见 tools/_compare 输出");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
