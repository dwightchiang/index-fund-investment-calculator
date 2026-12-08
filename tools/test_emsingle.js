// 验证 emSingle 的解析逻辑（不联网，用真实返回样本）
const fs = require("fs");
const src = fs.readFileSync("tools/worker.js", "utf8");

// 抽出 emSingle 里的解析部分单独测
const logic = `
function parse(txt){
  const j = JSON.parse(txt.replace(/^[^(]*\\(/, "").replace(/\\)\\s*;?\\s*$/, ""));
  const d = (j && j.data) || null;
  if (!d) return null;
  const price = +d.f43;
  const prev = +d.f60;
  if (!(price > 0)) return null;
  let pct = d.f170 == null ? null : +d.f170;
  let p = prev;
  if (pct == null || !isFinite(pct)) {
    if (!(prev > 0)) return null;
    pct = (price / prev - 1) * 100;
  } else if (!(p > 0)) {
    p = price / (1 + pct / 100);
  }
  if (!(p > 0) || !isFinite(pct)) return null;
  return { price, prev: p, pct, date: String(d.f86||"").replace(/[^\\d]/g,"").slice(0,8), name: d.f58||"" };
}
return parse;
`;
const parse = new Function(logic)();

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

// 真实样本（我实测拿到的 931139 / 930598 / 931071）
const S1 = 'x({"rc":0,"rt":4,"svr":177617562,"lt":1,"full":1,"data":{"f43":15478.82,"f58":"CS消费50","f60":15573.8,"f170":-0.61}})';
const r1 = parse(S1);
ok("★ 解析 931139 成功", !!r1, JSON.stringify(r1));
if (r1) {
  ok("  价格正确", r1.price === 15478.82, String(r1.price));
  ok("  昨收正确", r1.prev === 15573.8, String(r1.prev));
  ok("  涨跌幅 -0.61%", Math.abs(r1.pct - (-0.61)) < 0.01, String(r1.pct));
  const back = (r1.price / r1.prev - 1) * 100;
  ok("★ (price/prev-1) 与 pct 一致", Math.abs(back - r1.pct) < 0.05, back.toFixed(3));
}

const S2 = 'x({"data":{"f43":2050.61,"f58":"稀土产业","f60":1988.1,"f170":3.14}})';
const r2 = parse(S2);
ok("★ 解析 930598 成功", !!r2, JSON.stringify(r2));
if (r2) ok("  涨跌幅 +3.14%", Math.abs(r2.pct - 3.14) < 0.01, String(r2.pct));

// 没有 f170 时用 price/prev 算
const S3 = 'x({"data":{"f43":110,"f58":"测试","f60":100}})';
const r3 = parse(S3);
ok("★ 缺 f170 → 用 price/prev 算", r3 && Math.abs(r3.pct - 10) < 0.01, r3 ? String(r3.pct) : "null");

// 有 f170 但没 f60 → 反推 prev
const S4 = 'x({"data":{"f43":110,"f58":"测试","f170":10}})';
const r4 = parse(S4);
ok("★ 缺 f60 → 反推 prev", r4 && Math.abs(r4.prev - 100) < 0.01, r4 ? String(r4.prev) : "null");

// 异常情况
ok("无效 JSON → null", parse('x({"data":null})') === null);
ok("价格为 0 → null", parse('x({"data":{"f43":0,"f60":100}})') === null);

// ★ 时间戳转换：f86 是秒级 epoch，不能直接切片
console.log("\n--- tsToYmd ---");
const tsToYmd = new Function(`
function tsToYmd(sec) {
  const n = +sec;
  if (!n || !isFinite(n)) return "";
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return \`\${y}\${m}\${dd}\`;
}
return tsToYmd;`)();

ok("★ 秒级 epoch 1796718523 → 20261208",
   tsToYmd(1796718523) === "20261208", tsToYmd(1796718523));
ok("★ 不会再产出 17967185 这种假日期",
   tsToYmd(1796718523) !== "17967185");
ok("毫秒级也能处理", tsToYmd(1796718523000) === "20261208");
ok("空值 → 空串", tsToYmd(null) === "");
ok("★ 源码用的是 tsToYmd(d.f86)",
   src.includes("date: tsToYmd(d.f86)"));
ok("★ 源码不再直接切 f86 的字符串",
   !/String\(d\.f86 \|\| ""\)\.replace/.test(src));

// 源码层面
console.log("\n--- 源码 ---");
ok("★ worker 没有 csindex 函数定义", !/async function csindex/.test(src));
ok("★ 有 emSingle", /async function emSingle/.test(src));
ok("★ 中证/华证优先走 emSingle",
   /if \(csi \|\| huazheng\) \{\s*tries\.push\(\(\) => emSingle\("2\." ?\+ ?c\)\);/.test(src));
ok("★ 注释写明 csindex 已删、不要加回来", src.includes("csindex() 已删除，不要再加回来"));
ok("★ 用 stock/get 端点", src.includes("api/qt/stock/get"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
