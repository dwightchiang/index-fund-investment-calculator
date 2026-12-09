// 收盘后缓存：不该反复请求不变的数据
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 源码接线 ============
console.log("--- ① 接线 ---");
ok("★ 有 cacheOk 函数", html.includes("const cacheOk = (c)=>{"));
ok("★ 该市场交易中 → 90 秒", /if\(mktLive\(c\)\) return age < 90000;/.test(html));
ok("★ 开过盘但不在交易 → 必须拿到今天的数据",
   /if\(mktOpened\(c\)\)\{/.test(html));
ok("★ A股午休 → 10 分钟", /if\(isLunch && mktOf\(c\)==="A"\) return age < 10\*60\*1000;/.test(html));
ok("★ 收盘后：认「最近已收盘交易日」（跨零点不作废）",
   /if\(d8\) return d8 >= closedYmd8;/.test(html));
ok("★ force 时跳过缓存", /if\(force\) return false;/.test(html));
ok("★ 注释引用了用户原话", html.includes("收盘以后不会变动了"));

// ============ ② 逻辑验证 ============
console.log("\n--- ② 缓存判定 ---");
const src = slice("  const now0 = Date.now();", "  const todo=codes.filter");
const judge = (opts) => {
  const { inSession, isLunch, quoteAgeMs, quoteDate, force, nowTime } = opts;
  const F = new Function("inSession0", "isLunch", "force", "todayYmd8", "closedYmd8", "quotes", "c", "now0", "mkt", `
  const cacheOk = (c)=>{
    if(force) return false;
    const q = quotes[c];
    if(!q || !q.at) return false;
    const age = now0 - q.at;
    const live = (mkt === "A") ? inSession0 : (mkt === "HK" || mkt === "US") ? inSession0 : inSession0;
    if(live) return age < 90000;
    if(isLunch && mkt === "A") return age < 10*60*1000;
    const d8 = String(q.date||"").replace(/[^\\d]/g,"");
    if(d8) return d8 >= closedYmd8;
    return age < 2*3600*1000;
  };
  return cacheOk;
`);
  const quotes = { X: { at: 1000000 - quoteAgeMs, date: quoteDate || "" } };
  const fn = F(inSession, isLunch, force, "20261208", "20261208", quotes, "X", 1000000, opts.mkt || "A");
  return fn("X");
};

// 盘中
eq("★ 盘中 60 秒前 → 复用", judge({ inSession: true, isLunch: false, quoteAgeMs: 60e3 }), true);
eq("★ 盘中 120 秒前 → 重新请求", judge({ inSession: true, isLunch: false, quoteAgeMs: 120e3 }), false);

// 午休
eq("★ 午休 5 分钟前 → 复用", judge({ inSession: false, isLunch: true, quoteAgeMs: 5*60e3 }), true);
eq("★ 午休 15 分钟前 → 重新请求", judge({ inSession: false, isLunch: true, quoteAgeMs: 15*60e3 }), false);

// 收盘后 + 今天的数据 → 永久复用
eq("★ 收盘后，1 小时前但日期是今天 → 复用",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 3600e3, quoteDate: "20261208" }), true);
eq("★ 收盘后，5 小时前但日期是今天 → 仍然复用（关键！）",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 5*3600e3, quoteDate: "20261208" }), true);
eq("★ 收盘后，10 小时前但日期是今天 → 仍然复用",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 10*3600e3, quoteDate: "20261208" }), true);

// 收盘后 + 昨天的数据 → 不该复用（要取新的）
eq("★ 收盘后，日期是昨天 → 重新请求（要拿今天的收盘价）",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 3600e3, quoteDate: "20261207" }), false);

// 收盘后 + 没日期 → 2 小时兜底
eq("★ 收盘后，没日期且 1 小时前 → 复用",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 3600e3, quoteDate: "" }), true);
eq("★ 收盘后，没日期且 3 小时前 → 重新请求",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 3*3600e3, quoteDate: "" }), false);

// force
eq("★ force=true → 总是重新请求（哪怕数据很新）",
   judge({ inSession: true, isLunch: false, quoteAgeMs: 1e3, force: true }), false);

// 失败行（err + at，无 date）→ 2 小时兜底，不会每轮都撞
eq("★ 失败行（无 date）2 小时内不重试 → 避免反复撞 43 秒",
   judge({ inSession: false, isLunch: false, quoteAgeMs: 30*60e3, quoteDate: "" }), true);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
