// 同花顺覆盖范围（2026-12-08 重新实测后修正）
//
// ★ 上一版以为「同花顺只对 88 板块有用」，那是错的 —— 实测发现 1B 系列
//   （同花顺自己的指数代码）大部分可用，6 位数字部分可用：
//
//     zs_1B0905 → OK 6521.88    zs_1B0690 → OK 1603.22
//     zs_1B0932 → OK 13746.59   zs_1B0016 → OK 2822.75
//     zs_1B0852 → 404           zs_1B0680 → 404
//     zs_399006 → OK 2346.22    zs_399997 → 404     zs_000300 → 404
//     zs_93xxxx / zs_Hxxxxx / zs_98xxxx / zs_88xxxx → 全 404
//
// 结论：覆盖**不规则**，只能「值得试的才试 + 失败记黑名单」，
//       不能靠前缀硬判。93/95/H/98/字母 才直接跳过。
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

// ============ ① 白名单判定 ============
console.log("--- ① 哪些代码值得试同花顺 ---");
// 直接复刻页面里的三条判断（正则与 index.html 保持一致）
const judge = (code) => {
  const c = String(code).toUpperCase();
  const is1B = /^1B\d{4}$/.test(c);
  const is88 = /^88\d{4}$/.test(c);
  const is6 = /^\d{6}$/.test(c);
  return { is1B, is88, is6 };
};
ok("★ 页面里的三条判断都存在",
   /const is1B = \/\^1B\\d\{4\}\$\/\.test\(c\)/.test(html) &&
   /const is88 = \/\^88\\d\{4\}\$\/\.test\(c\)/.test(html) &&
   /const is6 = \/\^\\d\{6\}\$\/\.test\(c\);/.test(html));

const SHOULD_TRY = [
  ["1B0905", "1B 系列（实测 OK 6521.88）"],
  ["1B0690", "1B 系列（实测 OK 1603.22）"],
  ["1B0932", "1B 系列（实测 OK 13746.59）"],
  ["1B0016", "1B 系列（实测 OK 2822.75）"],
  ["1B0852", "1B 系列（实测 404，但值得试一次）"],
  ["888888", "6 位数字（部分可用，失败会进黑名单）"],
  ["931139", "中证 93xxxx（多 404，但保留尝试）"],
  ["950090", "中证 95xxxx"],
  ["980138", "国证 98xxxx"],
  ["399006", "6 位数字（实测 OK 2346.22）"],
  ["886042", "88 板块（走 bk_）"],
];
for (const [c, note] of SHOULD_TRY) {
  const j = judge(c);
  ok(`  ${c.padEnd(9)} → 会尝试  (${note})`, j.is1B || j.is88 || j.is6);
}

const SHOULD_SKIP = [
  ["H11136", "华证 Hxxxxx（实测 404）"],
  ["H11059", "华证 Hxxxxx（实测 404）"],
  ["NDX", "美股字母"],
  ["QQQ", "美股字母"],
];
for (const [c, note] of SHOULD_SKIP) {
  const j = judge(c);
  ok(`  ${c.padEnd(9)} → 直接跳过 (${note})`, !(j.is1B || j.is88 || j.is6));
}

// ============ ② 前缀选择 ============
console.log("\n--- ② 用哪个前缀 ---");
ok("★ 1B 用 zs_", /const prefixes = is88 \? \["bk"\] : \["zs"\]/.test(html));
ok("★ 88 板块用 bk_", /is88 \? \["bk"\]/.test(html));
ok("★ 注释写清「覆盖不规则，不能靠前缀硬猜」",
   html.includes("覆盖是**不规则**的") || html.includes("不规则"));

// ============ ③ 黑名单仍生效 ============
console.log("\n--- ③ 黑名单 ---");
ok("★ 有 THS_404", html.includes("const THS_404"));
ok("★ 进来先判黑名单", /async function fetchTHS\(code\)\{[\s\S]{0,1400}thsKnown404\(c\)/.test(html));
ok("★ 全失败才记黑名单", /if\(!hitAny\) THS_404\[c\] = Date\.now\(\)/.test(html));
ok("★ 12 小时过期", /THS_404_TTL = 12\*3600\*1000/.test(html));

// ============ ④ 行为验证（mock loadScript）============
console.log("\n--- ④ 行为验证 ---");
const F = new Function("THS_404", "thsKnown404", "loadScript", "window", "Date",
  slice("async function fetchTHS(code){", "async function fetchTHSPrev") +
  "\nreturn fetchTHS;");
let THS_404 = {};
const calls = [];
const loadScriptStub = async (u) => { calls.push(u); throw new Error("404"); };
const fetchTHS = F(THS_404, (c) => !!THS_404[c], loadScriptStub, {}, Date);

(async () => {
  // Hxxxxx 仍然零请求（字母前缀，实测全 404）
  calls.length = 0;
  try { await fetchTHS("H11136"); } catch (e) {}
  ok("★ H11136 → 零请求（字母前缀直接跳过）", calls.length === 0, "calls=" + calls.length);

  // 93xxxx 现在会尝试（东财熔断时的兜底），失败进黑名单
  calls.length = 0;
  try { await fetchTHS("931139"); } catch (e) {}
  ok("★ 931139 → 会尝试（不再被白名单挡死）", calls.length >= 1, "calls=" + calls.length);
  ok("★ 且失败后进黑名单（不会反复刷）", THS_404["931139"] !== undefined);

  // 1B0905 应该发一次 zs_ 请求
  calls.length = 0;
  try { await fetchTHS("1B0905"); } catch (e) {}
  ok("★ 1B0905 → 发 zs_ 请求（不再被挡）", calls.length === 1, "calls=" + calls.length);
  ok("  且前缀正确", calls[0] && calls[0].includes("zs_1B0905"), calls[0]);

  // 失败后进黑名单
  ok("★ 失败后记黑名单", THS_404["1B0905"] !== undefined, JSON.stringify(THS_404));

  // 第二次不再请求
  calls.length = 0;
  try { await fetchTHS("1B0905"); } catch (e) {}
  ok("★ 第二次直接跳过", calls.length === 0, "calls=" + calls.length);

  console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
  process.exit(bad ? 1 : 0);
})();
