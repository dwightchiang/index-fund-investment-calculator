// ① 恒生科技/纳指 的标记修补（分位取不到的真因）
// ② 境外指数分区显示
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

// ============ 取出真实实现 ============
const { PROFILE_SRC } = require("./_deps.js");
const src = PROFILE_SRC + slice("function isOverseas(it)", "\nfunction migrate(s){");
const M = new Function(src + "\nreturn { isOverseas, repairSourceMarks };")();

// ============ ① isOverseas 判定 ============
console.log("--- ① 境外判定 ---");
eq("NDX → 境外", M.isOverseas({ code: "NDX" }), true);
eq("QQQ → 境外", M.isOverseas({ code: "QQQ" }), true);
eq("KWEB → 境外", M.isOverseas({ code: "KWEB" }), true);
eq("HSTECH → 境外", M.isOverseas({ code: "HSTECH" }), true);
eq("HS2083 → 境外", M.isOverseas({ code: "HS2083" }), true);
eq("399997 → A股", M.isOverseas({ code: "399997" }), false);
eq("931139 → A股", M.isOverseas({ code: "931139" }), false);
eq("1B0932 → A股", M.isOverseas({ code: "1B0932" }), false);
eq("980138 → A股", M.isOverseas({ code: "980138" }), false);
eq("H11136 → A股（华证，不是境外）", M.isOverseas({ code: "H11136" }), false);
eq("空 code → false", M.isOverseas({}), false);

// ============ ② 标记修补 ============
console.log("\n--- ② repairSourceMarks ---");
{
  // 用户实测的真实数据：恒生科技那行没有 bfw
  const s = { list1: [
    { code: "HSTECH", name: "恒生科技", unit: 10 },
    { code: "NDX", name: "纳斯达克100", unit: 10 },
    { code: "399997", name: "中证白酒", unit: 10 },
    { code: "H11136", name: "中国互联网", unit: 10 },
  ]};
  M.repairSourceMarks(s);
  const hs = s.list1.find(x => x.code === "HSTECH");
  eq("★ 恒生科技补上 bfw", hs.bfw, "HSTECH");
  eq("★ 恒生科技标记为境外", hs.os, true);
  const ndx = s.list1.find(x => x.code === "NDX");
  eq("★ 纳指补上 jc", ndx.jc, "NDX.GI");
  eq("★ 纳指补上 formula", ndx.formula, "jc20");
  eq("★ 纳指标记为境外", ndx.os, true);
  const a = s.list1.find(x => x.code === "399997");
  ok("★ A股不带 os 标记", !("os" in a), JSON.stringify(a));
  const h1 = s.list1.find(x => x.code === "H11136");
  ok("★ 华证 H11136 不带 os（它是 A 股）", !("os" in h1), JSON.stringify(h1));
}

// 幂等性
{
  const s = { list1: [{ code: "HSTECH", name: "恒生科技" }] };
  M.repairSourceMarks(s);
  const first = JSON.stringify(s);
  M.repairSourceMarks(s);
  M.repairSourceMarks(s);
  eq("★ 幂等：跑三次结果一致", JSON.stringify(s), first);
}

// 名字统一
{
  const s = { list1: [{ code: "HS2083", name: "恒生科技指数" }] };
  M.repairSourceMarks(s);
  eq("★ 旧名字统一成恒生科技", s.list1[0].name, "恒生科技");
  eq("★ HS2083 也补 bfw", s.list1[0].bfw, "HSTECH");
}

// 不误伤
{
  const s = { list1: [
    { code: "399006", name: "创业板指" },
    { code: "931079", name: "5G通信" },
  ]};
  M.repairSourceMarks(s);
  ok("★ 不误加 bfw", !s.list1.some(x => x.bfw));
  ok("★ 不误加 jc", !s.list1.some(x => x.jc));
  ok("★ 不误加 os", !s.list1.some(x => x.os));
}

// ============ ③ 调用位置：必须在 seedVer 判断之前 ============
console.log("\n--- ③ 调用时序（这是之前分位取不到的真因）---");
const migBody = slice("function migrate(s){", "const add=(bucket,seed,prefix,extra)=>{");
const iCall = migBody.indexOf("repairSourceMarks(s)");
const iGuard = migBody.indexOf("if(s.seedVer >= SEED_VER) return s");
ok("★ repairSourceMarks 在 migrate 里被调用", iCall >= 0);
ok("★ ★ 且在 `seedVer >= SEED_VER` 判断【之前】", iCall >= 0 && iGuard > iCall,
   `call@${iCall} guard@${iGuard}`);
ok("  注释说明了原因", migBody.includes("永远补不上") || migBody.includes("不依赖版本号"));

// ============ ④ 分区渲染 ============
console.log("\n--- ④ 分区渲染 ---");
ok("★ 按 os 拆成两组", /const osRows\s+= shown\.filter\(x=>isOverseas\(x\.it\)\);/.test(html));
ok("★ A股组", /const aRows\s+= shown\.filter\(x=>!isOverseas\(x\.it\)\);/.test(html));
ok("★ 境外段有小计", /const osSum = sumOf\(osRows\);/.test(html));
ok("★ 有 sectionHead 标题", html.includes("const sectionHead = (title, note)=>"));
ok("★ 标题写「境外指数」", html.includes('sectionHead("境外指数"'));
ok("★ 小计显示「触发 N 个 ¥X」", /触发 \$\{osSum\.n\} 个 ¥\$\{osSum\.hitSum\}/.test(html));
ok("★ 无触发时也提示", html.includes("今日无触发"));
ok("★ 只加正向触发（与合计数一致）",
   /if\(r\.tag==="hit" && r\.amount > 0\)\{ hitSum \+= r\.amount; n\+\+; \}/.test(html));
ok("★ 最后一次性写入 DOM", /box\.innerHTML = html1;/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
