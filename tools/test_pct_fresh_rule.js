// 手填/导入分位的「新鲜度」规则（用户 2026-12-14 确认：这是原有设计，不是 bug）
//   上一交易日 15:00 之后 ~ 当前交易日 15:00 之前 修改的 → 有效(✓)
//   当前交易日 15:00 之后 → 过期(!)，要等当天收盘后的新数据
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const has = (s, sub) => s.includes(sub);

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}
function sliceToNextFn(from) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error("切不出来：" + from);
  const rest = html.slice(i + from.length);
  const m = /\nfunction [A-Za-z_$]/.exec(rest);
  const end = m ? i + from.length + m.index : html.length;
  return html.slice(i, end);
}
const SRC = [
  slice("function ymd(d){", "/* 徽标：只显示图标"),
  slice("function coveredDay", "const WK=["),
  slice("const WK=[", "function numMs"),
  slice("function numMs", "/* 拖拽选择文字的检测"),
  slice("function pctFresh", "/* 徽标：✓ 已填且新鲜"),
  slice("function autoYmdOf", "/* 徽标：✓ 已填且新鲜"),
].join("\n");
const M = new Function(SRC + `
function txCode(c){return c;}
const AUTO={items:{}};
${sliceToNextFn("function pctBadge")}
${sliceToNextFn("function jiucaiDate")}
return { pctBadge, pctFresh, fillBoundaryMs };`)();

// 2026-12-14 是周一
const MON = (hh, mm) => new Date(2026, 11, 14, hh, mm, 0, 0);
const FRI = (hh, mm) => new Date(2026, 11, 11, hh, mm, 0, 0);   // 12-11 周五

console.log("--- ① 规则：上一交易日15:00 ~ 当日15:00 前 = 有效 ---");
{
  const bFri = M.fillBoundaryMs(MON(14, 0));
  ok("★ 周一 14:00 → 边界是上周五 15:00",
     bFri === FRI(15, 0).getTime(),
     `${new Date(bFri).toLocaleString("zh-CN")}`);
}
{
  // 周五 16:00 填 → 周一 14:00 看 → 有效（在上一交易日15:00之后）
  const minAt = FRI(16, 0).getTime();
  const b = M.pctBadge({ min:"2.06", minAt }, MON(14, 0));
  ok("★ 周五16:00填，周一14:00看 → ✓", has(b, "fb-ok"), b);
}
{
  // 周五 10:00 填 → 周一 14:00 看 → 过期（早于上周五15:00）
  const minAt = FRI(10, 0).getTime();
  const b = M.pctBadge({ min:"2.06", minAt }, MON(14, 0));
  ok("★ 周五10:00填，周一14:00看 → !（早于边界）", has(b, "fb-stale"), b);
}

console.log("\n--- ② 15:00 是刻意的分界（用户确认）---");
{
  // 周一 14:00 填 → 周一 14:30 看 → ✓
  const minAt = MON(14, 0).getTime();
  ok("★ 周一14:00填，14:30看 → ✓", has(M.pctBadge({ min:"2.06", minAt }, MON(14, 30)), "fb-ok"));
  // 周一 14:00 填 → 周一 15:30 看 → 过期（边界跳到今天15:00）
  const b = M.pctBadge({ min:"2.06", minAt }, MON(15, 30));
  ok("★ ★ 周一14:00填，15:30看 → !（跨过15:00，需当天收盘新数据）",
     has(b, "fb-stale"), b);
}

console.log("\n--- ②A ★ 2026-12-28：CSV 导入按「导入日期」判新鲜（11:40 自动导入不因跨 15:00 翻黄）---");
{
  // CSV 周一 11:40 导入（交易日自动导入的实际场景）
  const csvItem = { min:"2.27", minAt: MON(11, 40).getTime(), minFrom:"csv", minMetric:"PB" };
  ok("★ CSV 周一11:40导入，周一15:30看 → ✓（修复前是 !）",
     has(M.pctBadge(csvItem, MON(15, 30)), "fb-ok"),
     M.pctBadge(csvItem, MON(15, 30)));
  ok("★ CSV 周一11:40导入，周二11:00看 → ✓（仍是最新一份）",
     has(M.pctBadge(csvItem, new Date(2026, 11, 15, 11, 0)), "fb-ok"),
     M.pctBadge(csvItem, new Date(2026, 11, 15, 11, 0)));
  ok("★ CSV 周一11:40导入，周二15:30看 → !（周二该有新数据了）",
     has(M.pctBadge(csvItem, new Date(2026, 11, 15, 15, 30)), "fb-stale"),
     M.pctBadge(csvItem, new Date(2026, 11, 15, 15, 30)));
  // 手填不受此修复影响
  const manual = { min:"2.06", minAt: MON(14, 0).getTime() };
  ok("★ 手填 周一14:00填，15:30看 → !（既有规则不变）",
     has(M.pctBadge(manual, MON(15, 30)), "fb-stale"),
     M.pctBadge(manual, MON(15, 30)));
}

console.log("\n--- ③ 徽标三态 ---");
{
  ok("★ 刚填 → ✓", has(M.pctBadge({ min:"2.5", minAt: Date.now() }), "fb-ok"));
  ok("★ 很久前填 → !", has(M.pctBadge({ min:"2.5", minAt: Date.now() - 10*24*3600*1000 }), "fb-stale"));
  ok("★ 没填 → ?", has(M.pctBadge({ code:"x" }), "fb-none"));
}

console.log("\n--- ④ CSV 导入后与手填一致 ---");
{
  ok("★ CSV 导入（刚导入）→ ✓",
     has(M.pctBadge({ min:"2.06", minAt: Date.now(), minFrom:"csv", minMetric:"PE" }), "fb-ok"));
  const APPLY = slice("function applyPctCsv", 'if($("#btnPctCsv"))');
  ok("★ 导入写 it.min", /it\.min=String\(r\.pct\)/.test(APPLY));
  ok("★ 导入写 it.minAt", /it\.minAt=Date\.now\(\);/.test(APPLY));
  ok("★ ★ 导入写 it.rev（否则云端会覆盖）", /it\.rev=Date\.now\(\);/.test(APPLY));
}

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
