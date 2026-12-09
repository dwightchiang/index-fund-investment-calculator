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
const src = slice("const DCA_WINDOW", "/* ---------- 中证系指数的「当日涨跌」预写数据");
const D = new Function(src + "\nreturn { DCA_WINDOW, inDcaWindow, dcaFresh };")();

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

const noTs = D.dcaFresh(mk(0, 0), NOW);
ok("★ 没有时间戳 → 不新鲜（无法证明≤2分钟）", !noTs.ok, JSON.stringify(noTs));
ok("  原因说明含「无时间戳」", /无时间戳/.test(noTs.why), noTs.why);

const many = D.dcaFresh(mk(5*60e3), NOW);
ok("★ 不新鲜时说明多久", /5 分钟/.test(many.why), many.why);

ok("★ 无行情 → 不新鲜", !D.dcaFresh(null, NOW).ok);
ok("★ err 状态 → 不新鲜", !D.dcaFresh({ err: "所有源均失败", at: NOW }, NOW).ok);

eq("★ 阈值就是 2 分钟", D.DCA_WINDOW.maxAgeMs, 2 * 60 * 1000);

// ============ ③ 接线：显示层 + 计算层 + 重试 ============
console.log("\n--- ③ 接线 ---");
ok("★ hasQuote 会检查窗口新鲜度",
   /function hasQuote\(it\)\{[\s\S]{0,260}inDcaWindow\(\) && !dcaFresh/.test(html));
ok("★ ★ chgOf 也会检查（计算层不能漏）",
   /function chgOf\(it\)\{[\s\S]{0,700}inDcaWindow\(\)/.test(html));
ok("★ chgOf 拦截时返回 pct:null（不进合计）",
   /err:fr\.why, staleQuote:true/.test(html));
ok("★ cacheOk 在窗口里强制重取",
   /if\(inDcaWindow\(\)\) return dcaFresh\(q\)\.ok;/.test(html));
ok("★ 有定投窗口专用重试循环",
   /if\(!autoOn \|\| !inDcaWindow\(\)\) return;/.test(html));
ok("★ 重试只挑缺新鲜行情的",
   /if\(!dcaFresh\(q\)\.ok\) need\.push\(it\.code\)/.test(html));
ok("★ 重试间隔 45 秒（远小于 2 分钟）",
   /\}, 45000\);/.test(html));
ok("★ 页面不可见时跳过重试",
   /document\.visibilityState !== "visible"/.test(html));
ok("★ 有 quoteStaleWhy 供界面提示", html.includes("function quoteStaleWhy"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
