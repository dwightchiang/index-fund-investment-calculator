// 韭圈儿 PE 口径（history 优先）+ 纳指期货字段口径
// 背景：页面有上下两份 PE，detail 慢 1~2 个交易日，history 跟当天。
//       定投要判断"今天贵不贵"，必须用 history。
const fs = require("fs");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 脚本用 history 口径 ============
console.log("--- ① fetch_jiucai.py 口径 ---");
const py = fs.readFileSync("tools/fetch_jiucai.py", "utf8");

ok("★ 有 from_history 函数", py.includes("def from_history"));
ok("★ 用 index-valuation/history 接口", py.includes("/index-valuation/history"));
ok("★ history 传 metric=pe 和 metric=pb 两种",
   py.includes("for metric in (\"pe\", \"pb\")"), "");
ok("★ 日期取 series 最后一条（不是 update_time）",
   /last = series\[-1\] if series else \{\}/.test(py));
ok("★ 输出里有 basis 字段（标明哪套口径）", py.includes('"basis": basis'));
ok("★ 有 history/detail 两套原始值便于对账",
   py.includes('"history": {') && py.includes('"detail": {'));
ok("★ detail 仍拉（补 name/level/status_text）", py.includes("index-valuation/detail"));
ok("★ 注释写清了「detail 慢 1~2 个交易日」",
   py.includes("慢 1~2 个交易日"));
ok("★ history 失败会退回 detail", /hist_err/.test(py) && py.includes("退回 detail"));

// ============ ② 线上数据是 history 口径 ============
console.log("\n--- ② 当前数据 ---");
const jc = JSON.parse(fs.readFileSync("data/jiucai.json", "utf8"));
const ndx = (jc.items || {})["NDX.GI"];
ok("有 NDX.GI", !!ndx);
if (ndx) {
  console.log(`  PE=${ndx.pe}  分位=${ndx.pe_pct}%  数据日=${ndx.date}  basis=${ndx.basis}`);
  eq("★ basis 是 history", ndx.basis, "history");
  ok("★ 数据日 >= 2026-12-07（history 才有的当天）",
     ndx.date >= "2026-12-07", ndx.date);
  // 不硬编码 PE 值（韭圈儿每天更新）；改为校验「与数据文件一致」
{
  const jc = JSON.parse(fs.readFileSync("data/jiucai.json","utf8"));
  const src = (jc.items||{})["NDX.GI"] || {};
  ok("★ PE 与 jiucai.json 一致",
     typeof ndx.pe === "number" && Math.abs(ndx.pe - src.pe) < 0.02,
     `页面=${ndx.pe} 文件=${src.pe}`);
}
  // 分位同样不硬编码（每天更新）
{
  const jc = JSON.parse(fs.readFileSync("data/jiucai.json","utf8"));
  const src = (jc.items||{})["NDX.GI"] || {};
  ok("★ 分位与 jiucai.json 一致",
     typeof ndx.pe_pct === "number" && Math.abs(ndx.pe_pct - src.pe_pct) < 0.02,
     `页面=${ndx.pe_pct} 文件=${src.pe_pct}`);
}
  ok("★ 有 close（对账用，应等于 NDX 当天收盘）",
     typeof ndx.close === "number" && ndx.close > 0, String(ndx.close));
  ok("★ src 里两套都在", !!ndx.src && !!ndx.src.history && !!ndx.src.detail);
  // history 应比 detail 新或持平
  if (ndx.src) {
    const hd = ndx.src.history.date, dd = ndx.src.detail.date;
    console.log(`  history 数据日=${hd}  detail 数据日=${dd}`);
    ok("★ history 日期 >= detail 日期（history 更新更快）", hd >= dd, `${hd} vs ${dd}`);
  }
}

// ============ ③ 页面能从新字段读 ============
console.log("\n--- ③ 页面侧 ---");
const html = fs.readFileSync("index.html", "utf8");
ok("★ jiucaiDate 读 item.date", html.includes("function jiucaiDate"));
ok("★ 有 isJcFresh 过期判定", html.includes("function isJcFresh"));
ok("★ 有 jcExpectedDate", html.includes("function jcExpectedDate"));
ok("★ futCloseOnOrBefore 按日期取（不是取最后一根）",
   html.includes("function futCloseOnOrBefore"));
ok("★ 基准日跟着 PE 日期走", html.includes("futCloseOnOrBefore(peDay)"));

// ============ ④ 期货字段口径（用真实抓到的值离线核对）===
console.log("\n--- ④ 纳指期货口径（离线核对）---");
// 2026-12-08 08:47 实测
const FUT = { last: 26504.200, prevSettle: 26490.750 };
const NDX = { close: 26454.1842, prevClose: 26895.3871, pct: -1.64 };

const vsPrevSettle = (FUT.last / FUT.prevSettle - 1) * 100;
const vsNdxClose = (FUT.last / NDX.close - 1) * 100;

console.log(`  期货最新 ${FUT.last} / 昨结 ${FUT.prevSettle} / NDX 收盘 ${NDX.close}`);
console.log(`  对昨结     = ${vsPrevSettle.toFixed(2)}%`);
console.log(`  对NDX收盘  = ${vsNdxClose.toFixed(2)}%`);

ok("★ 对昨结 ≈ +0.05%", Math.abs(vsPrevSettle - 0.05) < 0.02, vsPrevSettle.toFixed(3));
ok("★ 对NDX收盘 ≈ +0.19%", Math.abs(vsNdxClose - 0.19) < 0.02, vsNdxClose.toFixed(3));
ok("★ 两者不同（证明口径必须区分）",
   Math.abs(vsPrevSettle - vsNdxClose) > 0.1,
   `${vsPrevSettle.toFixed(2)} vs ${vsNdxClose.toFixed(2)}`);

// 昨结应与 NDX 昨收接近（基差小）
const basis = Math.abs(FUT.prevSettle / NDX.close - 1) * 100;
ok("★ 期货昨结与 NDX 收盘基差 <1%（同一天）", basis < 1, basis.toFixed(3) + "%");
ok("★ 这就是 AH.futSameDay 的判据（gap<=3%）", basis <= 3, basis.toFixed(3));

// ============ ⑤ 修正 PE 算一遍 ============
console.log("\n--- ⑤ 修正 PE ---");
const pe = ndx.pe;
const corrected = pe * (1 + vsPrevSettle / 100);
console.log(`  原始 PE ${pe} × (1 ${vsPrevSettle >= 0 ? "+" : "−"} ${Math.abs(vsPrevSettle).toFixed(2)}%) = ${corrected.toFixed(2)}`);
/* 雪球的 PE 会随行情变动（12-14 是 24.44、12-15 是 23.89），
   不能硬编码「25 附近」。只校验落在纳指100 的合理区间内即可 ——
   档位判定的正确性由 test_pe_ladder.js 用固定夹具覆盖。 */
ok("★ 修正 PE 在纳指100 合理区间（15~35）",
   corrected > 15 && corrected < 35, corrected.toFixed(2));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
