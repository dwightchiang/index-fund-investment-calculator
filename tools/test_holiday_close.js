// ★ 2026-12-24（用户）：交易所节假日 / 半日市识别 ——
//   「因圣诞节，港股12月24日下午及12月25日休市。应该要判断这种现象，
//    至少要保留上午收盘的数据，并提醒已过期，港交所停止交易。」
// 覆盖链路：MKT_HOLIDAYS 登记表 → mktSessionsOf → marketTrading /
//   marketOpenedTodayAt / lastClosedTradingYmdDash(HK口径) / tradingAgeMs /
//   dcaFresh（上午收盘快照休市期间仍可用）/ pctAdoptLive（手填涨跌
//   不再被 60 秒定时器在冻结数据时清掉）。
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC, slice } = require("./_deps.js");
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// pctAdoptLive → snapDefaultName 之间是独立函数（切片锚点，勿改名）
const PCT_SRC = slice("function pctAdoptLive", "function snapDefaultName");
const src = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC + PCT_SRC;

function mk(now, quotes, state){
  /* marketTrading / marketOpenedTodayAt 会直接对传入的 now 调 .getHours()，
     必须是 Date 对象；这里统一归一，数字时间戳也兼容 */
  const nd = (now instanceof Date) ? now : new Date(now);
  const RD = Date;
  function FD(...a){ return a.length ? new RD(...a) : new RD(nd.getTime()); }
  FD.now = () => nd.getTime();
  FD.prototype = RD.prototype;
  return new Function("Date", "state", "quotes", src +
    "\nreturn { marketTrading, marketOpenedTodayAt, lastClosedTradingYmdDash," +
    " tradingAgeMs, dcaFresh, mktSessionsOf, needFreshQuoteFor, pctAdoptLive };")(
      FD, state || {}, quotes || {});
}
/* 2026-12-24 = 周四。dayOffset：0=周四 1=周五 2=周六 4=周一 8=2027-01-01 */
function at(hh, mm, ss, dayOffset){
  return new Date(2026, 11, 24 + (dayOffset || 0), hh, mm, ss || 0, 0).getTime();
}
const dt = (hh, mm, ss, d) => new Date(at(hh, mm, ss, d));
const MIN = 60 * 1000;

const M = mk(at(12, 0, 0), {}, {});   // FD 兜底时刻；pctAdoptLive 用例单独 mk

console.log("--- ① marketTrading：登记时段 / 全天休市 / 半日市 ---");
eq("★ 12-24 10:00 港股（半日市上午场）→ 交易中", M.marketTrading("HK", dt(10,0,0)), true);
eq("★ ★ 12-24 14:00 港股（半日市下午）→ 已停止交易", M.marketTrading("HK", dt(14,0,0)), false);
eq("★ ★ 12-25 10:00 港股（圣诞全休）→ false", M.marketTrading("HK", dt(10,0,0,1)), false);
eq("★ 12-25 10:00 A股（不登记 = 照常）→ true", M.marketTrading("A", dt(10,0,0,1)), true);
eq("★ 12-28 10:00 港股（恢复交易）→ true", M.marketTrading("HK", dt(10,0,0,4)), true);
eq("★ ★ 12-25 22:00 美股（ET 圣诞，夜盘休）→ false", M.marketTrading("US", dt(22,0,0,1)), false);
eq("★ 12-25 01:00 美股（凌晨场属 ET12-24，提前 02:00 收）→ true", M.marketTrading("US", dt(1,0,0,1)), true);
eq("★ 12-26 01:00 美股（ET 圣诞 → 凌晨场休）→ false", M.marketTrading("US", dt(1,0,0,2)), false);
eq("★ 2027-01-01 01:00 美股（凌晨场属 ET12-31 全日）→ true", M.marketTrading("US", dt(1,0,0,8)), true);
eq("★ 2027-01-01 10:00 港股（元旦休）→ false", M.marketTrading("HK", dt(10,0,0,8)), false);
eq("★ 2027-01-01 10:00 A股（元旦休）→ false", M.marketTrading("A", dt(10,0,0,8)), false);

