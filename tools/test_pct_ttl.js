// 手填涨跌「多久过期」：默认 15 分钟，到点自动清除，回到实时行情
// 用户要求（2026-12-21）：「手填的涨跌幅 15 分钟后自动失效，清除，
//   另外在设置页面加一个设置多久涨跌幅过期的入口」。
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };
const eq = (n, g, w) => { const s = JSON.stringify(g) === JSON.stringify(w);
  s ? pass++ : bad++;
  console.log(`${s ? "✓" : "✗"} ${n}` + (s ? "" : `\n    got=${JSON.stringify(g)}\n    want=${JSON.stringify(w)}`)); };

function extractFn(src, name){
  const i = src.indexOf("function " + name + "(");
  if(i < 0) return null;
  const j = src.indexOf("{", i);
  let depth = 0, k = j;
  for(; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(depth === 0){ k++; break; } }
  }
  return src.slice(i, k);
}

const num = v => {
  if(v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/%/g, "").trim());
  return isFinite(n) ? n : null;
};

console.log("--- ① 设置页入口 ---");
ok("★ 有「有效期」输入框", html.includes('id="pctTtlInput"'));
ok("★ 有保存按钮", html.includes('id="btnPctTtlSave"'));
ok("★ 说明文字写清「默认 15」", /手填涨跌的有效期（分钟，默认 15）/.test(html));
ok("★ 设置项参与云端同步（换设备/清缓存后能恢复）",
   /SETTING_KEYS_STR = \[[^\]]*"pctTtlMin"/.test(html));
ok("★ 输入框初始化时回填", /syncPctTtlInput\(\);/.test(html) && /function syncPctTtlInput\(\)/.test(html));
ok("★ 每分钟查一次是否过期", /setInterval\(\(\)=>\{ const a=pctAdoptLive\(\); const b=pctSweep\(\);[\s\S]{0,140}\}, 60\*1000\)/.test(html));

console.log("\n--- ② pctSweep 真跑（有效期判定）---");
const src = [extractFn(html, "pctTtlMin"), extractFn(html, "pctSweep")].join("\n");
let api = null;
try { api = new Function("num", "state", src + "\nreturn { pctTtlMin, pctSweep };")(num, {}); }
catch (e) { ok("★ 求值 pctSweep", false, e.message); }

if (api){
  const NOW = Date.now();
  const mkState = (ttl, items) => ({ pctTtlMin: ttl, list1: items, list2: [] });
  const it = (min, extra) => Object.assign({ code: "A", min: min ?? "", rev: 0 }, extra);
  const run = (ttl, items) => {
    const st = mkState(ttl, items);
    const f = new Function("num", "state", src + "\nreturn { pctTtlMin, pctSweep };")(num, st);
    const n = f.pctSweep();
    return { n, st };
  };

  const mk = (ttl) => new Function("num", "state", src + "\nreturn { pctTtlMin, pctSweep };")(num, { pctTtlMin: ttl });
  eq("★ 默认有效期是 15 分钟", mk("").pctTtlMin(), 15);
  eq("★ 0 / 负数 / 不填 → 回落到 15", [mk("0").pctTtlMin(), mk("-5").pctTtlMin(), mk(undefined).pctTtlMin()], [15, 15, 15]);
  eq("★ 自己设成 30 就是 30", mk("30").pctTtlMin(), 30);

  // 5 分钟前填的 → 保留
  let r = run("15", [it("", { mpct: "1.2", mpctAt: NOW - 5*60000 })]);
  eq("★ 5 分钟前填的：不清", r.n, 0);
  eq("★ 值还在", r.st.list1[0].mpct, "1.2");

  // 16 分钟前填的 → 清掉（三个手填字段 + 时间戳 + 日期）
  r = run("15", [it("", { mpct: "1.2", mpct2: "2", mpct3: "3", mpctAt: NOW - 16*60000, mpctDay: "20261221" })]);
  eq("★ 16 分钟前填的：清掉 1 条", r.n, 1);
  eq("★ 三个手填字段都清空", [r.st.list1[0].mpct, r.st.list1[0].mpct2, r.st.list1[0].mpct3], [undefined, undefined, undefined]);
  eq("★ 时间戳/日期一起清掉", [r.st.list1[0].mpctAt, r.st.list1[0].mpctDay], [undefined, undefined]);
  ok("★ rev 更新（云端合并知道这里变了）", r.st.list1[0].rev > 0);

  // 设成 30 分钟 → 20 分钟前的还算新鲜
  r = run("30", [it("", { mpct: "1.2", mpctAt: NOW - 20*60000 })]);
  eq("★ 有效期 30 分钟时，20 分钟前填的保留", r.n, 0);

  // 只有值、没有时间戳（老数据 / 导入）→ 当作过期
  r = run("15", [it("", { mpct: "1.2" })]);
  eq("★ 没有时间戳的手填值 → 清掉", r.n, 1);
  eq("★ 清成空", r.st.list1[0].mpct, undefined);

  // 本来就没有手填值的行 → 不动
  r = run("15", [it("12.3", {})]);
  eq("★ 没有手填涨跌的行：不动", r.n, 0);
  eq("★ 分位不受影响", r.st.list1[0].min, "12.3");

  // list2（行业清单）也一起清
  const st2 = { pctTtlMin: "15", list1: [], list2: [it("", { mpct2: "9", mpctAt: NOW - 60*60000 })] };
  const f2 = new Function("num", "state", src + "\nreturn { pctTtlMin, pctSweep };")(num, st2);
  eq("★ 行业清单(list2)也清", f2.pctSweep(), 1);
}

console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
