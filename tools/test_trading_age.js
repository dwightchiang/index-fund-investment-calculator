// ★ 2026-12-24（用户截图）：恒生科技拿到行情（ts=1798084799 = 11:59:59，
//   港股上午收盘定格的快照），13:04（下午开盘 4 分钟）却显示输入框 ——
//   墙钟年龄 65 分钟，其中 60 分钟是午休。
// 修复：dcaFresh 的「行情年龄」改为开盘时长（tradingAgeMs），休市不计入。
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC } = require("./_deps.js");
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

const src = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + DCA_SRC;
const M = new Function("state", src + "\nreturn { dcaFresh, tradingAgeMs };")({});

/* 2026-12-24 = 周四（用户实测那天）。dayOffset：0=周四 1=周五 4=周一 */
function at(hh, mm, ss, dayOffset){
  return new Date(2026, 11, 24 + (dayOffset || 0), hh, mm, ss || 0, 0).getTime();
}
const MIN = 60 * 1000;

console.log("--- ① tradingAgeMs：休市时间不计入 ---");
eq("★ 港股 11:59:59 → 13:04 = 4分01秒（午休 60 分钟剔除）",
   M.tradingAgeMs(at(11,59,59), at(13,4,0), "HK"), 4*MIN + 1000);
ok("★ 同一场景墙钟年龄是 64 分钟（修复前被判过期）",
   (at(13,4,0) - at(11,59,59)) > 60*MIN);
eq("★ 港股同一时段 13:00 → 13:10 = 10 分钟",
   M.tradingAgeMs(at(13,0,0), at(13,10,0), "HK"), 10*MIN);
eq("★ 港股 11:00 → 13:04 = 64 分钟开盘时长",
   M.tradingAgeMs(at(11,0,0), at(13,4,0), "HK"), 64*MIN);
eq("★ A股午休 11:30-13:00：11:29 → 13:05 = 6 分钟",
   M.tradingAgeMs(at(11,29,0), at(13,5,0), "A"), 6*MIN);
eq("★ 周五 16:00 → 周一 10:00 = 30 分钟（周末不计）",
   M.tradingAgeMs(at(16,0,0,1), at(10,0,0,4), "A"), 30*MIN);
eq("★ 美股跨午夜 23:00 → 次日 02:00 = 180 分钟",
   M.tradingAgeMs(at(23,0,0), at(2,0,0,1), "US"), 180*MIN);

console.log("\n--- ② dcaFresh：用户实测场景不再显示输入框 ---");
const qUser = { price: 3621.78, prev: 3592.58, pct: 0.8128,
                ts: 1798084799 * 1000, at: at(13,4,0) };
ok("★ 13:04 看 11:59:59 的恒生科技快照 → 显示数值（用户本轮诉求）",
   M.dcaFresh(qUser, at(13,4,0), "HSTECH").ok);
ok("★ 13:25 看同一快照（开盘 25 分钟没新数据）→ 过期、该重拉",
   !M.dcaFresh(qUser, at(13,25,0), "HSTECH").ok);
ok("★ 11:00 的快照 13:04 看（开盘 64 分钟）→ 过期",
   !M.dcaFresh({ price:1, pct:1, ts: at(11,0,0), at: at(11,0,0) }, at(13,4,0), "HSTECH").ok);
ok("★ A股阈值仍是 2 分钟：13:49 快照 13:52 看 → 过期",
   !M.dcaFresh({ price:1, pct:1, ts: at(13,49,0), at: at(13,49,0) }, at(13,52,0), "399997").ok);
ok("★ A股 13:51 快照 13:52 看（1 分钟）→ 新鲜",
   M.dcaFresh({ price:1, pct:1, ts: at(13,51,0), at: at(13,51,0) }, at(13,52,0), "399997").ok);
ok("★ A股 11:29 的快照 13:01 看（开盘时长 2 分钟）→ 不超阈值 → 显示",
   M.dcaFresh({ price:1, pct:1, ts: at(11,29,0), at: at(11,29,0) }, at(13,1,0), "399997").ok);

console.log("\n--- ③ 接线 ---");
ok("★ 行内「N分前」也按开盘时长算（quoteLagSec）",
   /const qAge = jc \? null : quoteLagSec\(it\.code\);/.test(html));
ok("★ quoteLagSec 用 tradingAgeMs、按市场取时段",
   /function quoteLagSec\(c\)\{[\s\S]{0,600}tradingAgeMs\(ms, Date\.now\(\), mk\)/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
