// 超时不应该被当成 404 长期拉黑
// 用户 2026-12-10：「980138 / H11136 上周能取，这周不行」
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

// ============ ① proxyCanFetch 覆盖这两个代码 ============
console.log("--- ① 允许请求（静态判断）---");
const canSrc = html.slice(html.indexOf("function proxyCanFetch"),
                           html.indexOf("function proxyKnown404"));
const canFetch = new Function(canSrc + "\nreturn proxyCanFetch;")();
ok("★ 980138（6位数字）→ 允许", canFetch("980138"));
ok("★ H11136（H+5位）→ 允许", canFetch("H11136"));
ok("★ 931139 → 允许", canFetch("931139"));
ok("★ 1B0852 → 允许", canFetch("1B0852"));
eq("NDX（纯字母）→ 不请求 Worker", canFetch("NDX"), false);

// ============ ② 超时 vs 404 分开处理 ============
console.log("\n--- ② 超时 ≠ 404 ---");
ok("★ 有 proxySlow 计数器", html.includes("const proxySlow = {};"));
ok("★ 超时走独立分支", /else if\(\/timeout\|abort\|timed out\/i\.test\(m\)\)\{/.test(html));
ok("★ 404 才记 proxyNotFound",
   /m==="proxy-404"\)\{[\s\S]{0,400}proxyNotFound\[key\] = Date\.now\(\)/.test(html));
ok("★ 超时只计数，不全量拉黑",
   /proxySlow\[key\] = \(proxySlow\[key\] \|\| 0\) \+ 1;/.test(html));
ok("★ 连续 3 次超时才短暂冷却", /if\(proxySlow\[key\] >= 3\)\{/.test(html));
ok("★ 冷却只有 5 分钟（不是 6 小时）",
   /proxyNotFound\[key\] = Date\.now\(\) - PROXY_404_TTL \+ 5\*60\*1000;/.test(html));
ok("★ 注释写明了 980138/H11136 的实测", html.includes("12–30 秒"));
ok("★ 注释写明「上周行、这周不行」的根因",
   html.includes("上周行、这周不行"));

// ============ ③ 行为模拟 ============
console.log("\n--- ③ 行为模拟：超时后仍会重试 ---");
const TTL = 6 * 60 * 60 * 1000;
function simulate(errMsg, slowCount, notFoundAt, now) {
  const proxyNotFound = {};
  const proxySlow = { X: slowCount };
  if (notFoundAt) proxyNotFound.X = notFoundAt;
  // 复刻核心逻辑
  const m = errMsg;
  if (m === "proxy-404") {
    proxyNotFound.X = now;
  } else if (/timeout|abort|timed out/i.test(m)) {
    proxySlow.X = (proxySlow.X || 0) + 1;
    if (proxySlow.X >= 3) {
      proxyNotFound.X = now - TTL + 5 * 60 * 1000;
      proxySlow.X = 0;
    }
  }
  const t = proxyNotFound.X;
  const blocked = t && (now - t <= TTL);
  return { blocked: !!blocked, slow: proxySlow.X };
}
const NOW = Date.now();
eq("★ 第 1 次超时 → 不拉黑（下一轮还会试）",
   simulate("timeout", 0, null, NOW).blocked, false);
eq("  第 2 次超时 → 仍不拉黑",
   simulate("timeout", 1, null, NOW).blocked, false);
eq("  第 3 次超时 → 短暂冷却（5 分钟）",
   simulate("timeout", 2, null, NOW).blocked, true);
// 直接验算冷却语义：proxyNotFound 里存的是 (now - TTL + 5min)，
// 意味着「再过 5 分钟就过期」——验算它确实只挡 5 分钟
{
  const N = NOW;
  // 触发时写入：now - TTL + 5min，含义是「5 分钟后正好过期」
  const storedAt = N - TTL + 5 * 60 * 1000;
  const blockedAt = (t) => (t - storedAt) <= TTL;
  ok("★ 刚触发冷却 → 挡", blockedAt(N));
  ok("★ 3 分钟后 → 仍挡", blockedAt(N + 3*60*1000));
  ok("★ 5 分钟后 → 放行", !blockedAt(N + 5*60*1000 + 1000));
  ok("★ 6 小时后 → 早该放行", !blockedAt(N + TTL + 1000));
}
eq("  明确 404 → 拉黑 6 小时",
   simulate("proxy-404", 0, null, NOW).blocked, true);

// ============ ④ 之前为什么会一整天不行 ============
console.log("\n--- ④ 根因说明 ---");
ok("★ 修前：超时会走 proxy-404 分支（已删除）",
   !/m==="proxy-404"\|\|.*timeout/.test(html));
ok("  PROXY_404_TTL = 6 小时", html.includes("PROXY_404_TTL = 6*60*60*1000"));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
