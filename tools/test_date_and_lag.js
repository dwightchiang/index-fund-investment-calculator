// 两处修复：
//  ① Worker em() 的 date 硬编码成 "" → 980138 取到价格却被页面当"非当天"丢弃
//  ② 页面「·4时前」黄色警告在非交易时段误报
const fs = require("fs");
const wkj = fs.readFileSync("tools/worker.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

// ============ ① em() 返回 date ============
console.log("--- ① Worker em() 的 date ---");
ok("★ em() 用 tsToYmd(tsSec) 生成 date（不再硬编码空串）",
   /date: tsToYmd\(tsSec\)/.test(wkj));
ok("★ em() 用 f124 时间戳",
   /const tsSec = it\.f124 \? \+it\.f124 : 0;/.test(wkj));
ok("★ 不再有 date: \"\" 硬编码",
   !/pct: \+\(it\.f3 \|\| 0\), date: ""/.test(wkj));
ok("★ tsToYmd 定义在使用它的函数之前",
   wkj.indexOf("function tsToYmd") < wkj.indexOf("async function em("),
   `tsToYmd@${wkj.indexOf("function tsToYmd")} em@${wkj.indexOf("async function em(")}`);
ok("★ tsToYmd 只定义一次",
   (wkj.match(/function tsToYmd/g) || []).length === 1);

// ============ ② 98xxxx 不再强制重试 ============
console.log("\n--- ② 98xxxx 不再卡住 ---");
ok("★ 98 分支优先用 emSingle（快）",
   /tries\.push\(\(\) => emSingle\("0\." \+ c\)\);/.test(wkj));
ok("★ 不再用 em(..., true) 强制重试（会硬等 6~36 秒）",
   !/tries\.push\(\(\) => em\("0\." \+ c, true\)\);/.test(wkj));
ok("★ 注释记录了实测耗时",
   wkj.includes("6~36 秒") || wkj.includes("6~36"));

// ============ ③ 滞后提示不误报 ============
console.log("\n--- ③ 「·4时前」警告 ---");
ok("★ 引入 inSession 判断",
   html.includes("const inSession = tradingNow();"));
ok("★ 非交易时段放宽到 20 小时",
   /const lagLimit = inSession \? 120 : 20\*3600;/.test(html));
ok("★ 只在超过 lagLimit 时提示",
   /qAge > lagLimit/.test(html));
ok("★ 超过一天显示「天」",
   html.includes('Math.round(qAge/86400)+"天"'));
ok("★ 注释说明为什么收盘后不该标黄",
   html.includes("非交易时段") && html.includes("实际是对的"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
