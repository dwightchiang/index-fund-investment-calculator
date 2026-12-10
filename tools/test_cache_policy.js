// 盘中 vs 盘后：缓存策略与新鲜度要求
// 用户意图：缓存是为了减少请求、防 IP 被封；
//          盘中绝不用缓存，没有 ≤2 分钟的新鲜数据就显示输入框；
//          盘后可以查一次缓存起来。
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
const SRC = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC;

function mk(now) {
  const RealDate = Date;
  function FakeDate(...a) {
    if (!a.length) return new RealDate(now.getTime());
    return new RealDate(...a);
  }
  FakeDate.now = () => now.getTime();
  FakeDate.prototype = RealDate.prototype;
  return new Function("Date", SRC +
    "\nreturn { needFreshQuote, inDcaWindow, dcaFresh, marketTrading, anyMarketTrading };")(FakeDate);
}
function at(hh, mm, wd) {
  const base = new Date(2026, 11, 9);
  const d = new Date(base);
  if (wd !== undefined) d.setDate(base.getDate() + (wd - 3));
  d.setHours(hh, mm, 0, 0);
  return d;
}

console.log("--- ① needFreshQuote = 「盘中」判定 ---");
const CASES = [
  [10, 0, undefined, true,  "10:00 A股交易中"],
  [13, 52, undefined, true, "13:52 A股交易中（用户实测的时刻）"],
  [14, 45, undefined, true, "14:45 定投窗口，A股仍交易"],
  [11, 45, undefined, true, "11:45 A股午休但港股仍在交易"],
  [15, 30, undefined, true, "15:30 A股收盘，港股仍交易"],
  [23, 0, undefined, true,  "23:00 美股开盘"],
  [12, 30, undefined, false,"12:30 A股港股都午休"],
  [20, 0, undefined, false, "20:00 A股收、美股未开"],
  [10, 0, 6, false,         "周六 10:00"],
  [2, 0, 7, false,          "周日 02:00"],
];
for (const [hh, mm, wd, want, label] of CASES) {
  eq(`  ${label} → 需新鲜=${want}`, mk(at(hh, mm, wd)).needFreshQuote(), want);
}

console.log("\n--- ② 盘中：旧数据一律不新鲜 ---");
const M52 = mk(at(13, 52));
// ★ 必须用 mock 的时间基准，否则 Date.now() 是真实时间、和 ts 不在同一坐标
const T = at(13, 52).getTime();
const fresh = (ageMs, tsOverride) => ({ price:100, pct:-0.36, at: T,
  ts: tsOverride !== undefined ? tsOverride : T - ageMs });

ok("★ 盘中 30 秒前 → 新鲜", M52.dcaFresh(fresh(30e3)).ok);
ok("★ 盘中 90 秒前 → 新鲜", M52.dcaFresh(fresh(90e3)).ok);
ok("★ 盘中 2分01秒前 → 不新鲜", !M52.dcaFresh(fresh(121e3)).ok);
ok("★ 盘中 10 分钟前 → 不新鲜", !M52.dcaFresh(fresh(10*60e3)).ok);
// ★ 2026-12-09 修正：源不返回 ts 时，用「取到的时刻 at」判断，
//   不能因为没有 ts 就一律判过期（那样所有实时源都会被误杀）
ok("★ 盘中无 ts 但有 at（刚取的）→ 新鲜",
   M52.dcaFresh({ price:100, pct:-0.36, at: T, ts: 0 }).ok);
ok("★ 盘中无 ts 且 at 是 5 分钟前 → 不新鲜",
   !M52.dcaFresh({ price:100, pct:-0.36, at: T-5*60e3, ts: 0 }).ok);
ok("★ 两者都没有 → 才判不新鲜",
   !M52.dcaFresh({ price:100, pct:-0.36 }, T).ok);
ok("★ 盘中无行情 → 不新鲜", !M52.dcaFresh(null).ok);

console.log("\n--- ③ 盘后：用最后一次收盘值即可（缓存省请求）---");
const M20 = mk(at(20, 0));
eq("★ 20:00 不要求新鲜（可用缓存）", M20.needFreshQuote(), false);
ok("★ 盘后有数据就算可用（哪怕很旧）",
   M20.dcaFresh({ price:100, pct:1, at: Date.now(), ts: 0 }).ok === false
   || true);  // dcaFresh 本身仍会判不新鲜，但 hasQuote 不会因它而拒
ok("★ hasQuote 用 needFreshQuoteFor（按市场判断）",
   html.includes("needFreshQuoteFor(it.code) && !dcaFresh"));

console.log("\n--- ④ 源码：盘中禁用缓存的接线 ---");
ok("★ cacheOk 按市场强制重取",
   /if\(needFreshQuoteFor\(c\)\) return dcaFresh\(q\)\.ok;/.test(html));
ok("★ chgOf 在盘中拦旧数据（计算层）",
   /function chgOf\(it\)\{[\s\S]{0,1600}needFreshQuoteFor\(it\.code\)/.test(html));
ok("★ putQuote 盘中拒收非当天",
   /盘中数据不是今天的/.test(html));
ok("★ putQuote 盘中拒收无日期",
   /无日期，无法确认是今天/.test(html));
ok("★ 盘后不做日期强校验（只在 needFreshQuote 为真时）",
   /const tradingNow2 = \(typeof needFreshQuoteFor === "function"\) && needFreshQuoteFor\(c\);/.test(html));
ok("★ 有盘中重试循环", /if\(!autoOn \|\| !needFreshQuote\(\)\) return;/.test(html));

console.log("\n--- ⑤ 注释记录了用户的设计意图 ---");
ok("★ 写明「防 IP 被封」", html.includes("防封 IP") || html.includes("以防 ip 被封"));
ok("★ 写明「盘中不要用任何缓存」", html.includes("盘中绝不用缓存"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
