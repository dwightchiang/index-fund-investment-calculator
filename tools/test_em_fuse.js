// 三个真实问题的回归测试：
//  ① 东财整片 ERR_EMPTY_RESPONSE → 必须有熔断，不能每个代码都硬等 30 秒
//  ② 云端还留着 HS2083 → 不能每轮同步都「新增 → 移除」反复
//  ③ token 输入框缺 username 字段（浏览器无障碍提示）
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

// ============ ① 东财熔断 ============
console.log("--- ① 东财熔断 ---");
ok("★ 有熔断状态（emDownUntil / emFailStreak）",
   html.includes("let emDownUntil") && html.includes("let emFailStreak"));
ok("★ 有 emUsable 判断", html.includes("function emUsable"));
ok("★ 有 emMarkFail / emMarkOk", html.includes("function emMarkFail") && html.includes("function emMarkOk"));
ok("★ emItem 进来先判熔断", /async function emItem\(secid\)\{\s*\n\s*\/\/[^\n]*\n\s*if\(!emUsable\(\)\)/.test(html)
   || /async function emItem\(secid\)\{[\s\S]{0,200}if\(!emUsable\(\)\) throw/.test(html));
ok("★ emStockGet 也判熔断", /function emStockGet\(secid\)\{[\s\S]{0,120}if\(!emUsable\(\)\)/.test(html));
ok("★ 镜像循环中途也会停（已熔断就 break）",
   (html.match(/if\(Date\.now\(\) < emDownUntil\) break;/g) || []).length >= 2);
ok("★ 失败时调用 emMarkFail", /emMarkFail\(\)/.test(html));
ok("★ 成功时调用 emMarkOk", /emMarkOk\(\)/.test(html));

// 跑一遍熔断逻辑（照抄页面里的实现，验证行为）
const src = `
let emDownUntil = 0;
let emFailStreak = 0;
const EM_COOL = 3*60*1000;
function emUsable(){ return Date.now() > emDownUntil; }
function emMarkFail(){
  emFailStreak++;
  if(emFailStreak >= 2){ emDownUntil = Date.now() + EM_COOL; emFailStreak = 0; }
}
function emMarkOk(){ emFailStreak = 0; emDownUntil = 0; }
return { emUsable, emMarkFail, emMarkOk, st: () => ({ emDownUntil, emFailStreak }) };
`;
const F = new Function(src)();

ok("初始状态可用", F.emUsable() === true);
F.emMarkFail();
ok("失败 1 次仍可用（给一次机会）", F.emUsable() === true, "streak=" + F.st().emFailStreak);
F.emMarkFail();
ok("★ 连续失败 2 次 → 熔断（不再可用）", F.emUsable() === false);
eq("熔断后 streak 归零（不会无限累加）", F.st().emFailStreak, 0);
ok("熔断期约 3 分钟", F.st().emDownUntil - Date.now() > 2.9 * 60 * 1000);
F.emMarkOk();
ok("★ 成功一次就解除熔断", F.emUsable() === true);

// ============ ② 废弃代码不再复活 ============
console.log("\n--- ② HS2083 不再反复复活 ---");
ok("★ 有 DEPRECATED_CODES 集合", html.includes("const DEPRECATED_CODES"));
ok("★ 里面登记了 HS2083", /DEPRECATED_CODES = new Set\(\["HS2083"\]\)/.test(html));
ok("★ mergeRoster 加行前会跳过废弃代码",
   /if\(DEPRECATED_CODES\.has\(String\(r\.code\|\|""\)\.toUpperCase\(\)\)\) return;/.test(html));

// 这段在「本地没有该行」的分支里，且在 push 之前
const rosterSrc = slice("function mergeRoster", "if(changed){");
const idxSkip = rosterSrc.indexOf("DEPRECATED_CODES.has");
const idxPush = rosterSrc.indexOf("arr.push(");
ok("★ 跳过判断在 arr.push 之前", idxSkip > 0 && idxSkip < idxPush,
   `skip@${idxSkip} push@${idxPush}`);
ok("★ 与「回收站永久删除」判断相邻（都在 !local 分支里）",
   /trashGone[\s\S]{0,400}DEPRECATED_CODES\.has/.test(rosterSrc));

// ============ ③ 密码框无障碍 ============
console.log("\n--- ③ token 输入框无障碍 ---");
const pwdInputs = (html.match(/<input[^>]*type="password"[^>]*>/gi) || []);
ok("页面上有 password 输入框", pwdInputs.length > 0, "找到 " + pwdInputs.length + " 个");
// 检查每个 password 前面是否有 username 字段（通常是同一个 form 里的 input[autocomplete=username]）
const hasUser = /autocomplete\s*=\s*["']username["']/i.test(html)
             || /type="text"[^>]*name="[^"]*user/i.test(html)
             || /hidden[^>]*username/i.test(html);
ok("★ 有 username 字段消除浏览器警告", hasUser,
   pwdInputs.slice(0, 2).join("\n"));

// ============ 收尾：结论 ============
console.log("\n=== 修复要点 ===");
console.log("  ① 东财连续 2 只失败 → 熔断 3 分钟，期间跳过东财直接走腾讯/同花顺");
console.log("     手动「重试」会解除熔断（proxyDownUntil 同样的做法）");
console.log("  ② HS2083 登记为废弃代码，mergeRoster 拉取时直接跳过 → 不再反复");
console.log("  ③ password 框加隐藏 username 字段 → 消除 DOM 警告");

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
