// CSV 导入后，徽标是否和手动输入一样变绿
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}
const SRC = [
  slice("function ymd(d){", "/* 徽标：只显示图标"),        // ymd / closeMs / latestTradingDay / fillBoundaryMs
  slice("function coveredDay", "const WK=["),               // coveredDay
  slice("const WK=[", "function numMs"),                   // WK
  slice("function numMs", "/* 拖拽选择文字的检测"),         // numMs
  slice("function pctFresh", "/* 徽标：✓ 已填且新鲜"),
  slice("function autoYmdOf", "/* 徽标：✓ 已填且新鲜"),
].join("\n");
function sliceToNextFn(from) {
  const i = html.indexOf(from);
  if (i < 0) throw new Error("切不出来：" + from);
  const rest = html.slice(i + from.length);
  const m = /\nfunction [A-Za-z_$]/.exec(rest);
  const end = m ? i + from.length + m.index : html.length;
  return html.slice(i, end);
}

const M = new Function(SRC + `
function txCode(c){return c;}
const AUTO={items:{}};
${sliceToNextFn("function pctBadge")}
${sliceToNextFn("function jiucaiDate")}
return { pctBadge, pctFresh };`)();

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const has = (s, sub) => s.includes(sub);

console.log("--- ① 徽标三种状态 ---");
{
  const b = M.pctBadge({ code:"399997", name:"中证白酒", min:"2.5", minAt: Date.now() });
  ok("★ 手动填（刚填）→ 绿色 ✓", has(b, "fb-ok") && has(b, "✓"), b);
  ok("★ 悬停说明「数据已更新」", has(b, "数据已更新"), b);
}
{
  const old = Date.now() - 10*24*3600*1000;
  const b = M.pctBadge({ code:"399997", name:"中证白酒", min:"2.5", minAt: old });
  ok("★ 很久以前填的 → 黄色叹号 !", has(b, "fb-stale") && has(b, "!"), b);
  ok("★ 悬停说明「需更新」", has(b, "需更新"), b);
}
{
  const b = M.pctBadge({ code:"399997", name:"中证白酒" });
  ok("★ 没填 → 灰色问号 ?", has(b, "fb-none") && has(b, "?"), b);
}

console.log("\n--- ② CSV 导入后的效果 ---");
{
  const b = M.pctBadge({ min:"2.06", minAt: Date.now(), minMetric:"PE", minFrom:"csv" });
  ok("★ ★ CSV 导入后 → 绿色 ✓（和手动填一样）", has(b, "fb-ok") && has(b, "✓"), b);
  ok("★ ★ CSV 导入后不再是叹号", !has(b, "fb-stale"), b);
}
{
  // ★ 说明：徽标的「过期」规则是**工作日 15:00 前，边界 = 上一工作日**
  //   （与手动输入完全一致）。所以昨天填的、今天（周日）看，仍在有效期内 → 还是 ✓。
  //   这是既有规则，不是 CSV 特有的。
  const y = Date.now() - 24*3600*1000;
  const b = M.pctBadge({ min:"2.06", minAt: y, minMetric:"PE", minFrom:"csv" });
  ok("★ 隔天看仍在有效期内 → 还是 ✓（与手填同规则）", has(b, "fb-ok"), b);
}
{
  // ★ 真正过期：填了 10 天前 → 变叹号
  const old = Date.now() - 10*24*3600*1000;
  const b = M.pctBadge({ min:"2.06", minAt: old, minMetric:"PE", minFrom:"csv" });
  ok("★ ★ 很久没更新 → 变叹号（提示该重新导入）", has(b, "fb-stale"), b);
}

console.log("\n--- ③ 源码接线 ---");
const APPLY = slice("function applyPctCsv", 'if($("#btnPctCsv"))');
ok("★ ★ 导入时写 it.min（分位值）", /it\.min=String\(r\.pct\)/.test(APPLY));
ok("★ ★ 导入时写 it.minAt=Date.now()（和手动输入完全一样）",
   /it\.minAt=Date\.now\(\);/.test(APPLY));
ok("★ 手动输入也是写 it.minAt（口径一致）",
   /else \{ it\.min=v\.trim\(\); it\.minAt=Date\.now\(\); \}/.test(html));
ok("★ 徽标判据是 minAt（所以导入后必然生效）",
   /const c=it\.minAt \? coveredDay/.test(html) && /if\(it\.min \|\| it\.mpctAt\)/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
