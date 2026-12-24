/* ★ 2026-12-24（用户截图）：「恒生科技后面为什么还是问号」
   恒生科技（bfw 行）的分位来自 baifenwei，自动值已经显示，但 pctBadge 不认识 bfw，
   落到「未填分位」→ 名字后面挂一个 ?。这里验证徽标按 baifenwei 的数据判。 */
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

let bad = 0, pass = 0;
const ok = (n, c, e) => { c ? pass++ : bad++;
  console.log(`${c ? "✓" : "✗"} ${n}` + (c || !e ? "" : `\n    ${e}`)); };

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

const src = extractFn(html, "pctBadge");
ok("★ pctBadge 能提取", !!src && src.length > 100);

const raw = { date: "2026-12-23", pe_pct: 2.4, pb_pct: 2.5, ps_pct: 1.3, min_pct: 1.3 };
function mk(rawObj, fresh){
  return new Function("bfwRaw", "bfwFresh", "bfwMinTxt", "autoYmdOf",
    src + "\nreturn pctBadge;")(() => rawObj, () => fresh, () => "1.3", () => "");
}
const it = { id: "x-bfw", code: "HSTECH", name: "恒生科技", bfw: "HSTECH", unit: 10, pe: "", pb: "" };

const okBadge = mk(raw, true)(it);
ok("★ 恒生科技有 baifenwei 分位 → ✓（不再是 ?）",
   /class="fb fb-ok"/.test(okBadge) && /baifenwei 2026-12-23/.test(okBadge), okBadge);
const staleBadge = mk(raw, false)(it);
ok("★ 数据过期 → !（标黄），不再假装未填",
   /class="fb fb-stale"/.test(staleBadge) && /需更新/.test(staleBadge), staleBadge);
const noBadge = mk(null, false)(it);
ok("★ 真没有 baifenwei 数据 → ?", /class="fb fb-none"/.test(noBadge), noBadge);
/* 普通行（不是 bfw）：仍走原来的「未填分位 ?」。 */
const plain = { id:"x-plain", code:"399997", name:"中证白酒", min:"", unit:10, pe:"", pb:"" };
const pBadge = new Function("bfwRaw","bfwFresh","bfwMinTxt","autoYmdOf",
  src + "\nreturn pctBadge;")(() => null, () => false, () => "", () => "");
ok("★ 非 bfw 行仍走原来的「未填分位 ?」",
   /fb-none/.test(pBadge(plain)) && /未填分位/.test(pBadge(plain)), pBadge(plain));
ok("★ pctFresh 也按 bfwFresh 判（不再把恒生科技当待填）",
   /if\(it\.bfw\)[\s\S]{0,160}bfwFresh\(bfwRaw\(it\), now\)/.test(html));

console.log(`\n${bad ? `${bad} 项不符合预期（通过 ${pass}）` : `全部通过（${pass} 项）`}`);
process.exit(bad ? 1 : 0);