console.log("\n--- ② mktSessionsOf：登记表直查 ---");
eq("★ mktSessionsOf(HK, 12-24) → [[570,720]]", M.mktSessionsOf("HK", dt(10,0,0)), [[570,720]]);
eq("★ mktSessionsOf(HK, 12-25) → []（全天休市）", M.mktSessionsOf("HK", dt(10,0,0,1)), []);
eq("★ mktSessionsOf(HK, 12-28) → null（未登记 → 平常日）", M.mktSessionsOf("HK", dt(10,0,0,4)), null);
eq("★ mktSessionsOf(A, 12-25) → null（A股不登记 → 照常）", M.mktSessionsOf("A", dt(10,0,0,1)), null);

console.log("\n--- ③ marketOpenedTodayAt：今天是否开过盘 ---");
eq("★ 12-24 14:00 恒生科技 → 开过盘（上午场算）", M.marketOpenedTodayAt("HSTECH", dt(14,0,0)), true);
eq("★ 12-25 10:00 恒生科技 → 没开过（全休）", M.marketOpenedTodayAt("HSTECH", dt(10,0,0,1)), false);
eq("★ 12-28 08:00 恒生科技 → 还没开盘", M.marketOpenedTodayAt("HSTECH", dt(8,0,0,4)), false);
eq("★ 12-25 10:00 A股 399296 → 照常开过盘", M.marketOpenedTodayAt("399296", dt(10,0,0,1)), true);

console.log("\n--- ④ lastClosedTradingYmdDash：最近已收盘交易日（港交所口径） ---");
eq("★ 12-24 14:00 HK → 2026-12-24（半日市收盘+10分钟即今天）",
   M.lastClosedTradingYmdDash(at(14,0,0), "HK"), "2026-12-24");
eq("★ 12-24 12:15 HK → 2026-12-24（缓冲线 12:10 已过）",
   M.lastClosedTradingYmdDash(at(12,15,0), "HK"), "2026-12-24");
eq("★ 12-24 12:05 HK → 2026-12-23（未到缓冲线，仍算昨日）",
   M.lastClosedTradingYmdDash(at(12,5,0), "HK"), "2026-12-23");
eq("★ ★ 12-25 10:00 HK → 2026-12-24（休市日回退到上午收盘日）",
   M.lastClosedTradingYmdDash(at(10,0,0,1), "HK"), "2026-12-24");
eq("★ 12-28 08:00 HK → 2026-12-24（周一开盘前仍是 12-24）",
   M.lastClosedTradingYmdDash(at(8,0,0,4), "HK"), "2026-12-24");
eq("★ 12-25 20:00 缺省（A股）口径 → 2026-12-25（A股照常）",
   M.lastClosedTradingYmdDash(at(20,0,0,1)), "2026-12-25");
eq("★ 2027-01-01 20:00 缺省（A股）口径 → 2026-12-31（跳过登记的休市日）",
   M.lastClosedTradingYmdDash(at(20,0,0,8)), "2026-12-31");

console.log("\n--- ⑤ tradingAgeMs：休市时段不计入行情年龄 ---");
eq("★ ★ 12-24 11:59:59 → 14:00 = 1 秒（下午休市不计）",
   M.tradingAgeMs(at(11,59,59), at(14,0,0), "HK"), 1000);
eq("★ 12-24 14:00 → 12-25 10:00 = 0（休市不计龄）",
   M.tradingAgeMs(at(14,0,0), at(10,0,0,1), "HK"), 0);
eq("★ 12-25 00:30 → 02:00 美股凌晨场 = 90 分钟（登记 [0,120]）",
   M.tradingAgeMs(at(0,30,0,1), at(2,0,0,1), "US"), 90*MIN);

