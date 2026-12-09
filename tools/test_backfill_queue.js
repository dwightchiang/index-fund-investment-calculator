// 后台补全队列：串行、退避、只补缺的
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① 接线 ============
console.log("--- ① 接线 ---");
ok("★ 有 QUEUE 结构", html.includes("const QUEUE = {"));
ok("★ 有 queueNeed（挑出要补的）", html.includes("function queueNeed()"));
ok("★ 有 queueFetchOne", html.includes("async function queueFetchOne"));
ok("★ 有 queueTick 主循环", html.includes("async function queueTick"));
ok("★ 有 needFewMinutes（盘中让路）", html.includes("function needFewMinutes"));
ok("★ 有 status2 显示进度", html.includes('id="status2"'));
ok("★ 30 秒定时唤醒", /\}, 30000\);/.test(html));
ok("★ 页面可见时启动", /visibilitychange/.test(html));

// ============ ② 关键设计 ============
console.log("\n--- ② 关键设计 ---");
ok("★ 串行：有 running 锁", /if\(QUEUE\.running\) return;/.test(html));
ok("★ 一次只取一个（need[0]）", /const code = need\[0\];/.test(html));
ok("★ 页面不可见时不跑",
   /document\.visibilityState !== "visible"\) return;/.test(html));
ok("★ 盘中让路（不抢 refreshQuotes）",
   /if\(needFewMinutes\(\)\) \{ \/\* 需要新鲜数据时不在这里补 \*\/ return; \}/.test(html));
ok("★ 成功后退避 300ms（快速补下一个）",
   /fails === 0 \? 300 :/.test(html));
ok("★ 失败后退避指数增长", /Math\.min\(30000, 2000 \* Math\.pow\(2, Math\.min\(4, fails\)\)\)/.test(html));
ok("★ 有连续失败计数", /QUEUE\.fail\[code\] = \(QUEUE\.fail\[code\] \|\| 0\) \+ 1;/.test(html));
ok("★ 补到就渲染", /renderSoon\(\);\s*\n\s*return true;/.test(html));
ok("★ 强制重试（清 failCache）", /delete failCache\[code\];\s*\/\/ 强制重试/.test(html));
ok("★ 不补手填过的", /if\(num\(it\.mpct\) !== null\) return;/.test(html));
ok("★ 不补已有今天数据的", /if\(!d8 \|\| d8 >= today8\) return;/.test(html));

// ============ ③ 优先级：触发/临近优先 ============
console.log("\n--- ③ 优先级 ---");
ok("★ 按分位排序（<NEAR 优先）",
   /const ra = \(ma!==null && ma < NEAR\) \? 0 : 1;/.test(html));
ok("★ 有 minPctOfSafe 兜异常", html.includes("function minPctOfSafe"));

// ============ ④ 行为模拟：退避曲线 ============
console.log("\n--- ④ 退避曲线 ---");
function backoff(fails) {
  return fails === 0 ? 300 : Math.min(30000, 2000 * Math.pow(2, Math.min(4, fails)));
}
eq("成功(0次失败) → 300ms", backoff(0), 300);
eq("失败1次 → 4s", backoff(1), 4000);
eq("失败2次 → 8s", backoff(2), 8000);
eq("失败3次 → 16s", backoff(3), 16000);
eq("失败4次 → 32s→封顶 30s", backoff(4), 30000);
eq("失败10次 → 仍封顶 30s", backoff(10), 30000);
ok("★ 退避不会无限增长（最长 30 秒）", backoff(100) === 30000);

// ============ ⑤ 不会打爆接口 ============
console.log("\n--- ⑤ 限流保护 ---");
ok("★ 单飞：同一时刻只有一个在途", /QUEUE\.running = true;/.test(html));
ok("★ 完成后才解锁", /QUEUE\.running = false;/.test(html));
ok("★ 总耗时长则缩短等待", /ms > 20000 \? 1500 : backoff/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
