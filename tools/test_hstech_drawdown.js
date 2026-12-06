// 恒生科技（HSTECH）回撤数据专项测试
// 背景：页面上原本显示「该指数代码暂不支持自动取历史（93xxxx/98xxxx/Hxxxxx）」
// 根因：txHistSymbols() 只认 sh/sz/6位数字，HSTECH 这种港股字母代码返回 []。
// 修法：数据写进 data/drawdowns.json（Actions 每交易日算），
//       脚本里 em_kline 支持港股 124. 前缀，腾讯 fqkline 兜底。
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ---------- 1. 数据文件里必须有 HSTECH ----------
console.log("--- 数据 ---");
const dd = JSON.parse(fs.readFileSync("data/drawdowns.json", "utf8"));
const it = (dd.items || {}).HSTECH;
ok("★ data/drawdowns.json 里有 HSTECH", !!it,
   "有的代码：" + Object.keys(dd.items || {}).length + " 个");
ok("★ missing 里不再有 HSTECH", !(dd.missing || []).includes("HSTECH"),
   JSON.stringify(dd.missing));

if (it) {
  ok("★ 有 hi24（2024-09-24 以来最高）", typeof it.hi24 === "number" && it.hi24 > 0, String(it.hi24));
  ok("★ 有 dd24（区间最大回撤）", typeof it.dd24 === "number", String(it.dd24));
  ok("★ 有 dd10", typeof it.dd10 === "number", String(it.dd10));
  ok("★ 有 ddAll", typeof it.ddAll === "number", String(it.ddAll));
  ok("★ 数据起点足够早（覆盖 2024-09-24）", it.first <= "2024-09-24", it.first);
  eq("dd24 <= ddAll（区间回撤不可能大于历史最大）", it.dd24 <= it.ddAll, true);
  // 起止日与天数自洽
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  eq("dd24 天数自洽", days(it.dd24PeakDate, it.dd24TroughDate), it.dd24Days);
  eq("ddAll 天数自洽", days(it.ddAllPeakDate, it.ddAllTroughDate), it.ddAllDays);
  eq("dd24 百分比与点位自洽",
     Math.round((1 - it.dd24Trough / it.dd24Peak) * 10000) / 100, it.dd24);
  eq("ddAll 百分比与点位自洽",
     Math.round((1 - it.ddAllTrough / it.ddAllPeak) * 10000) / 100, it.ddAll);
  ok("★ 真实数值：历史最大回撤约 75%（2021 恒生科技大熊市）",
     it.ddAll > 70 && it.ddAll < 80, String(it.ddAll));
}

// ---------- 2. 前端能读到（ddOf 先查 JSON） ----------
console.log("\n--- 前端读取 ---");
ok("★ ddOf 先查 DD.items（预置 JSON）",
   /function ddOf\(code\)\{[\s\S]{0,300}\(DD\.items\|\|\{\}\)\[c\]/.test(html));
ok("★ 页面加载时就 fetch data/drawdowns.json",
   html.includes('"data/drawdowns.json"'));

// ---------- 3. 脚本层面：HSTECH 能被 collect_codes 收进来 ----------
console.log("\n--- 抓取脚本 ---");
const py = fs.readFileSync("tools/fetch_drawdowns.py", "utf8");
ok("★ DCA_CODES 里有 HSTECH", /"HSTECH"/.test(py));
ok("★ em_kline 支持港股字母代码（124. 前缀）",
   py.includes('secid=124.{c}') || py.includes("124.{c}"));
ok("★ 有腾讯港股兜底 tencent_hk",
   py.includes("def tencent_hk"));
ok("★ 废弃代码 HS2083 被跳过（DEPRECATED）",
   py.includes("DEPRECATED") && /"HS2083":\s*"HSTECH"/.test(py));
ok("★ 有「沿用上次数据」逻辑（一次限流不删已有数据）",
   py.includes("沿用上次数据"));

// ---------- 4. 前端不再显示「暂不支持」 ----------
console.log("\n--- 界面提示 ---");
// 只有「真的没有数据」才会走 _why 分支；HSTECH 现在有数据，不该再显示
const hasFallbackMsg = /该指数代码暂不支持自动取历史/.test(html);
ok("（说明）仍保留 fallback 文案，用于真正取不到的代码",
   hasFallbackMsg);
ok("★ HSTECH 在预置 JSON 里，因此不会走到 fallback",
   !!it);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
