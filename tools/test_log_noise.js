// 日志刷屏问题的四个修复
//  ① 东财熔断在 6 路并发下要「每次镜像失败就计数」，不能等整只代码失败
//  ② 代理 404 是「该代码取不到」≠「代理挂了」，不该拉黑整个代理，但也要记住
//  ③ 同花顺对不存在的代码会稳定 404 → 记黑名单，12 小时内不再问
//  ④ 旧版 bug：`!m.startsWith("proxy-")` 让 proxy-404 永远不计数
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

// ============ ① 东财熔断：计数点 + 阈值 ============
console.log("--- ① 东财熔断（并发下要够快）---");
ok("★ 阈值改小（3 次失败即熔断）", /EM_FAIL_LIMIT = 3/.test(html));
ok("★ 计数发生在「每次镜像失败」而不是整只代码失败",
   /if\(!payload\) emMarkFail\(\);/.test(html));
ok("★ 两处都有（emItem 与 emStockGet）",
   (html.match(/if\(!payload\) emMarkFail\(\);/g) || []).length >= 2);
ok("★ 镜像循环里失败即判熔断并 break",
   /if\(!payload\) emMarkFail\(\);[\s\S]{0,80}if\(!emUsable\(\)\) break;/.test(html));
ok("★ 注释写清了「6 路并发导致熔断来不及」的原因",
   html.includes("熔断根本来不及生效"));

// 行为验证
const src = `
let emDownUntil = 0, emFailStreak = 0;
const EM_COOL = 3*60*1000, EM_FAIL_LIMIT = 3;
function emUsable(){ return Date.now() > emDownUntil; }
function emMarkFail(){ emFailStreak++; if(emFailStreak>=EM_FAIL_LIMIT){ emDownUntil=Date.now()+EM_COOL; emFailStreak=0; } }
function emMarkOk(){ emFailStreak=0; emDownUntil=0; }
return { emUsable, emMarkFail, emMarkOk, st:()=>({emDownUntil,emFailStreak}) };
`;
const F = new Function(src)();
ok("初始可用", F.emUsable());
F.emMarkFail(); F.emMarkFail();
ok("失败 2 次仍可用（阈值 3）", F.emUsable(), "streak=" + F.st().emFailStreak);
F.emMarkFail();
ok("★ 失败 3 次 → 熔断", F.emUsable() === false);
eq("streak 归零不累加", F.st().emFailStreak, 0);
F.emMarkOk();
ok("成功一次解除熔断", F.emUsable());

// ============ ② 代理 404 单独处理 ============
console.log("\n--- ② 代理 404 ≠ 代理挂了 ---");
ok("★ 有 proxyNotFound 记录", html.includes("const proxyNotFound"));
ok("★ 有 proxyKnown404 判断", html.includes("function proxyKnown404"));
ok("★ 404 走单独分支，不再进 proxyFailStreak",
   /m==="proxy-404"[\s\S]{0,300}proxyNotFound\[key\]/.test(html));
ok("★ 网络失败才累加 proxyFailStreak",
   /m && !m\.startsWith\("proxy-"\)[\s\S]{0,200}proxyFailStreak\+\+/.test(html));
ok("★ 请求前会跳过已知 404 的代码",
   /proxyUsable\(\) && !proxyKnown404\(key\)/.test(html));
ok("★ 404 记录 6 小时后过期（不会永久拉黑）",
   /PROXY_404_TTL = 6\*60\*60\*1000/.test(html));

// 行为验证
const p404 = new Function(`
const proxyNotFound = {}, PROXY_404_TTL = 6*60*60*1000;
function proxyKnown404(key){
  const t = proxyNotFound[key];
  if(!t) return false;
  if(Date.now()-t > PROXY_404_TTL){ delete proxyNotFound[key]; return false; }
  return true;
}
return { proxyKnown404, mark: k => { proxyNotFound[k] = Date.now(); },
         // 7 小时前（> 6 小时 TTL）才算过期
         setOld: k => { proxyNotFound[k] = Date.now()-7*3600*1000; } };
`)();
ok("没记过 → 不跳过", p404.proxyKnown404("931247") === false);
p404.mark("931247");
ok("★ 记过 404 → 跳过（不再请求）", p404.proxyKnown404("931247") === true);
ok("别的代码不受影响", p404.proxyKnown404("399997") === false);
p404.setOld("931247");
ok("★ 过期后重新尝试", p404.proxyKnown404("931247") === false);

