// 粘贴导入：解析 + 匹配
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
// 两个函数在文件末尾，用「matchRoster 结束」定位
const __i = html.indexOf("function parsePasteText");
const __j = html.indexOf('/* 「用代理数据写入」', __i);
if(__i<0||__j<0) throw new Error("切不出解析函数");
const __ni = html.indexOf("const OCR_NOISE_RE");
const SRC = (__ni > 0 && __ni < __i ? html.slice(__ni, __j) : html.slice(__i, __j));
const M = new Function(SRC + "\nreturn { parsePasteText, matchRoster };")();

// ============ ① 解析（真实同花顺文本）============
console.log("--- ① 解析同花顺格式 ---");
const SHOT = `中证环保 1327.38 -0.62%
工业有色 2907.6550 -0.61%
CS稀金属 1944.6067 -1.16%
稀土产业 2042.3151 -0.40%
中证现金流 4368.9118 -0.71%
云计算 5458.8453 -0.13%
中证1000 6119.86 -0.89%
科创综指 1552.65 0.65%
CS创新药 1777.7278 -1.52%
5G通信 1588.6283 -2.18%
创业板指 2307.02 -1.23%`;
const P = M.parsePasteText(SHOT);
eq("★ 解析出 11 行", P.length, 11);
eq("  第一行名称", P[0].name, "中证环保");
eq("  第一行涨跌", P[0].pct, -0.62);
eq("  第一行价格", P[0].price, 1327.38);
eq("★ 带正号的行", P[7].pct, 0.65);
eq("  CS稀金属", P[2].name, "CS稀金属");
eq("  5G通信（名称带数字）", P[9].name, "5G通信");

// 另一种格式：只有名称+涨跌
console.log("\n--- ② 只有名称+涨跌 ---");
const P2 = M.parsePasteText(`中证白酒 -0.38%
证券公司 -0.78%
恒生科技指数 -1.46%`);
eq("★ 解析 3 行", P2.length, 3);
eq("  名称", P2[0].name, "中证白酒");
eq("  涨跌", P2[0].pct, -0.38);

// OCR 噪声
console.log("\n--- ③ 带 OCR 噪声 ---");
const P3 = M.parsePasteText(`中证环保    1B0827    1327.38    -0.62%
工业有色    H11059    2907.65    -0.61%`);
eq("★ 噪声行也能解析", P3.length, 2);
eq("  涨跌正确", P3[0].pct, -0.62);
ok("  名称不含代码", !/\d{5}/.test(P3[0].name), P3[0].name);

// 无效行
console.log("\n--- ④ 无效行 ---");
eq("★ 没有百分比的跳过", M.parsePasteText("这是一段说明文字\n今天天气不错").length, 0);
eq("★ 空文本", M.parsePasteText("").length, 0);

// ============ ⑤ 匹配到清单 ============
console.log("\n--- ⑤ 名称匹配清单 ---");
const ROSTER = [
  { id: "a", code: "1B0827", name: "中证环保" },
  { id: "b", code: "H11059", name: "工业有色" },
  { id: "c", code: "930632", name: "CS稀金属" },
  { id: "d", code: "931079", name: "5G通信" },
  { id: "e", code: "931152", name: "CS创新药" },
  { id: "f", code: "HSTECH", name: "恒生科技" },
  { id: "g", code: "399006", name: "创业板指" },
];
const R = M.matchRoster(P, ROSTER);
// SHOT 有 11 行，ROSTER 7 个里只有 6 个出现在 SHOT 中（恒生科技不在）
eq("★ 匹配上 6 个（清单∩截图）", R.hits.length, 6);
eq("  中证环保对应 id", R.hits[0].____id, "a");
eq("  5G通信对应 id", R.hits.find(h=>h.____id==="d").____name, "5G通信");
ok("★ 未匹配的进 misses",
   R.misses.length > 0 && R.hits.length + R.misses.length === P.length,
   "hits=" + R.hits.length + " misses=" + R.misses.length + " 总=" + P.length);

// 模糊匹配
console.log("\n--- ⑥ 模糊匹配 ---");
const R2 = M.matchRoster(
  M.parsePasteText("恒生科技 -1.46%\n恒生科技指数 -1.46%"),
  [{ id: "x", code: "HSTECH", name: "恒生科技" }]
);
ok("★ 「恒生科技」能匹配", R2.hits.length >= 1, JSON.stringify(R2.hits.map(h=>h.name)));
ok("★ 同一指数不会被匹配两次", R2.hits.length <= 1, String(R2.hits.length));

// ============ ⑦ 源码接线 ============
console.log("\n--- ⑦ 接线 ---");
ok("★ 有导入按钮", html.includes('id="btnPaste"'));
ok("★ 有粘贴对话框", html.includes('id="dlgPaste"'));
ok("★ 有实时预览", /addEventListener\("input"/.test(html));
ok("★ 写入 it.mpct（手动值，最高优先级）", /it\.mpct = String\(p\.pct\);/.test(html));
ok("★ 导入后 save + render", /save\(\);\s*\n\s*render\(\);/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
