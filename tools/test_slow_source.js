// 慢接口的容错：Worker emSingle 重试 + 页面超时放宽
const fs = require("fs");
const wkj = fs.readFileSync("tools/worker.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

console.log("--- Worker emSingle 重试 ---");
ok("★ 有 2 轮循环", /for \(let round = 0; round < 2; round\+\+\)/.test(wkj));
ok("★ 内层仍是 3 镜像", /for \(const h of hosts\)/.test(wkj));
ok("★ 单次超时 5000ms",
   /fetchText\(url, "https:\/\/quote\.eastmoney\.com\/", null, 5000\)/.test(wkj));
ok("★ 第二轮成功标注「重试」",
   /src: round === 0 \? "东财单只" : "东财单只\(重试\)"/.test(wkj));
ok("★ 注释记录了实测耗时（6.9/53/26 秒）",
   wkj.includes("6.9 秒") && wkj.includes("53 秒"));
ok("★ 最坏尝试次数 = 2 轮 × 3 镜像",
   (wkj.match(/for \(const h of hosts\)/g) || []).length >= 1 && wkj.includes("round < 2"));

console.log("\n--- 页面超时 ---");
ok("★ Worker 超时放宽到 45000ms",
   /fetchWithTimeout\(withCode\(proxyUrl\(\), code\), 45000\)/.test(html));
ok("★ 不再是旧的 20000",
   !/fetchWithTimeout\(withCode\(proxyUrl\(\), code\), 20000\)/.test(html));
ok("★ 注释解释了为什么放宽",
   html.includes("980138 第 1 次 6.9 秒成功"));

console.log("\n--- 诊断面板仍能显示数据 ---");
ok("★ 自建代理成功时显示时间戳",
   html.includes("无源时间戳"));
ok("★ 有 ts 时显示「N小时前」",
   html.includes("小时前") || html.includes("Math.round(sec/3600)"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
