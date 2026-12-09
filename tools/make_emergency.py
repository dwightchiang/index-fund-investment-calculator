# -*- coding: utf-8 -*-
"""生成「应急版」本地 index.html —— 完整内嵌清单 + 分位 + 涨跌。

用户要求：
    「如果在进入定投的过程中发现行情更新不了，直接读取我提供的截图的行情，
      替换页面的行情，把原页面作为模板，输出一个本地的 index.html，
      可以直接打开，临时应急使用」

第一次版本的问题（用户 20:10 反馈）：
    · 有些指数是空的      → 没内嵌用户清单，用了默认 SEED
    · 涨跌幅没有          → 代码映射不一致（1B0827 vs 000827）
    · 百分位都没有        → 分位存在 localStorage，没内嵌

本版把三样东西全部内嵌进单文件：
    ① ROSTER      用户清单（data/user-state.json 的 l1）
    ② PCT         分位表（percentiles.json + jiucai.json + baifenwei.json）
    ③ QUOTES      涨跌表（data/emergency-quotes.json）
"""
import io
import json
import pathlib
import re
import sys

sys.stdout.reconfigure(encoding="utf-8")

BASE = pathlib.Path(__file__).resolve().parent.parent
SRC = BASE / "index.html"
OUT_DIR = BASE / "dist"
OUT = OUT_DIR / "应急定投.html"


# ── 工具 ─────────────────────────────────────────────────────
def load_json(p):
    try:
        return json.loads(pathlib.Path(p).read_text(encoding="utf-8-sig"))
    except Exception:
        return None


def code_variants(code):
    """一个代码的所有可能写法。映射不一致时靠它兜住。

    000827 / 1B0827        → 中证环保
    HSTECH / HS2083        → 恒生科技
    980138 / 886042        → 存储芯片（两种都有）
    """
    c = str(code or "").strip().upper()
    if not c:
        return []
    out = {c}
    if c.startswith("1B") and len(c) == 6:
        out.add("00" + c[2:])          # 1B0827 → 000827
        out.add(c[2:])                 # 1B0827 → 0827
    if re.fullmatch(r"\d{4}", c):
        out.add("00" + c)              # 0827 → 000827
    if c in ("HSTECH", "HS2083"):
        out.update({"HSTECH", "HS2083"})
    # 去前导零
    out.add(c.lstrip("0") or c)
    return [x for x in out if x]


def pick(table, code):
    """从 table 里按各种代码写法找第一个命中的值。"""
    for v in code_variants(code):
        if v in table:
            return table[v]
    return None


# ── ① 用户清单 ───────────────────────────────────────────────
st = load_json(BASE / "data" / "user-state.json") or {}
raw_rows = ((st.get("rows") or {}).get("l1")) or []
# ★★★ 按 state.order 排序（用户自己拖出来的顺序）
#     l1 是存储顺序，order 才是页面上看到的顺序 —— 不按它排，
#     应急版的顺序会和线上页面不一致（用户 21:13 反馈过）。
#     补：l1 里没出现在 order 中的，按 l1 原顺序追加到末尾。
ORDER = [str(x).upper() for x in (st.get("order") or [])]
_by_code = {}
for r in raw_rows:
    c = str(r.get("code") or "").strip().upper()
    if c and c not in _by_code:
        _by_code[c] = r
_sorted = []
for c in ORDER:
    if c in _by_code:
        _sorted.append(_by_code.pop(c))
_sorted.extend(_by_code.values())      # order 里没有的补在后面

ROSTER = []
for r in _sorted:
    if r.get("del"):
        continue                        # 已删除的不要
    code = str(r.get("code") or "").strip().upper()
    if not code:
        continue
    ROSTER.append({
        "code": code,
        "name": r.get("name") or code,
        "unit": r.get("unit") if isinstance(r.get("unit"), (int, float)) else 10,
        "mpct": r.get("mpct") or "",
        "min": r.get("min") or "",
    })

# ── ② 分位表 ─────────────────────────────────────────────────
PCT = {}
NAME = {}


def merge_pct(path):
    d = load_json(path)
    if not d:
        return
    for k, v in (d.get("items") or {}).items():
        key = str(k).upper()
        for pre in ("SH", "SZ"):
            if key.startswith(pre):
                key = key[2:]
                break
        key = key.split(".")[0]
        vals = {}
        for f in ("pe", "pb", "ps", "pe_pct", "pb_pct", "ps_pct"):
            x = v.get(f)
            if isinstance(x, (int, float)):
                vals[f] = float(x)
        pcts = [vals[f] for f in ("pe_pct", "pb_pct", "ps_pct") if f in vals]
        if not pcts:
            continue
        rec = dict(vals)
        rec["min_pct"] = min(pcts)
        PCT[key] = rec
        NAME[key] = v.get("name") or key


