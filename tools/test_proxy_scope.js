// Worker 静态能力边界 + 韭圈儿数据新鲜度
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

// ============ ① Worker 能力边界 ============
console.log("--- ① Worker 能取哪些代码 ---");
const fn = new Function(slice("function proxyCanFetch", "function proxyKnown404") +
                        "\nreturn proxyCanFetch;");
const can = fn();

const yes = [
  ["399997", "深市指数（实测 200）"],
  ["000300", "沪市指数"],
  ["000922", "沪市指数"],
  ["399006", "深市指数"],
  ["512880", "沪市 ETF"],
  ["600519", "沪市股票"],
  ["980138", "国证（走 sz）"],
  ["980092", "国证"],
  ["1B0690", "1B 系列（内部换成 sh000690）"],
  ["1B0905", "1B 系列（内部换成 sh000905）"],
  ["1B0852", "1B 系列（内部换成 sh000852）"],
  ["sh000300", "已带前缀"],
  ["sz399006", "已带前缀"],
  // ★ 12-08 起 Worker 走东财 stock/get，这些都能取到（实测全部成功）
  ["931139", "中证 93xxxx（Worker 实测可取）"],
  ["931068", "中证 93xxxx（Worker 实测可取）"],
  ["930641", "中证 93xxxx（Worker 实测可取）"],
  ["931071", "中证 93xxxx（Worker 实测可取）"],
  ["931719", "中证 93xxxx（Worker 实测可取）"],
  ["931079", "中证 93xxxx（Worker 实测可取）"],
  ["930713", "中证 93xxxx"],
  ["950090", "中证 95xxxx"],
  ["932365", "中证 93xxxx"],
  ["H11136", "华证 Hxxxxx（Worker 实测可取）"],
  ["H11059", "华证 Hxxxxx（Worker 实测可取）"],
];
for (const [c, note] of yes) {
  ok(`  ${c.padEnd(9)} → 可请求  (${note})`, can(c) === true);
}

const no = [
  /* ★ 2026-12-10：HSTECH/HS2083 改为**不走 Worker**。
     实测：腾讯直连 hkHSTECH 能拿到当天行情（3561.77 +1.10%），
     而 Worker /quote?code=HSTECH 两次都是 404。
     原来一律放行给 Worker → 404 后进 proxyNotFound → 一直显示输入框。 */
  ["HSTECH", "港股指数 → 走腾讯直连 hkHSTECH（Worker 对它 404）"],
  ["HS2083", "同上"],
  ["NDX", "美股字母（Worker 没有这条路）"],
  ["QQQ", "美股 ETF"],
  ["KHCX", "美股字母"],
];
for (const [c, note] of no) {
  ok(`  ${c.padEnd(9)} → 跳过    (${note})`, can(c) === false);
}

// ============ ② proxyKnown404 用上了静态判断 ============
console.log("\n--- ② proxyKnown404 集成 ---");
ok("★ 静态判死优先于缓存",
   /function proxyKnown404\(key\)\{[\s\S]{0,120}if\(!proxyCanFetch\(key\)\) return true;/.test(html));
ok("★ TTL 拉长到 6 小时", /PROXY_404_TTL = 6\*60\*60\*1000/.test(html));
ok("★ 注释写清了实测依据", html.includes("931139 / 930641 / H11136 / 931071 / 930713 → 404"));

// 行为验证
const p404 = new Function(slice("function proxyCanFetch", "function proxyKnown404") +
  slice("function proxyKnown404", "const PROXY_COOL") +
  `
const proxyNotFound = {};
const PROXY_404_TTL = 6*60*60*1000;
return { proxyKnown404, mark: k => { proxyNotFound[k] = Date.now(); } };
`)();

ok("★ H11136 现在会请求 Worker（东财单只实测可取）",
   p404.proxyKnown404("H11136") === false);
ok("★ 931139 现在会请求 Worker", p404.proxyKnown404("931139") === false);
ok("★ 纯字母的 NDX 仍静态跳过", p404.proxyKnown404("NDX") === true);
ok("★ 399997 允许请求", p404.proxyKnown404("399997") === false);
p404.mark("399997");
ok("★ 399997 真返回 404 后，也记住并跳过", p404.proxyKnown404("399997") === true);

// ============ ③ 韭圈儿数据新鲜度 ============
console.log("\n--- ③ 韭圈儿 PE 数据 ---");
const jc = JSON.parse(fs.readFileSync("data/jiucai.json", "utf8"));
const ndx = (jc.items || {})["NDX.GI"];
ok("★ 有 NDX.GI 数据", !!ndx);
if (ndx) {
  console.log(`  当前：PE=${ndx.pe} 分位=${ndx.pe_pct}% 数据日=${ndx.date}`);
  ok("★ PE 是有效数字", typeof ndx.pe === "number" && ndx.pe > 0, String(ndx.pe));
  ok("★ 分位是有效数字", typeof ndx.pe_pct === "number", String(ndx.pe_pct));
  ok("★ 数据日不早于 2026-12-04（上一交易日）", ndx.date >= "2026-12-04", ndx.date);
  // 动态判断「今天」：写死日期会在换日后挂掉（这个测试已经因此挂过）
  const today = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  })();
  // 放宽到「最近 3 天内」：Actions 夜里不跑，半夜看这份文件时会是昨天的
  const mk = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  };
  const gen = String(jc.generated_at || "");
  /* ★ 2026-12-23：韭圈儿已停用（纳指100 改用雪球），这份数据不再更新，
     不能再要求 generated_at 在最近 3 天内（会随时间必然失败）。只保留「有数据、能解析」。 */
  ok(`★ jiucai.json 已停用但数据可读（generated_at=${gen}）`, !!gen && gen.length >= 10, `gen=${gen}`);
}

// ============ ④ 页面过期判定逻辑仍在 ============
console.log("\n--- ④ 前端过期判定 ---");
ok("★ 有 isJcFresh", html.includes("function isJcFresh"));
ok("★ 有 jcExpectedDate（算期望交易日）", html.includes("function jcExpectedDate"));
/* ★ 2026-12-23：用户反馈「纳指100的百分位还是没有获取到」。
   雪球数据通常早上 9:30 后才更新、Actions 也会延迟，不能再拿 jcFresh 把已有的分位藏进输入框。
   现在和 PE 一样「拿到就用」：有 pe_pct 就显示，日期只做提示（jcBadge / 颜色）。 */
ok("★ 已有分位就显示（hasAuto 不再要求 jcFresh）",
   /const hasAuto = autoPct !== "" && \(it\.min===undefined \|\| it\.min===""\)\s*\n?\s*&& \(jc \? true : bfw/.test(html));
ok("★ 过期只标黄、不隐藏（jcBadge 标 fb-stale）",
   /function jcBadge\(it\)\{[\s\S]{0,400}fb-stale/.test(html));
ok("★ needLive 真正比较前置交易日（不再用恒真的 isDanjuanFresh）",
   /if\(typeof isJcFresh === "function"\) return !isJcFresh\(\{code:"NDX"\}\);/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
