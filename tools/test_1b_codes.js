// 1B 系列代码（同花顺指数代码）能取到行情
// 根因：txCode() 只认 6 位数字和 sh/sz/hk/us 前缀，对 "1B0852" 返回 null
//       → 行情永远取不到 → 页面一直显示「重试」
// 修法：1Bxxxx → 补两个零 → sh00xxxx（腾讯实测 6 个全部可取）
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

// ============ ① 源码接线 ============
console.log("--- ① fetchersFor 支持 1B ---");
ok("★ 有 1B 识别正则", /const is1B = \/\^1B\(\\d\{4\}\)\$\/\.test\(c\)/.test(html));
ok("★ 补两个零", html.includes('const real = "00" + c.slice(2)'));
ok("★ 腾讯 sh+real", html.includes('add("tx1b", ()=>fetchTX("sh"+real))'));
ok("★ 东财 1.+real 兜底", html.includes('add("em1b", ()=>fetchEM("1."+real))'));
ok("★ 注释记录了实测数据", html.includes("1B0852 → 000852 → sh000852"));
ok("★ proxyCanFetch 放行 1B", /if\(\/\^1B\\d\{4\}\$\/\.test\(c\)\) return true;/.test(html));

// 旧实现仍然是坏的（作为对照，确认没被改回去）
const txCode = new Function(slice("function txCode", "/* 把各种来源的日期") +
                            "\nreturn txCode;")();
ok("（对照）txCode 对 1B0852 仍返回 null —— 所以必须走专门分支",
   txCode("1B0852") === null, String(txCode("1B0852")));

// ============ ② 转换逻辑 ============
console.log("\n--- ② 1B → 真实代码 ---");
const conv = (c) => "00" + c.slice(2);
const CASES = [
  ["1B0852", "000852", "中证1000"],
  ["1B0905", "000905", "中证500"],
  ["1B0690", "000690", "科创成长"],
  ["1B0680", "000680", "科创综指"],
  ["1B0932", "000932", "中证消费"],
  ["1B0016", "000016", "上证50"],
];
for (const [code, want, name] of CASES) {
  eq(`  ${code} → ${want}  (${name})`, conv(code), want);
}

// ============ ③ 同花顺也得放行 1B（部分可用） ============
console.log("\n--- ③ 同花顺对 1B 的处理 ---");
ok("★ fetchTHS 识别 1B", /const is1B = \/\^1B\\d\{4\}\$\/\.test\(c\)/.test(html));
ok("★ 1B 走 zs_ 前缀", /const prefixes = is88 \? \["bk"\] : \["zs"\]/.test(html));
ok("★ 注释记录同花顺 1B 覆盖不完整", html.includes("zs_1B0852  → 404"));
ok("★ 非 1B/88/6位 的代码直接跳过",
   /if\(!is1B && !is88 && !is6\) throw new Error\("同花顺不支持此代码"\)/.test(html));

// ============ ④ 真实网络验证 ============
console.log("\n--- ④ 实取腾讯行情（真实网络）---");
const https = require("https");
function tx(sym) {
  return new Promise((resolve) => {
    https.get(`https://qt.gtimg.cn/q=${sym}`, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        // GBK 解码：简单取 ASCII 部分足够判断 name 是否为空
        const s = buf.toString("latin1");
        const m = s.split('"')[1];
        if (!m) return resolve(null);
        const f = m.split("~");
        resolve({ name: f[1], price: f[3], pct: f[32] });
      });
    }).on("error", () => resolve(null));
  });
}

(async () => {
  for (const [code, real, name] of CASES) {
    const q = await tx("sh" + real);
    if (!q || !q.price) {
      ok(`  ${code} → sh${real} 取到行情`, false, "没取到");
      continue;
    }
    // 名称是 GBK，这里只验证价格有效 + 名称非空
    ok(`  ${code} → sh${real}  价格 ${q.price}  涨跌 ${q.pct}%`,
       !!q.price && +q.price > 0 && !!q.name);
  }

  console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
  process.exit(bad ? 1 : 0);
})();
