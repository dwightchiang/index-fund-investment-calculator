// 验证：新加一个指数时，回撤数据到底能不能显示
// 分三种情况：
//   A. 在 data/drawdowns.json 里 → 直接用（Actions 每交易日算）
//   B. 不在 JSON，但腾讯有它的日K（sh/sz/6位数字）→ 浏览器现场算
//   C. 不在 JSON，腾讯也没有（93xxxx/98xxxx/Hxxxxx/港股字母）→ 显示「暂不支持」
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

// ---------- 1. txHistSymbols 的覆盖面（决定「浏览器能不能现算」） ----------
console.log("--- 浏览器现算的代码覆盖 ---");
const fn = new Function(slice("function txHistSymbols", "/* 拉一段区间") +
                        "\nreturn txHistSymbols;");
const tx = fn();

const covered = [
  ["sh000300", ["sh000300"], "带前缀上证"],
  ["sz399006", ["sz399006"], "带前缀深证"],
  ["000300",   ["sh000300"], "6位·0开头→沪"],
  ["000905",   ["sh000905"], "6位·0开头→沪"],
  ["399006",   ["sz399006"], "6位·3开头→深"],
  ["512880",   ["sh512880"], "6位·5开头→沪"],
];
for (const [code, want, note] of covered) {
  const got = tx(code);
  ok(`  ${code.padEnd(9)} → ${JSON.stringify(got)}  (${note})`,
     JSON.stringify(got) === JSON.stringify(want), "got=" + JSON.stringify(got));
}

const uncovered = [
  ["930713", "中证系列"],
  ["931152", "中证系列"],
  ["980138", "国证系列"],
  ["H11136", "华证系列"],
  ["HSTECH", "港股字母"],
  ["NDX",    "美股字母"],
];
for (const [code, note] of uncovered) {
  const got = tx(code);
  ok(`  ${code.padEnd(9)} → ${JSON.stringify(got)}  (${note}：腾讯没有，会显示暂不支持)`,
     Array.isArray(got) && got.length === 0, "got=" + JSON.stringify(got));
}

// ---------- 2. 三级回退顺序（ddOf 先查 JSON，再查现算缓存） ----------
console.log("\n--- 三级取数顺序 ---");
const ddOfSrc = slice("function ddOf(", "/* 确保这个代码的回撤数据存在");
ok("★ ddOf 先查预置 JSON（DD.items）", /\(DD\.items\|\|\{\}\)\[c\]/.test(ddOfSrc));
ok("★ 再查浏览器现算缓存（DDLive）", /DDLive\[c\]/.test(ddOfSrc));

const ensureSrc = slice("async function ensureDd(", "function loadDdLiveCache");
ok("★ 预置和缓存都没有 → 才去现算", /if\(\(DD\.items\|\|\{\}\)\[c\] \|\| DDLive\[c\]/.test(ensureSrc));
ok("★ 现算失败会记住原因（_why）", /_why:\s*why/.test(ensureSrc));

// ---------- 3. 新加行会不会自动补算 ----------
console.log("\n--- 新加行的自动补算 ---");
ok("★ render 后会自动补算缺数据的行",
   /if\(ddOn\)\s*setTimeout\(\(\)=>\{\s*fillMissingDrawdowns/.test(html));
ok("★ 补算只针对「还没有数据」的行",
   /filter\(c=>c && !ddOf\(c\)/.test(html));
ok("★ 明确不支持的代码不会反复重试",
   /!\(DDLive\[c\] && DDLive\[c\]\._why==="no-symbol"\)/.test(html));
ok("★ 有「重试」按钮（用户可手动再试一次）", html.includes("data-ddretry"));
ok("★ 重试会先重读 JSON 再现场算",
   /await loadDrawdowns\(true\)[\s\S]{0,200}ensureDd/.test(html));

// ---------- 4. Actions 会自动算用户清单里的代码 ----------
console.log("\n--- Actions 侧（第二天就有数据） ---");
const py = fs.readFileSync("tools/fetch_drawdowns.py", "utf8");
ok("★ 脚本会读 data/user-state.json（用户云端清单）",
   py.includes("user-state.json"));
ok("★ collect_codes 是「预置 ∪ 用户清单」",
   /def collect_codes[\s\S]{0,600}USER_STATE\.read_text/.test(py));
ok("★ 废弃代码会被跳过（不误报失败）", py.includes("DEPRECATED"));
ok("★ 一次取不到会沿用上次数据（不会被删）",
   py.includes("沿用上次数据"));

// ---------- 5. 实际数据文件里有多少个 ----------
console.log("\n--- 当前预置数据 ---");
const dd = JSON.parse(fs.readFileSync("data/drawdowns.json", "utf8"));
const n = Object.keys(dd.items || {}).length;
console.log(`  data/drawdowns.json 现有 ${n} 个指数，missing=${JSON.stringify(dd.missing)}`);
ok("预置数据非空", n > 0);

// ---------- 6. 结论汇总 ----------
console.log("\n=== 结论 ===");
console.log("  ① sh/sz 开头的指数      → 打开页面即算（浏览器现场拉腾讯日K）");
console.log("  ② 6 位纯数字（0/3/5 开头）→ 同上");
console.log("  ③ 93xxxx / 98xxxx / Hxxxxx / 港股 / 美股");
console.log("     → 当天显示「暂不支持」，但 Actions 第二天会自动算进 JSON");
console.log("       （因为它会读你的云端清单）");
console.log("  ④ 极少数三方都没有的      → 会长期显示「暂不支持」，需人工加源");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
