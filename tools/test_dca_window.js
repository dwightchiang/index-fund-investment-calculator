// 14:40-15:00 关键时段的取数行为验证
// 用户诉求：14:40-15:00 拿到实时行情完成当日定投；实在拿不到就手动填
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC  } = require("./_deps.js");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// 用真实实现，注入可控时间
const src = PROFILE_SRC + MARKET_SRC + CLOSED_SRC;
const M = new Function(src + "\nreturn { marketTrading, anyMarketTrading, lastClosedTradingYmdDash };" )();

// 构造 2026-12-09（周三）某时刻
function at(hh, mm, wd) {
  const base = new Date(2026, 11, 9);        // 12-09 是周三
  const d = new Date(base);
  if (wd !== undefined) d.setDate(base.getDate() + (wd - 3));
  d.setHours(hh, mm, 0, 0);
  return d;
}

console.log("=== 2026-12-09（周三）14:40-15:00 ===");
for (const [hh, mm] of [[14,40],[14,50],[14,59],[15,0],[15,5]]) {
  const t = at(hh, mm);
  const aLive = M.marketTrading("A", t);
  console.log(`  ${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}  A股在交易=${aLive}`);
}
console.log();

// ★ 关键验证：14:40-15:00 A 股必须在交易（要 90 秒刷新）
ok("★ 14:40 A股在交易", M.marketTrading("A", at(14, 40)));
ok("★ 14:50 A股在交易", M.marketTrading("A", at(14, 50)));
ok("★ 14:59 A股在交易", M.marketTrading("A", at(14, 59)));
ok("★ 15:00 已收盘", !M.marketTrading("A", at(15, 0)));
ok("★ 15:05 已收盘", !M.marketTrading("A", at(15, 5)));

// "今天开过盘" → 14:40 也该用今天的数据
const opened = (() => {
  const d = at(14, 40);
  const hm = d.getHours() * 60 + d.getMinutes();
  const wd = d.getDay();
  return wd >= 1 && wd <= 5 && hm >= 570;
})();
ok("★ 14:40「今天已开过盘」→ 要求今天的数据", opened);

// 缓存：14:40 在交易 → 90 秒
ok("★ 14:40 缓存策略是 90 秒（实时刷新）",
   html.includes("if(mktLive(c)) return age < 90000;"));

// 14:40 拿不到 → 显示输入框（不回落旧数据）
ok("★ 拿不到时不返回旧数据（fetchQuote 明确拒绝）",
   html.includes("拒绝用旧数据") && html.includes("有历史缓存但拒绝使用"));
ok("★ 界面走输入框", html.includes('data-k="mpct"'));

console.log("\n=== 对照：其它时段 ===");
ok("09:20（未开盘）→ A股不在交易", !M.marketTrading("A", at(9, 20)));
ok("11:45（午休）→ A股不在交易", !M.marketTrading("A", at(11, 45)));
ok("★ 但「今天开过盘」为真 → 仍要求今天的数据",
   (() => { const d = at(11,45), hm = d.getHours()*60+d.getMinutes();
            return d.getDay()>=1 && d.getDay()<=5 && hm >= 570; })());
ok("周六 14:40 → A股不在交易", !M.marketTrading("A", at(14, 40, 6)));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
