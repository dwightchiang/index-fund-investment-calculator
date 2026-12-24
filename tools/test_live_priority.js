// 涨跌取值优先级：实时优先，手填只在拉不到行情时用
// 用户要求（2026-12-21）：「如果填完以后又能拉取到新涨跌（一分钟一次），
//   应该优先新涨跌，而不是手填部分……能拉到新数据，当然要显示新数据，
//   手填的肯定不能优先；15 分钟限制只是「填完 15 分钟还拉不到」才清空」。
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
const today8 = (()=>{ const d = new Date(), p = x => String(x).padStart(2,"0");
  return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}`; })();

console.log("--- ① chgOf：实时优先，手填只做兜底 ---");
const chgSrc = extractFn(html, "chgOf");
let chgOf = null;
try {
  chgOf = new Function("quotes", "num", "needFreshQuoteFor", "dcaFresh", "lastClosedTradingYmdDash",
    chgSrc + "\nreturn chgOf;");
} catch (e) { ok("★ 求值 chgOf", false, e.message); }

if (chgOf){
  // 有实时 + 有手填（今天）→ 必须用实时
  let r = null;
  const run = (q, item, opt) => {
    const f = new Function("quotes", "num", "needFreshQuoteFor", "dcaFresh", "lastClosedTradingYmdDash",
      chgSrc + "\nreturn chgOf;")(
        { A: q }, num, () => !!(opt && opt.needFresh),
        () => ({ ok: !(opt && opt.stale), why: "超过 2 分钟" }), () => "");
    return f(item);
  };
  const manual = { code: "A", mpct: "9.9", mpctDay: today8 };

  r = run({ pct: 2.5, price: 10, date: "20261221", src: "腾讯" }, manual);
  ok("★ ★ 同时有实时和手填 → 用实时值", r.pct === 2.5 && r.manual === false, JSON.stringify(r));

  r = run({ err: "无行情" }, manual);
  ok("★ 拉不到行情 → 用手填值", r.pct === 9.9 && r.manual === true, JSON.stringify(r));

  r = run({ err: "无行情" }, { code: "A", mpct: "9.9", mpctDay: "19700101" });
  ok("★ 手填日期不对（过期）→ 不用", r.pct === null, JSON.stringify(r));

  r = run({ pct: 2.5 }, manual, { needFresh: true, stale: true });
  ok("★ 定投窗口内实时行情过期 → 退回手填", r.pct === 9.9 && r.manual === true, JSON.stringify(r));

  r = run({ pct: 2.5 }, { code: "A" }, { needFresh: true, stale: true });
  ok("★ 过期行情且没有手填 → 提示待填（staleQuote）",
     r.pct === null && r.staleQuote === true, JSON.stringify(r));
}

console.log("\n--- ② 拉到实时后，手填值自动作废 ---");
const adoptSrc = extractFn(html, "pctAdoptLive");
ok("★ 有 pctAdoptLive", !!adoptSrc);
if (adoptSrc){
  const state = {
    list1: [{ code: "A", mpct: "9.9", mpctAt: 1, mpctDay: "20260101" },
            { code: "B", mpct: "1.1", mpctAt: 1, mpctDay: "20260101" },
            { code: "C" }],
    list2: [{ code: "D", mpct2: "3", mpctAt: 1, mpctDay: "20260101" }],
  };
  const quotes = { A: { pct: 2.5 }, B: { err: "无行情" }, D: { pct: -1 } };
  const f = new Function("state", "quotes", adoptSrc + "\nreturn pctAdoptLive;")(state, quotes);
  const n = f(state, quotes);
  eq("★ 有实时的行被清掉（A 和 D）", n, 2);
  eq("★ A 的手填值没了", [state.list1[0].mpct, state.list1[0].mpctAt, state.list1[0].mpctDay],
     [undefined, undefined, undefined]);
  ok("★ 清掉时 rev 更新（云端知道变了）", state.list1[0].rev > 0);
  eq("★ 拉不到行情的 B：手填保留（等 15 分钟过期再清）", state.list1[1].mpct, "1.1");
  eq("★ 没有手填的 C 不动", state.list1[2].mpct, undefined);
  eq("★ 行业清单 D 同样处理", state.list2[0].mpct2, undefined);
}

console.log("\n--- ③ 接线：定时器里先采纳实时、再按有效期清 ---");
ok("★ 60 秒循环里先 pctAdoptLive 再 pctSweep",
   /setInterval\(\(\)=>\{ const a=pctAdoptLive\(\); const b=pctSweep\(\); if\(a\|\|b\)/.test(html));
ok("★ calc2（回撤板块）也是实时优先",
   /const useLive=livePct!==null;[\s\S]{0,400}pct:\(useLive\?livePct:mPct\)/.test(html));

console.log("\n--- ④ 抓取时间：纳指100 11:40 / 12:50（雪球 09:32 才更新），恒生科技 09:05 / 11:40 ---");
const dj = fs.readFileSync(".github/workflows/update-danjuan.yml", "utf8");
const bfw = fs.readFileSync(".github/workflows/update-baifenwei.yml", "utf8");
eq("★ 雪球纳指：只剩两档", (dj.match(/- cron:/g) || []).length, 2);
ok("★ 雪球纳指：11:40 和 12:50", dj.includes('"40 3 * * 1-5"') && dj.includes('"50 4 * * 1-5"'));
ok("★ 雪球纳指：09:05 已去掉", !dj.includes('"5 1 * * 1-5"'));
eq("★ 恒生科技：只剩两档", (bfw.match(/- cron:/g) || []).length, 2);
ok("★ 恒生科技：09:05 和 11:40", bfw.includes('"5 1 * * 1-5"') && bfw.includes('"40 3 * * 1-5"'));
const fd = fs.readFileSync("tools/fetch_danjuan_ndx.py", "utf8");
const fb = fs.readFileSync("tools/fetch_baifenwei.py", "utf8");
ok("★ ★ 雪球脚本：数据没变就不写文件（不留空提交）", fd.includes("数据没变"));
ok("★ ★ 恒生科技脚本：数据没变就不写文件", fb.includes("数据没变"));

console.log("\n--- ⑤ 韭圈儿停用 ---");
/* ★ 2026-12-21：retired-update-jiucai.yml 被 GitHub 按 push 空跑，已删除；
   抓取代码在 git 历史里（tools/fetch_jiucai.py、data/jiucai.json 仍在）。 */
ok("★ 定时拉取已停用（update-jiucai.yml 不存在）",
   !fs.existsSync(".github/workflows/update-jiucai.yml"));
ok("★ retired 的残留文件也已清掉", !fs.existsSync(".github/workflows/retired-update-jiucai.yml"));
const jcAny = fs.readdirSync(".github/workflows").filter(f => /jiucai/.test(f));
ok("★ workflows 下没有任何 jiucai 工作流", jcAny.length === 0, jcAny.join(","));
ok("★ 抓取脚本 / 数据仍保留", fs.existsSync("tools/fetch_jiucai.py") && fs.existsSync("data/jiucai.json"));
ok("★ NDX 的日期改成优先取雪球", /const djRow =[\s\S]{0,120}peDay = \(djRow && djRow\.date\)/.test(html));

console.log("\n--- ⑥ 本地一键打开用局域网地址 ---");
ok("★ serve.py --open 打开局域网 IP（不是 127.0.0.1）",
   /host = ip or "127\.0\.0\.1"[\s\S]{0,80}webbrowser\.open\(f"http:\/\/\{host\}/.test(
     fs.readFileSync("tools/serve.py", "utf8")));

console.log(`\n${bad ? "✗" : "✓"} 共 ${pass + bad} 项，通过 ${pass}${bad ? `，不符合预期 ${bad}` : ""}`);
process.exit(bad ? 1 : 0);
