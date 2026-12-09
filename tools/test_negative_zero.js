// 负值按 0 计（用户要求：昨天未投为负数，今天按 0 累加）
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

// ============ ① 合计条 ============
console.log("--- ① 合计条 ---");
const renderSrc = slice("function renderSnapTotals", "\n/* ---------- 选项卡");
ok("★ 用 Math.max(0, ...) 处理基准", /const bAdd = Math\.max\(0, b\.total\);/.test(renderSrc));
ok("★ 用 Math.max(0, ...) 处理今日", /const tAdd = Math\.max\(0, todayTotal\);/.test(renderSrc));
ok("★ 相加用的是 0 化后的值", /bAdd \+ tAdd/.test(renderSrc));
ok("★ 显示时保留原值（能看到负）", /\$\{b\.total\}/.test(renderSrc));
ok("★ 有「负值按 0 计」提示", renderSrc.includes("负值按 0 计"));

// 行为验证
const boxObj = { style: {}, innerHTML: "" };
// 用可变基准，方便测不同场景
let __baseTotal = 403;
const render = new Function("state", "snapBase", "$",
  renderSrc.replace("function renderSnapTotals", "return function renderSnapTotals") + ";")({}, () => ({
    date: "2026-12-08", get total(){ return __baseTotal; }, rows: {},
  }), () => boxObj);

// 场景：基准 403（正），今日 -50（负）
boxObj.innerHTML = "";
render(-50);
ok("★ 基准403 + 今日-50 → 合计 403（今日负值按0）",
   boxObj.innerHTML.includes(">¥403<"), boxObj.innerHTML);
ok("  显示今日原值 -50",
   boxObj.innerHTML.includes("-50"), boxObj.innerHTML);

// 场景：基准 -20（负），今日 0
__baseTotal = -20;
boxObj.innerHTML = "";
render(0);
ok("★ 基准-20 + 今日0 → 合计 0（基准负值按0）",
   boxObj.innerHTML.includes(">¥0<") || boxObj.innerHTML.includes("<b>¥0</b>"),
   boxObj.innerHTML);

// 场景：都为正
__baseTotal = 403;
boxObj.innerHTML = "";
render(100);
ok("★ 基准403 + 今日100 = 503", boxObj.innerHTML.includes("503"), boxObj.innerHTML);
ok("  没有「负值按0」提示", !boxObj.innerHTML.includes("负值按 0 计"), boxObj.innerHTML);

// ============ ② 每行的两日合计 ============
console.log("\n--- ② 每行 snapHint ---");
ok("★ 行内也做了 max(0,...)",
   /const baseAdd = Math\.max\(0, baseRaw\);/.test(html) &&
   /const curAdd  = Math\.max\(0, curRaw\);/.test(html));
ok("★ 行内保留原值显示", /基准¥\$\{baseRaw\}/.test(html));
ok("★ 行内也有负值提示", /negNote/.test(html));

// ============ ③ 快照合计本身 ============
console.log("\n--- ③ snapCaptureCurrent ---");
ok("★ 快照合计只累加正数（amt>0）",
   /if\(r\.tag==="hit" && amt>0\) total \+= amt;/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