merge_pct(BASE / "data" / "percentiles.json")
merge_pct(BASE / "data" / "baifenwei.json")
merge_pct(BASE / "data" / "jiucai.json")
merge_pct(BASE / "data" / "pct-from-shot.json")   # 用户页面截图里的分位

# 韭圈儿 NDX.GI → NDX
jc = load_json(BASE / "data" / "jiucai.json") or {}
for k, v in (jc.get("items") or {}).items():
    key = k.split(".")[0].upper()
    pcts = [float(v[f]) for f in ("pe_pct", "pb_pct", "ps_pct")
            if isinstance(v.get(f), (int, float))]
    if pcts:
        PCT[key] = {**{f: v[f] for f in ("pe", "pb", "ps", "pe_pct", "pb_pct", "ps_pct")
                       if isinstance(v.get(f), (int, float))},
                    "min_pct": min(pcts)}
        NAME[key] = v.get("name") or key

# ── ③ 涨跌表 ─────────────────────────────────────────────────
eq = load_json(BASE / "data" / "emergency-quotes.json") or {}
raw_q = eq.get("items") or {}
QUOTES = {}
for code, v in raw_q.items():
    c = str(code).upper()
    QUOTES[c] = {
        "pct": v.get("pct"),
        "price": v.get("price"),
    }
    # 同时登记别名，避免代码写法不同导致取不到
    for alt in code_variants(c):
        if alt not in QUOTES:
            QUOTES[alt] = QUOTES[c]


def tx_code(code):
    """对齐页面的 txCode()：0→sh / 3→sz / 1→sz / 5→sh。"""
    c = str(code or "").strip().upper()
    if not c:
        return None
    if re.match(r"^(SH|SZ|HK|US)", c):
        return c.lower()
    if re.fullmatch(r"\d{6}", c):
        if c[0] == "0":
            pre = "sh"
        elif c[0] in "13":
            pre = "sz"
        elif c[0] == "5":
            pre = "sh"
        else:
            pre = "sh"
        return pre + c
    return None


# ★★★ 关键：页面的 effPct 是按 `it.code` 或 `txCode(it.code)` 查 AUTO.items 的。
#     只注入裸代码的话，1B0932（中证消费）这种要找 "sh000932" 就找不到分位。
#     所以两种 key 都要写进去。
PCT_EXPANDED = {}
for k, v in PCT.items():
    PCT_EXPANDED[k] = v
    tc = tx_code(k)
    if tc and tc.upper() not in PCT_EXPANDED:
        PCT_EXPANDED[tc.upper()] = v
# 反向：sh000932 → 000932 也要有
for k in list(PCT.keys()):
    pass

DATE = eq.get("date") or ""
SOURCE = eq.get("source") or "截图"

# ── 校验：哪些指数还缺数据 ────────────────────────────────────
print("=" * 70)
print(f"清单 {len(ROSTER)} 个 / 分位 {len(PCT)} 个 / 涨跌 {len(raw_q)} 个")
print("=" * 70)
miss = []
for r in ROSTER:
    q = pick(QUOTES, r["code"])
    p = pick(PCT, r["code"])
    if q is None or p is None:
        miss.append((r["name"], r["code"],
                     "缺涨跌" if q is None else "",
                     "缺分位" if p is None else ""))
if miss:
    print(f"\n⚠️ 仍缺数据的 {len(miss)} 个（页面上会显示输入框）：")
    for n, c, a, b in miss:
        print(f"   {n:16} {c:10} {a} {b}".rstrip())
else:
    print("\n✅ 全部指数都有涨跌 + 分位")
print()

# ── 生成 ─────────────────────────────────────────────────────
html = pathlib.Path(SRC).read_text(encoding="utf-8")

INJECT = f"""
/* ===== 应急模式：清单/分位/涨跌 全部内嵌，不请求任何网络 ===== */
const EMERGENCY = true;
const EMERGENCY_DATE = {json.dumps(DATE, ensure_ascii=False)};
const EMERGENCY_SOURCE = {json.dumps(SOURCE, ensure_ascii=False)};
const EMERGENCY_ROSTER = {json.dumps(ROSTER, ensure_ascii=False)};
const EMERGENCY_PCT = {json.dumps(PCT_EXPANDED, ensure_ascii=False)};
const EMERGENCY_QUOTES = {json.dumps(QUOTES, ensure_ascii=False)};
"""

m = re.search(r'(const VER = "[^"]+";[^\n]*\n)', html)
if not m:
    print("❌ 找不到插入点（const VER）")
    sys.exit(1)
html = html[:m.end()] + INJECT + html[m.end():]

