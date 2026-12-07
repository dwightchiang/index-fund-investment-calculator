// 同花顺只对板块(88xxxx)发请求 + 东财指数退避
// 实测依据：
//   zs_399997 / zs_931139 / zs_980138 / zs_H11136 全部 HTTPError（指数无 zs 数据）
//   bk_886042（存储芯片板块）→ 200 有数据
//   东财对本地 IP 是持续限流（RemoteDisconnected），固定 3 分钟冷却会周期性刷屏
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

// ============ ① 同花顺只对 88xxxx 发请求 ============
console.log("--- ① 同花顺：非板块代码零请求 ---");
ok("★ 有 88xxxx 白名单判断", /\/\^88\\d\{4\}\$\/\.test\(c\)/.test(html));
ok("★ 非 88 代码直接抛错（不发 zs_ 请求）",
   /if\(!\/\^88\\d\{4\}\$\/\.test\(c\)\) throw new Error\("同花顺不支持此代码"\)/.test(html));
ok("★ 只保留 bk_ 前缀，删掉 zs_ 循环",
   /const prefix = "bk"/.test(html) && !/for\(const prefix of \["zs","bk"\]\)/.test(html));
ok("★ 注释写清了实测依据（zs_ 对指数全 404）",
   html.includes("zs_ 前缀对 A股指数/中证/国证/华证 全是 404"));

// 行为验证：用真函数
const thsSrc = slice("async function fetchTHS(code){", "async function fetchTHSPrev");
// 补上依赖，构造可执行环境
const F = new Function("THS_404", "thsKnown404", "loadScript", "window", "Date",
                       thsSrc + "\nreturn fetchTHS;");
const calls = [];
const loadScriptStub = async (u) => { calls.push(u); throw new Error("404"); };
let THS_404 = {};
const thsKnown404 = (c) => !!THS_404[c];
const windowObj = {};

const fetchTHS = F(THS_404, thsKnown404, loadScriptStub, windowObj, Date);

(async () => {
  // 非板块代码 → 零请求
  calls.length = 0;
  let err = null;
  try { await fetchTHS("931139"); } catch (e) { err = e.message; }
  ok("★ 中证 931139 → 零请求", calls.length === 0, "calls=" + calls.length);
  ok("错误信息正确", err === "同花顺不支持此代码", err);

  // 板块代码 → 只发 bk_ 一次
  calls.length = 0;
  try { await fetchTHS("886042"); } catch (e) {}
  ok("★ 板块 886042 → 只发 bk_ 一次", calls.length === 1, "calls=" + calls.length);
  ok("且是 bk_ 前缀", calls[0].includes("bk_886042"), calls[0]);
  ok("★ 失败后记入黑名单", THS_404["886042"] !== undefined, JSON.stringify(THS_404));

  // 黑名单命中 → 不再请求
  calls.length = 0;
  try { await fetchTHS("886042"); } catch (e) {}
  ok("★ 第二次直接跳过（黑名单）", calls.length === 0, "calls=" + calls.length);

  console.log();
  console.log("--- ② 东财指数退避 ---");
  const em = new Function(`
let emDownUntil = 0, emFailStreak = 0, emCool = 3*60*1000;
const EM_COOL_BASE = 3*60*1000, EM_COOL_MAX = 30*60*1000, EM_FAIL_LIMIT = 3;
function emUsable(){ return Date.now() > emDownUntil; }
function emMarkFail(){
  emFailStreak++;
  if(emFailStreak >= EM_FAIL_LIMIT){
    emDownUntil = Date.now() + emCool;
    emFailStreak = 0;
    emCool = Math.min(emCool * 2, EM_COOL_MAX);
  }
}
function emMarkOk(){ emFailStreak = 0; emDownUntil = 0; emCool = EM_COOL_BASE; }
return { emUsable, emMarkFail, emMarkOk, st: () => ({ emCool, emDownUntil, emFailStreak }) };
`)();

  // 第一次触发：emDownUntil 用当前 emCool(3分)，随后 emCool 翻倍备用
  em.emMarkFail(); em.emMarkFail(); em.emMarkFail();
  const firstWindow = em.st().emDownUntil - Date.now();
  ok("★ 第一次熔断窗口 ≈ 3 分钟", Math.abs(firstWindow - 3*60*1000) < 5000, firstWindow);
  ok("emCool 已翻倍到 6 分钟（为下一次准备）", em.st().emCool === 6*60*1000, em.st().emCool);
  // 模拟冷却结束后又失败：这次窗口是 6 分钟
  em.emDownUntil = 0;
  em.emMarkFail(); em.emMarkFail(); em.emMarkFail();
  const secondWindow = em.st().emDownUntil - Date.now();
  ok("★ 第二次熔断窗口 ≈ 6 分钟（翻倍生效）", Math.abs(secondWindow - 6*60*1000) < 5000, secondWindow);
  // 再失败几次到封顶
  em.emDownUntil = 0; em.emMarkFail(); em.emMarkFail(); em.emMarkFail();
  em.emDownUntil = 0; em.emMarkFail(); em.emMarkFail(); em.emMarkFail();
  em.emDownUntil = 0; em.emMarkFail(); em.emMarkFail(); em.emMarkFail();
  ok("★ 持续限流 → emCool 封顶 30 分钟", em.st().emCool === 30*60*1000, em.st().emCool);
  // 成功一次复位
  em.emMarkOk();
  ok("★ 成功一次复位到 3 分钟", em.st().emCool === 3*60*1000, em.st().emCool);
  ok("复位后可用", em.emUsable());

  // ============ ③ 源码接线 ============
  console.log();
  console.log("--- ③ 源码 ---");
  ok("★ EM_COOL_BASE / EM_COOL_MAX / emCool 都在", 
     html.includes("EM_COOL_BASE") && html.includes("EM_COOL_MAX") && html.includes("let emCool"));
  ok("★ 退避逻辑 Math.min(emCool * 2, EM_COOL_MAX)",
     html.includes("emCool = Math.min(emCool * 2, EM_COOL_MAX)"));
  ok("★ 成功复位 emCool = EM_COOL_BASE",
     html.includes("emCool = EM_COOL_BASE"));

  console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
  process.exit(bad ? 1 : 0);
})();
