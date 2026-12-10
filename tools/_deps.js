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

module.exports = { PROFILE_SRC, MARKET_SRC, CLOSED_SRC, DCA_SRC, html, slice };