OVERRIDE = r"""
/* ===== 应急模式启动：覆盖清单/分位/行情，禁用全部网络 ===== */
function emergencyBoot(){
  try{
    /* ① 清单：直接用内嵌的，替换掉可能存在的旧 state */
    state.list1 = EMERGENCY_ROSTER.map((r,i)=>({
      id: "em" + i,
      code: r.code,
      name: r.name,
      unit: r.unit,
      mpct: r.mpct || "",
      min: r.min || "",
    }));

    /* ② 分位：**同时**写进 it.min（最直接，calc1 的 minPctOf 第一优先读它）
       和 AUTO.items（供其他展示用）。
       ★ 2026-12-09 修复：之前只写 AUTO.items，但页面读分位的链路是
         minPctOf → num(it.min) 优先 → 再 effPct → AUTO.items[code]。
         而 AUTO 的 key 匹配要求 code 或 txCode(code)，容易漏。
         直接写 it.min 最稳，不依赖任何 key 映射。 */
    const norm = c => String(c||"").toUpperCase();
    const pctDirect = {};
    Object.keys(EMERGENCY_PCT).forEach(k=>{ pctDirect[norm(k)] = EMERGENCY_PCT[k]; });
    state.list1.forEach(it=>{
      const v = pctDirect[norm(it.code)];
      if(v && typeof v.min_pct === "number" && !it.min){
        it.min = String(v.min_pct);
        it.minAt = Date.now();
      }
    });

    AUTO = { updated: EMERGENCY_DATE + " 应急", items: {}, source: "应急·内嵌" };
    Object.keys(EMERGENCY_PCT).forEach(k=>{
      const v = EMERGENCY_PCT[k];
      AUTO.items[k] = {
        name: v.name || k,
        pe: v.pe, pb: v.pb, ps: v.ps,
        pe_pct: v.pe_pct, pb_pct: v.pb_pct, ps_pct: v.ps_pct,
        min_pct: v.min_pct,
        date: EMERGENCY_DATE,
      };
    });

    /* ③ 行情：直接写进 quotes，标 manual 跳过新鲜度校验 */
    Object.keys(EMERGENCY_QUOTES).forEach(code=>{
      const v = EMERGENCY_QUOTES[code];
      if(!v || v.pct === null || v.pct === undefined) return;
      const price = v.price || 0;
      const prev = price > 0 && v.pct !== -100 ? price / (1 + v.pct/100) : price;
      quotes[code] = {
        price, prev, pct: v.pct,
        date: EMERGENCY_DATE.replace(/-/g,""),
        ts: Date.now(), at: Date.now(),
        src: "应急·截图", manual: true,
      };
      lastGood[code] = Object.assign({}, quotes[code]);
    });

    /* ④ 状态栏标明应急 */
    const st = document.querySelector("#status");
    if(st) st.textContent = `应急模式 · 行情来自${EMERGENCY_SOURCE || "截图"}`;

    /* ⑤ 拦住后续所有刷新（不联网） */
    window.refreshQuotes = async function(){ return; };
    window.loadSpot      = async function(){ return false; };
    window.loadPercentiles = async function(){ return false; };
    window.loadAfterHours  = async function(){ return false; };
    window.probeAPI        = async function(){ return; };

    render();
  }catch(e){ console.error("应急启动失败", e); }
}

/* ★★★ 2026-12-09 修复启动时序（这是"分位不显示、顺序不对"的真因）
   原来用 IIFE 立即执行，但 index.html 后面的 load()/render() 会把
   state.list1 覆盖回 localStorage 里的版本 —— 应急版的清单、分位、
   顺序全被冲掉。
   现在等主流程跑完再覆盖，并在 1.2 秒后补一次（有些异步加载较慢）。 */
function __bootEmergency(){
  emergencyBoot();
  scheduleCloudPush && typeof scheduleCloudPush === "function" && (window.scheduleCloudPush = ()=>{});
}
if(document.readyState === "loading"){
  document.addEventListener("DOMContentLoaded", ()=>setTimeout(emergencyBoot, 250));
}else{
  setTimeout(emergencyBoot, 250);
}
setTimeout(emergencyBoot, 1500);
"""

idx = html.rfind("</script>")
html = html[:idx] + OVERRIDE + "\n" + html[idx:]

OUT_DIR.mkdir(exist_ok=True)
OUT.write_text(html, encoding="utf-8")

print(f"✅ 已生成 {OUT}")
print(f"   清单 {len(ROSTER)} 个 · 分位 {len(PCT)} 个 · 涨跌 {len(raw_q)} 个")
print(f"   大小 {OUT.stat().st_size/1024:.0f} KB")
print()
print("   双击打开即可，不需要网络、不需要服务器。")
