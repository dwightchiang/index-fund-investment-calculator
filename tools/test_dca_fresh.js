// 14:40-15:00 定投窗口：超过 2 分钟的行情不显示、不参与计算
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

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

// ============ 取出真实实现 ============
const { PROFILE_SRC, MARKET_SRC, CLOSED_SRC  } = require("./_deps.js");
const src = PROFILE_SRC + MARKET_SRC + CLOSED_SRC + slice("const DCA_WINDOW", "/* ---------- 中证系指数的「当日涨跌」预写数据");
const D = new Function(src + "\nreturn { DCA_WINDOW, inDcaWindow, needFreshQuote, dcaFresh, anyMarketTrading };")();

console.log("--- ① 窗口判定 ---");
function at(hh, mm, wd) {
  const base = new Date(2026, 11, 9);           // 周三
  const d = new Date(base);
  if (wd !== undefined) d.setDate(base.getDate() + (wd - 3));
  d.setHours(hh, mm, 0, 0);
  return d;
}
eq("14:39 → 不在窗口", D.inDcaWindow(at(14, 39)), false);
eq("★ 14:40 → 在窗口", D.inDcaWindow(at(14, 40)), true);
eq("★ 14:50 → 在窗口", D.inDcaWindow(at(14, 50)), true);
eq("★ 14:59 → 在窗口", D.inDcaWindow(at(14, 59)), true);
eq("15:00 → 出窗口", D.inDcaWindow(at(15, 0)), false);
eq("13:30 → 不在窗口", D.inDcaWindow(at(13, 30)), false);
eq("周六 14:50 → 不在窗口（周末无定投）", D.inDcaWindow(at(14, 50, 6)), false);

console.log("\n--- ② 新鲜度判定（2 分钟） ---");
const NOW = at(14, 50).getTime();
const mk = (ageMs, tsOverride) => {
  const q = { price: 100, pct: -0.36, at: NOW, ts: tsOverride !== undefined ? tsOverride : NOW - ageMs };
  return q;
};
ok("★ 30 秒前 → 新鲜", D.dcaFresh(mk(30e3), NOW).ok);
ok("★ 1 分钟前 → 新鲜", D.dcaFresh(mk(60e3), NOW).ok);
ok("★ 1分59秒前 → 新鲜（边界内）", D.dcaFresh(mk(119e3), NOW).ok);
ok("★ 2分钟整 → 不新鲜（超时）", !D.dcaFresh(mk(120e3 + 1), NOW).ok);
ok("★ 3 分钟前 → 不新鲜", !D.dcaFresh(mk(180e3), NOW).ok);
ok("★ 30 分钟前 → 不新鲜", !D.dcaFresh(mk(30*60e3), NOW).ok);

// ★ 2026-12-09 修正：没有 ts 时退回 at（取到的时刻）
const noTs = D.dcaFresh({ price:100, pct:-0.36, at: NOW }, NOW);
ok("★ 没有 ts 但有 at（刚取）→ 新鲜", noTs.ok, JSON.stringify(noTs));
const noBoth = D.dcaFresh({ price:100, pct:-0.36 }, NOW);
ok("★ ts 和 at 都没有 → 不新鲜", !noBoth.ok, JSON.stringify(noBoth));
ok("  原因说明含「无时间戳」", /无时间戳/.test(noBoth.why), noBoth.why);

const many = D.dcaFresh(mk(5*60e3), NOW);
ok("★ 不新鲜时说明多久", /5 分钟/.test(many.why), many.why);

ok("★ 无行情 → 不新鲜", !D.dcaFresh(null, NOW).ok);
ok("★ err 状态 → 不新鲜", !D.dcaFresh({ err: "所有源均失败", at: NOW }, NOW).ok);

eq("★ 阈值就是 2 分钟", D.DCA_WINDOW.maxAgeMs, 2 * 60 * 1000);

// ============ ③ 接线：显示层 + 计算层 + 重试 ============
console.log("\n--- ③ 接线 ---");
ok("★ hasQuote 会检查新鲜度",
   /function hasQuote\(it\)\{[\s\S]{0,1600}needFreshQuoteFor\(it\.code\) && !dcaFresh/.test(html));
ok("★ ★ chgOf 也会检查（计算层不能漏）",
   /function chgOf\(it\)\{[\s\S]{0,1600}needFreshQuoteFor\(it\.code\)/.test(html));
ok("★ chgOf 拦截时返回 pct:null（不进合计）",
   /err:fr\.why, staleQuote:true/.test(html));
ok("★ cacheOk 在需要新鲜时强制重取",
   /if\(needFreshQuoteFor\(c\)\) return dcaFresh\(q\)\.ok;/.test(html));
ok("★ 有新鲜度专用重试循环",
   /if\(!autoOn \|\| !needFreshQuote\(\)\) return;/.test(html));
ok("★ 重试只挑缺新鲜行情的",
   /if\(!dcaFresh\(q\)\.ok\) need\.push\(it\.code\)/.test(html));
ok("★ 重试间隔 45 秒（远小于 2 分钟）",
   /\}, 45000\);/.test(html));
ok("★ 页面不可见时跳过重试",
   /document\.visibilityState !== "visible"/.test(html));
ok("★ 有 quoteStaleWhy 供界面提示", html.includes("function quoteStaleWhy"));


console.log("\n--- ④ 交易时段也要求新鲜（2026-12-09 第二次修正）---");
eq("★ 13:47（A股交易中，不在定投窗口）→ 要求新鲜", D.needFreshQuote(at(13,47)), true);
eq("★ 10:00（A股交易中）→ 要求新鲜", D.needFreshQuote(at(10,0)), true);
eq("★ 14:50（定投窗口+A股交易）→ 要求新鲜", D.needFreshQuote(at(14,50)), true);
eq("★ 20:00（A股收盘，美股未开）→ 不要求新鲜", D.needFreshQuote(at(20,0)), false);
eq("★ 02:00（美股交易中）→ 要求新鲜", D.needFreshQuote(at(2,0,4)), true);
eq("★ 周六 10:00 → 不要求新鲜", D.needFreshQuote(at(10,0,6)), false);
// 11:45 时 A 股午休、但港股还在交易（港股午休 12:00 才开始）→ 要求新鲜
eq("★ 11:45（A股午休但港股仍交易）→ 要求新鲜", D.needFreshQuote(at(11,45)), true);
// 12:30 两个市场都午休 → 不要求
eq("★ 12:30（A股+港股都午休）→ 不要求新鲜", D.needFreshQuote(at(12,30)), false);
eq("★ 15:30（A股收盘后，港股还在交易）→ 要求新鲜", D.needFreshQuote(at(15,30)), true);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
