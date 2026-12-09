# -*- coding: utf-8 -*-
"""生成「应急版」本地 index.html。

用途（用户要求）：
    如果在进入定投的过程中发现行情数据更新不了，
    直接读取用户提供的截图行情，替换页面的行情，
    把原页面作为模板，输出一个本地 index.html，可以直接打开，临时应急使用。

做法：
  1. 读原 index.html 作为模板
  2. 把 main 里的行情获取逻辑「短路」掉 —— 直接注入一份固定的 quotes
  3. 输出 dist/应急定投.html，双击即可打开，不依赖网络

输入：
  data/emergency-quotes.json
    {
      "date": "2026-12-09",
      "source": "同花顺截图 14:47",
      "items": { "931719": {"pct": -0.71, "price": 2569.17}, ... }
    }
"""
import io
import json
import pathlib
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")

BASE = pathlib.Path(__file__).resolve().parent.parent   # 仓库根目录
SRC = BASE / "index.html"
QUOTES = BASE / "data" / "emergency-quotes.json"
OUT_DIR = BASE / "dist"
OUT = OUT_DIR / "应急定投.html"

if not QUOTES.exists():
    print(f"❌ 缺少 {QUOTES}")
    print("   格式：{\"date\":\"YYYY-MM-DD\",\"source\":\"...\","
          "\"items\":{\"代码\":{\"pct\":涨跌,\"price\":价格}}}")
    sys.exit(1)

q = json.loads(QUOTES.read_text(encoding="utf-8"))
items = q.get("items") or {}
if not items:
    print("❌ emergency-quotes.json 里没有 items")
    sys.exit(1)

html = SRC.read_text(encoding="utf-8")

# 构造注入的 quotes
# ★ at/ts 用 0 表示"不填"，应急启动时会用 Date.now() 替换成真实时刻，
#   否则写死 1 会被判成"时间戳异常（在未来）"。
quotes_js = {}
for code, v in items.items():
    quotes_js[code.upper()] = {
        "price": v.get("price"),
        "pct": v.get("pct"),
        "date": str(q.get("date", "")).replace("-", ""),
        "src": "应急·截图",
        "manual": True,
    }

INJECT = f"""
/* ===== 应急模式：行情来自本地截图，不请求任何网络 ===== */
const EMERGENCY = true;
const EMERGENCY_DATE = {json.dumps(q.get('date',''), ensure_ascii=False)};
const EMERGENCY_SOURCE = {json.dumps(q.get('source',''), ensure_ascii=False)};
const EMERGENCY_QUOTES = {json.dumps(quotes_js, ensure_ascii=False)};
"""

# 在 <script> 内的第一行插入常量（VER 之后）
m = re.search(r'(const VER = "[^"]+";[^\n]*\n)', html)
if not m:
    print("❌ 找不到插入点（const VER）")
    sys.exit(1)
html = html[:m.end()] + INJECT + html[m.end():]

# 替换 loadSpot / loadPercentiles / refreshQuotes 的网络行为
OVERRIDE = """
/* ===== 应急模式覆盖：禁用一切网络请求，直接用注入的行情 ===== */
(async function emergencyBoot(){
  try{
    // 直接写进 quotes
    Object.keys(EMERGENCY_QUOTES).forEach(code=>{
      const v = EMERGENCY_QUOTES[code];
      if(!v || !(v.pct !== null && v.pct !== undefined)) return;
      /* ★ manual:true —— 应急数据跳过「2 分钟新鲜度」校验。
         否则打开页面 2 分钟后满屏又变待填，应急就失去意义了。 */
      quotes[code] = {
        price: v.price, prev: v.price, pct: v.pct,
        date: v.date, ts: Date.now(), at: Date.now(),
        src: "应急·截图", manual: true,
      };
      lastGood[code] = { ...quotes[code] };
    });
    // 状态栏标明这是应急版本
    const st = document.querySelector("#status");
    if(st) st.textContent = `应急模式 · 行情来自${EMERGENCY_SOURCE || "截图"}`;
    const dot = document.querySelector("#dot");
    if(dot) dot.className = "dot";
    render();
    // 拦住后续所有刷新
    window.refreshQuotes = async function(){ return; };
    window.loadSpot = async function(){ return false; };
    window.loadPercentiles = async function(){ return false; };
  }catch(e){ console.error("应急启动失败", e); }
})();
"""

# 插到 </script> 之前
idx = html.rfind("</script>")
html = html[:idx] + OVERRIDE + "\n" + html[idx:]

OUT_DIR.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")

print(f"✅ 已生成 {OUT}")
print(f"   行情 {len(items)} 个，日期 {q.get('date')}，来源 {q.get('source')}")
print(f"   大小 {OUT.stat().st_size/1024:.0f} KB")
print()
print("   用法：双击打开即可，不需要网络、不需要服务器。")