console.log("\n--- ⑥ dcaFresh：上午收盘的快照休市期间仍可用 ---");
const qUser = { price: 3621.78, prev: 3592.58, pct: 0.8128,
                ts: at(11,59,59), at: at(11,59,59), date: "20261224" };
ok("★ ★ 12-24 14:00 看 11:59:59 快照（半日市，开盘年龄 1 秒）→ 显示数值",
   M.dcaFresh(qUser, at(14,0,0), "HSTECH").ok);
ok("★ ★ 12-25 10:00 看同一快照（圣诞休市，年龄仍 1 秒）→ 显示数值",
   M.dcaFresh(qUser, at(10,0,0,1), "HSTECH").ok);
ok("★ 12-24 盘中 11:50 看 10:00 快照（开盘 110 分钟）→ 过期",
   !M.dcaFresh({ price:1, pct:1, ts: at(10,0,0), at: at(10,0,0) }, at(11,50,0), "HSTECH").ok);

console.log("\n--- ⑦ pctAdoptLive：60 秒定时器不再清掉有用的手填涨跌 ---");
function adoptCase(nowTs, q){
  const st = { list1: [{ code:"HSTECH", mpct:1.23, mpctDay:"2026-12-24" }], list2: [] };
  const M2 = mk(nowTs, { HSTECH: q }, st);
  const n = M2.pctAdoptLive();
  return { n, mpct: st.list1[0].mpct };
}
// ⑦-1 盘中但行情过期（数据源冻结）→ 手填必须保留（用户本轮核心诉求）
{
  const r = adoptCase(at(11,50,0), { price:1, pct:0.5, ts:at(10,0,0), at:at(10,0,0), date:"20261224" });
  eq("★ ★ 盘中但行情过期 → 手填保留、定时器不清（n=0）", [r.n, r.mpct], [0, 1.23]);
}
// ⑦-2 盘中且行情新鲜 → 实时值生效，手填让位（2026-12-21 语义）
{
  const r = adoptCase(at(11,50,0), { price:1, pct:0.5, ts:at(11,40,0), at:at(11,40,0), date:"20261224" });
  eq("★ 盘中行情新鲜 → 清手填（n=1，实时值被 chgOf 采纳）", [r.n, r.mpct], [1, undefined]);
}
// ⑦-3 半日市下午已收市 → needFreshQuoteFor=false，冻结的收盘值被 chgOf 采纳，
//      此时清手填是正确行为（不能断言「保留」）
{
  const r = adoptCase(at(14,0,0), { price:1, pct:0.8128, ts:at(11,59,59), at:at(11,59,59), date:"20261224" });
  eq("★ 半日市下午：冻结收盘值成为有效实时值 → 清手填（n=1）", [r.n, r.mpct], [1, undefined]);
}

console.log("\n--- ⑧ 接线 ---");
ok("★ MKT_HOLIDAYS 登记表 + mktSessionsOf 已接线",
   html.includes("const MKT_HOLIDAYS") && html.includes("function mktSessionsOf"));
ok("★ 涨跌格带休市角标（${pctTxt}${lagTxt}${holNote}）",
   /\$\{pctTxt\}\$\{lagTxt\}\$\{holNote\}/.test(html));
ok("★ 休市角标文案：·休市 / ·半日市已收市",
   html.includes("·休市") && html.includes("·半日市已收市"));
ok("★ pctAdoptLive 有冻结数据守卫（needFreshQuoteFor + dcaFresh）",
   /needFreshQuoteFor\(it\.code\) && !q\.manual[\s\S]{0,120}!dcaFresh\(q, null, it\.code\)\.ok/.test(html));
ok("★ cacheOk ④ 用市场口径的最近收盘日",
   html.includes("lastClosedTradingYmdDash(null, mktOf(c))"));
ok("★ bfwFresh 按港交所口径取基准日",
   html.includes('lastClosedTradingYmdDash(now, "HK")'));
ok("★ BUILD_ID 已升版（b24-1755）",
   html.includes('BUILD_ID = "b24-1755"'));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
