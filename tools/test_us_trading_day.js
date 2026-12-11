// 验证 usLastClosedYmd：美股口径的「最近已收盘交易日」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// 切出函数
const i = html.indexOf("function usLastClosedYmd");
const j = html.indexOf("\n}", i) + 2;
const SRC = html.slice(i, j);
const M = new Function(SRC + "\nreturn { usLastClosedYmd };")();

function at(y, mo, d, hh, mm) {
  return new Date(y, mo - 1, d, hh, mm, 0, 0);
}

console.log("--- 2026-12 基准（12-11 是周五）---");
// 2026-12-10 = 周四, 12-11 = 周五, 12-12 = 周六, 12-13 = 周日, 12-14 = 周一
const T = [
  // [说明, 时间, 期望]
  // ★ 2026-12-10 是周四，12-11 是周五，12-12 周六，12-13 周日，12-14 周一
  //   美股交易日 = 周一~周五
  ["12-11 23:06（美股刚开盘）", at(2026,12,11,23,6), "2026-12-10"],
  ["12-11 09:00（A股盘中）",     at(2026,12,11, 9,0), "2026-12-10"],
  ["12-11 15:00",                at(2026,12,11,15,0), "2026-12-10"],
  ["12-11 04:30（刚收盘）",      at(2026,12,11, 4,30),"2026-12-10"],
  // 周末：美股不交易，最近已收盘的交易日还是 12-11（周五）
  ["12-12 10:00（周六）→ 周五", at(2026,12,12,10,0), "2026-12-11"],
  ["12-13 10:00（周日）→ 周五", at(2026,12,13,10,0), "2026-12-11"],
  // 周一：当天美股还没收盘（21:30 开盘），要的是上周五 12-11
  ["12-14 10:00（周一）→ 周五", at(2026,12,14,10,0), "2026-12-11"],
  ["12-15 10:00（周二）→ 周一", at(2026,12,15,10,0), "2026-12-14"],
  ["12-10 23:00（周四晚）",      at(2026,12,10,23,0), "2026-12-09"],
];

T.forEach(([label, when, want]) => {
  const got = M.usLastClosedYmd(when);
  eq(label, got, want);
});

console.log("\n--- 关键场景：雪球数据日期 vs 期望 ---");
{
  // 用户截图场景：12-11 23:06，雪球 date=12-10
  const want = M.usLastClosedYmd(at(2026,12,11,23,6));
  ok("★ 12-11 23:06 期望 12-10（= 雪球给的日期）", want === "2026-12-10", want);
  ok("★ 所以雪球 12-10 的数据**不算过期** → 会被采用",
     "2026-12-10" >= want);
}
{
  // 旧逻辑（A股口径）会返回 12-11 → 误判过期
  const oldWant = "2026-12-11";
  ok("★ 对比：A股口径会返回 12-11 → 把 12-10 误判成过期",
     "2026-12-10" < oldWant);
}

console.log("\n--- 周末/节假日 ---");
ok("★ 周六周日都退到周五（12-11）",
   M.usLastClosedYmd(at(2026,12,12,10,0)) === "2026-12-11"
   && M.usLastClosedYmd(at(2026,12,13,10,0)) === "2026-12-11");
ok("★ 周一（当天美股还没收盘）→ 上周五 12-11",
   M.usLastClosedYmd(at(2026,12,14,10,0)) === "2026-12-11");
ok("★ 周二才是周一 12-14", M.usLastClosedYmd(at(2026,12,15,10,0)) === "2026-12-14");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
