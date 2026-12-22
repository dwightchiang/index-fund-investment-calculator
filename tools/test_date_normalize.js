// 日期归一（ymd8 / dateLabel）回归测试
// 起因：用户截图显示「2026-/1-2/」。
// 根因：腾讯的 f[30] 对 A股是 "20261204161409"，对港股是 "2026/12/04 16:08:34"。
//       直接 slice(0,8) 拿到 "2026/12/"，再被 dateLabel 切成 "2026-/1-2/"。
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

// ---------- 源码接线 ----------
console.log("--- 接线 ---");
ok("★ 有 ymd8 归一函数", html.includes("function ymd8"));
ok("★ fetchTX 用 ymd8(f[30]) 而不是直接 slice",
   /date:ymd8\(f\[30\]\)/.test(html));
ok("★ 不再有 raw slice(0,8) 处理行情日期",
   !/date:String\(f\[30\]\|\|""\)\.slice\(0,8\)/.test(html));
ok("★ dateLabel 内部用 ymd8 归一", /function dateLabel\(d\)\{[\s\S]{0,200}ymd8\(d\)/.test(html));
ok("★ 状态行把「行情」和「分位」分开写",
   html.includes("行情 ${dateLabel(chg.date)}") && html.includes("分位 ${b.date"));

// ---------- ymd8 行为 ----------
console.log("\n--- ymd8 归一 ---");
const fn = new Function(slice("function ymd8", "async function fetchTX") +
                        "\nreturn { ymd8 };");
const { ymd8 } = fn();

eq("港股格式 \"2026/12/04 16:08:34\" → 20261204",
   ymd8("2026/12/04 16:08:34"), "20261204");
eq("A股格式 \"20261204161409\" → 20261204",
   ymd8("20261204161409"), "20261204");
eq("带横杠 \"2026-12-04\" → 20261204", ymd8("2026-12-04"), "20261204");
eq("纯 8 位 \"20261204\" → 20261204", ymd8("20261204"), "20261204");
eq("空串 → \"\"", ymd8(""), "");
eq("null → \"\"", ymd8(null), "");
eq("undefined → \"\"", ymd8(undefined), "");
eq("不足 8 位 \"2026/12\" → \"\"（宁可为空也不要截错）", ymd8("2026/12"), "");
eq("带空格 \" 20261204 \" → 20261204", ymd8(" 20261204 "), "20261204");

// ---------- dateLabel 行为 ----------
console.log("\n--- dateLabel ---");
const d = new Date();
const todayYmd = "" + d.getFullYear()
  + String(d.getMonth() + 1).padStart(2, "0")
  + String(d.getDate()).padStart(2, "0");
const todayDash = `${todayYmd.slice(0,4)}-${todayYmd.slice(4,6)}-${todayYmd.slice(6,8)}`;

const fn2 = new Function(slice("function ymd8", "async function fetchTX") +
                         slice("function dateLabel", "/* 「这条分位数据还新鲜吗」") +
                         "\nreturn { dateLabel };");
const { dateLabel } = fn2();

const lab = dateLabel("2026/12/04 16:08:34");
eq("★ 港股格式 → \"2026-12-04（上一交易日）\"（不是 2026-/1-2/）",
   lab, "2026-12-04（上一交易日）");
ok("★ 不再出现 2026-/1-2/ 这种畸形", !/2026-\//.test(lab), lab);

eq("今天的数据不加「上一交易日」",
   dateLabel(todayYmd), todayDash);
eq("带横杠的今天也不加",
   dateLabel(todayDash), todayDash);
eq("空 → \"\"", dateLabel(""), "");
eq("不足 8 位 → \"\"", dateLabel("2026/12"), "");

// 关键回归：四个格式指向同一天，输出必须完全一致
const same = ["2026/12/04 16:08:34", "20261204161409", "2026-12-04", "20261204"]
  .map(dateLabel);
eq("★ 四种格式（港股/A股/横杠/纯数字）输出完全一致",
   new Set(same).size, 1);
eq("值正确", same[0], "2026-12-04（上一交易日）");

// ---------- 分位与行情是两个来源 ----------
console.log("\n--- 分位 vs 行情 分离 ---");
ok("★ 涨跌来自 quotes（实时行情）",
   /function chgOf\(it\)\{[\s\S]{0,300}quotes\[it\.code\]/.test(html));
ok("★ 分位来自 BFW/韭圈儿/蛋卷（不是行情）",
   /function minPctOf\(it\)\{[\s\S]{0,200}effPct\(it\)/.test(html));
ok("★ effPct 里 BFW 的分位固定取 pe_pct/pb_pct/ps_pct 三者最低（不依赖 quotes；2026-12-22）",
   /const b=\(BFW\.items\|\|\{\}\)[\s\S]{0,1300}\["pe_pct","pb_pct","ps_pct"\]/.test(html));
ok("状态区把分位日期与行情日期分别标注",
   html.includes("分位 ${b.date") && html.includes("行情 ${dateLabel"));

// 2026-12-04 是周五（用户指出 12-05 才是周六）
const wd = new Date(2026, 11, 4).getDay();
eq("2026-12-04 是周五（getDay=5）", wd, 5);
eq("2026-12-05 是周六（getDay=6）", new Date(2026, 11, 5).getDay(), 6);
eq("2026-12-06 是周日（getDay=0）", new Date(2026, 11, 6).getDay(), 0);

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