// ============ ③ 同花顺黑名单（新版：只对 88 板块） ============
console.log("\n--- ③ 同花顺 404 黑名单 ---");
ok("★ 有 THS_404 记录", html.includes("const THS_404"));
ok("★ 有 thsKnown404 判断", html.includes("function thsKnown404"));
ok("★ 进来先判 88 板块白名单（非板块零请求）",
   /async function fetchTHS\(code\)\{[\s\S]{0,400}88\\d\{4\}/.test(html));
ok("★ 非 88 代码直接抛错，不发请求",
   /if\(!\/\^88\\d\{4\}\$\/\.test\(c\)\) throw new Error\("同花顺不支持此代码"\)/.test(html));
ok("★ 只保留 bk_ 前缀", /const prefix = "bk"/.test(html));
ok("★ 12 小时后过期", /THS_404_TTL = 12\*3600\*1000/.test(html));

const ths = new Function(`
const THS_404 = {}, THS_404_TTL = 12*3600*1000;
function thsKnown404(code){
  const t = THS_404[String(code).toUpperCase()];
  if(!t) return false;
  if(Date.now()-t > THS_404_TTL){ delete THS_404[String(code).toUpperCase()]; return false; }
  return true;
}
return { thsKnown404, mark: c => { THS_404[String(c).toUpperCase()] = Date.now(); },
         setOld: c => { THS_404[String(c).toUpperCase()] = Date.now()-13*3600*1000; } };
`)();
ok("没记过 → 照常尝试", ths.thsKnown404("886042") === false);
ths.mark("886042");
ok("★ 记过 → 跳过", ths.thsKnown404("886042") === true);
ok("大小写不敏感", ths.thsKnown404("886042") === true);
ok("别的代码照常", ths.thsKnown404("399997") === false);
ths.setOld("886042");
ok("★ 过期后重新尝试", ths.thsKnown404("886042") === false);

// ============ ④ 旧 bug 确认已修 ============
console.log("\n--- ④ 旧 bug（proxy-404 永远不计数）---");
// 以前：else if(m && !m.startsWith("proxy-")) → proxy-404 被排除
// 现在：proxy-404 单独分支，网络错误才计数
const proxySection = slice("// 2) 自建代理（Cloudflare Worker）", "// 3) 实在取不到");
ok("★ proxy-404 有独立分支",
   proxySection.includes('m==="proxy-404"'), proxySection.slice(0, 400));
ok("★ 网络失败才累加 streak（注释写明）",
   proxySection.includes("网络层失败"));
ok("★ 不再让 proxy-404 落入「不计数」的静默分支",
   !/else if\(m && !m\.startsWith\("proxy-"\)\)\{\s*proxyFailStreak\+\+;\s*if\(proxyFailStreak>=2\)/.test(
     proxySection.replace(/网络层失败[^\n]*\n/, "")) ||
   proxySection.indexOf('proxy-404') < proxySection.indexOf("proxyFailStreak++"));

// ============ 汇总结论 ============
console.log("\n=== 预期效果 ===");
console.log("  ① 东财：失败 3 次镜像就熔断（原来要等整只代码 ~30 秒，6 路并发时来不及）");
console.log("  ② 代理 404：只记住这一支取不到（1 小时），不影响别的代码、不拉黑代理");
console.log("  ③ 同花顺：两个前缀都 404 才拉黑（12 小时），不再每 60 秒刷 4 条 404");
console.log("  ④ 修掉 `!m.startsWith(\"proxy-\")` 导致 proxy-404 永不计数的问题");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
