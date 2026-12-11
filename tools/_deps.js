// 测试共用的依赖注入：把 index.html 里的交易时段相关函数抽出来给沙箱用
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");

function slice(a, b) {
  const i = html.indexOf(a), j = html.indexOf(b, i + 1);
  if (i < 0 || j < 0) throw new Error("切不出来：" + a);
  return html.slice(i, j);
}

// 真实的市场时段实现 + lastClosedTradingYmdDash
/* ★ 2026-12-10：市场策略表（MARKET_PROFILE / marketOf / profileOf）
   MARKET_HOURS 现在从策略表读，所以必须先注入策略表本身，
   否则测试沙箱里会 "MARKET_PROFILE is not defined"。 */
/* 策略表：从 const MARKET_PROFILE 到 profileOf 定义之后。
   ★ 注意 calcRow 在策略表【前面】，不能拿它当结束边界。 */
const PROFILE_SRC = slice("const MARKET_PROFILE = {", "\n/* ---------- 百分位数据起点");
const MARKET_SRC = slice("const MARKET_HOURS", "/* 批量取数：有代理/本地接口时一次问多个代码");
const CLOSED_SRC = slice("function lastClosedTradingYmdDash", "/* 这份 baifenwei 数据够不够新");
/* 定投窗口（14:40-15:00）的严格新鲜度 —— hasQuote / chgOf 依赖它 */
const DCA_SRC = slice("const DCA_WINDOW", "/* ---------- 中证系指数的「当日涨跌」预写数据");

/* ★ 2026-12-11：雪球（蛋卷）纳指100 估值的取值函数
   （从 index.html 提取，测试直接 require，避免字符串切片脆弱） */
const DANJUAN_SRC = `function jcPeRaw(it){
  /* ★★★ 2026-12-11：直接用雪球（蛋卷）的 PE，**不再用韭圈儿**。
     用户要求：
       「没有获取到雪球的PE 吗？我现在以PE来计算金额」
       「把韭菜圈的来源换成雪球的」「韭圈儿这个来源可以去掉，直接使用雪球的」

     为什么必须去掉而不是「优先」：
       原来 PE 走 jcPeRaw → 只读韭圈儿；分位走 effPct → 雪球优先。
       两边口径不一致，界面上 PE 显示「韭圈儿」、分位显示雪球，
       用户看到的是自相矛盾的数据。
       现在统一：PE 和分位都只认雪球。

     手填（it.peManual）优先级最高 —— 行内 ⚙ 里可以直接改。
     雪球没数据时返回 null（界面显示「PE 暂无数据」），不静默退回韭圈儿。 */
  const dj=((typeof DANJUAN!=="undefined" && DANJUAN.items)||{})[it.code];
  if(dj && typeof dj.pe==="number" && isFinite(dj.pe) && dj.pe>0){
    const fresh = (typeof isDanjuanFresh==="function") && isDanjuanFresh(it);
    if(fresh) return dj.pe;
  }
  // 雪球数据过期但存在 → 仍然用它（宁可用旧的雪球，也别用另一个源造成混乱）
  if(dj && typeof dj.pe==="number" && isFinite(dj.pe) && dj.pe>0) return dj.pe;
  return null;
}

function jcPeSrc(it){
  const manual = num(it.peManual);
  if(manual!==null && manual>0) return "手填";
  const dj=((typeof DANJUAN!=="undefined" && DANJUAN.items)||{})[it.code];
  if(dj && typeof dj.pe==="number" && dj.pe>0) return "雪球";
  return "";
}

function isDanjuanFresh(it){
  const d=((typeof DANJUAN!=="undefined" && DANJUAN.items)||{})[it.code];
  if(!d || !d.date) return false;
  const want = usLastClosedYmd();
  if(String(d.date) >= want) return true;
  // 兜底：最多容忍 5 天（源站偶尔延迟更新，不至于整个作废）
  const toMs = s => { const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
                      return m ? Date.UTC(+m[1],+m[2]-1,+m[3]) : NaN; };
  const age = (toMs(want) - toMs(String(d.date))) / 86400000;
  return isFinite(age) && age <= 5;
}

function usLastClosedYmd(now){
  const t = now || new Date();
  const d = new Date(t);
  const hm = d.getHours()*100 + d.getMinutes();
  const wd = d.getDay();
  // 北京 00:00-05:59：刚收盘的那场属于「昨天」的交易日 → 期望日期 = 前天?
  // 不对：12-11 凌晨 4 点收盘的是「12-10 那天开市」的，标成 12-10。
  //      所以凌晨窗口也要退一天。
  d.setDate(d.getDate()-1);
  while(d.getDay()===0 || d.getDay()===6) d.setDate(d.getDate()-1);
  return \`\${d.getFullYear()}-\${String(d.getMonth()+1).padStart(2,"0")}-\${String(d.getDate()).padStart(2,"0")}\`;
}`;

module.exports = { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC, html, slice , DANJUAN_SRC };
