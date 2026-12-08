# -*- coding: utf-8 -*-
"""中证/华证系列指数的「当日涨跌」抓取（给 93xxxx / Hxxxxx 用）。

## 为什么需要这个脚本

这批代码（中证 93xxxx、华证 Hxxxxx）在浏览器里**永远取不到实时行情**：

    腾讯 qt.gtimg.cn        → 空（不收录中证系列）
    新浪 s_sh931139         → 空
    东财 push2.eastmoney    → RemoteDisconnected（本地 IP 被限流）
    同花顺 zs_931139        → 404
    中证官网 index-perf    → ✅ 有数据，但 ACAO = https://www.csindex.com.cn
                              → 浏览器直连被 CORS 拦死

所以只能由服务端（GitHub Actions 的出口 IP 不受影响）把数据预写成 JSON，
页面读文件。这条路径和 data/drawdowns.json、data/percentiles.json 是同一套思路。

## 产出 data/spot.json

{
  "generated_at": "2026-12-08 14:05:12",
  "source": "csindex index-perf",
  "items": {
    "931139": {"name":"CS消费50", "date":"2026-12-08", "close":15573.8,
               "change":379.13, "pct":2.49}
  }
}

页面按 code 查，取 pct 当「当日涨跌」、date 当行情日期。
"""
import argparse
import datetime as dt
import json
import pathlib
import sys
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "spot.json"
USER_STATE = ROOT / "data" / "user-state.json"

UA = {"User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                     "AppleWebKit/537.36 (KHTML, like Gecko) "
                     "Chrome/126.0 Safari/537.36")}

# 中证官网能查的代码形态：93xxxx / 95xxxx / 000xxx / Hxxxxx
CSINDEX_RE = r"^(93|95)\d{4}$|^\d{6}$|^H\d{5}$"

# 兜底清单（用户清单读不到时用）
DEFAULT_CODES = [
    "931139", "931068", "930641", "930632", "930598", "932365", "930851",
    "931071", "931247", "931719", "950090", "931152", "930743", "931079",
    "H11136", "H11059",
]


def collect_all_codes(extra=""):
    """★ 新版：收集**全部**代码（不只中证官网能查的）。

    为什么要改：用户清单里还有 1Bxxxx（中证环保/中证1000/科创综指…）、
    399xxx（深市）、98xxxx（国证）、HSTECH 等，这些走腾讯批量取。
    只抓中证官网的话，覆盖不全 —— 同花顺自家看板的 spot 覆盖了 44 个，
    因为它多条源合并。
    """
    seen, out = set(), []

    def push(c):
        c = (c or "").strip().upper()
        if not c or c in seen:
            return
        # 排除明确没有行情的
        if c in ("NDX",):          # 纳斯达克100 指数本身腾讯有 usNDX，保留
            pass
        seen.add(c)
        out.append(c)

    for c in DEFAULT_CODES:
        push(c)
    try:
        st = json.loads(USER_STATE.read_text(encoding="utf-8-sig"))
        for r in ((st.get("rows") or {}).get("l1")) or []:
            push(str((r or {}).get("code") or ""))
    except Exception:      # noqa: BLE001
        pass
    for c in (extra or "").split(","):
        push(c)
    return out


# 腾讯符号映射（和服务端 index.html 的 txBatchSymbol 保持一致）
TX_OVERRIDE = {
    "HSTECH": "hkHSTECH", "HS2083": "hkHSTECH",
    "NDX": "usNDX", "QQQ": "usQQQ", "KWEB": "usKWEB",
}
import re as _re


def tx_symbol(code):
    c = (code or "").strip().upper()
    if c in TX_OVERRIDE:
        return TX_OVERRIDE[c]
    if _re.fullmatch(r"1B\d{4}", c):
        return "sh00" + c[2:]          # 1B0827 → sh000827（必须补两个零）
    if _re.fullmatch(r"\d{6}", c):
        if _re.match(r"^(93|95)", c):
            return None                # 腾讯不收录中证 93/95
        if c.startswith("98"):
            return "sz" + c            # 国证 → 深市
        return ("sz" if c[0] == "3" else "sh") + c
    return None


def fetch_tx_batch(codes):
    """腾讯批量行情：一次 q=a,b,c,... 拿回全部。

    ★ 这是同花顺自家看板的做法（render_dca.py 的 pull()），
      实测 11/11 成功，包括 1B 系列、国证、港股、美股。
    """
    sym2code, syms = {}, []
    for c in codes:
        s = tx_symbol(c)
        if not s:
            continue
        if s not in sym2code:
            sym2code[s] = c
            syms.append(s)
    if not syms:
        return {}
    out = {}
    CHUNK = 40
    for i in range(0, len(syms), CHUNK):
        part = syms[i:i + CHUNK]
        url = "https://qt.gtimg.cn/q=" + ",".join(part)
        try:
            r = urllib.request.urlopen(
                urllib.request.Request(url, headers={**UA, "Referer": "https://gu.qq.com/"}),
                timeout=20)
            raw = r.read().decode("gbk", "ignore")
        except Exception:
            continue
        for ln in raw.split(";"):
            ln = ln.strip()
            if "=" not in ln:
                continue
            name, val = ln.split("=", 1)
            sym = name.strip().replace("v_", "")
            val = val.strip().strip('"')
            if not val:
                continue
            f = val.split("~")
            if len(f) < 33:
                continue
            try:
                price = float(f[3])
                prev = float(f[4])
            except (ValueError, TypeError):
                continue
            if not (price > 0 and prev > 0):
                continue
            code = sym2code.get(sym)
            if not code:
                continue
            d = "".join(ch for ch in str(f[30]) if ch.isdigit())[:8]
            out[code] = {
                "name": f[1],
                "date": f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 else "",
                "close": round(price, 4),
                "pct": round((price / prev - 1) * 100, 4),
                "src": "腾讯批量",
            }
    return out


def fetch_one(code, days=10):
    """取最近 days 天的日线，返回最新一行（含 changePct）。"""
    end = dt.date.today()
    beg = end - dt.timedelta(days=days)
    url = ("https://www.csindex.com.cn/csindex-home/perf/index-perf"
           f"?indexCode={code}&startDate={beg:%Y%m%d}&endDate={end:%Y%m%d}")
    last_err = None
    for _ in range(3):
        try:
            req = urllib.request.Request(
                url, headers={**UA, "Referer": "https://www.csindex.com.cn/"})
            raw = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "ignore")
            arr = (json.loads(raw) or {}).get("data") or []
            # 过滤占位行 / 缺 close 的行
            rows = [x for x in arr
                    if str(x.get("tradeDate") or "") not in ("", "19900101")
                    and x.get("close") is not None]
            if not rows:
                return None
            x = rows[-1]
            d = str(x.get("tradeDate") or "")
            return {
                "name": x.get("indexNameCn") or x.get("indexNameCnAll") or "",
                "date": f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 else "",
                "close": round(float(x["close"]), 4),
                "change": (round(float(x["change"]), 4)
                           if x.get("change") is not None else None),
                "pct": (round(float(x["changePct"]), 4)
                        if x.get("changePct") is not None else None),
            }
        except Exception as exc:      # noqa: BLE001
            last_err = exc
    if last_err:
        raise last_err
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--codes", default="", help="只跑这些（逗号分隔，调试用）")
    args = ap.parse_args()

    codes = collect_all_codes(args.codes)
    print(f"要抓 {len(codes)} 个：{', '.join(codes[:10])}{' …' if len(codes) > 10 else ''}")
    print()

    items, fails = {}, []

    # ── 第一步：腾讯批量（最快、覆盖最广）─────────────────────────────
    # 同花顺自家看板就是靠这个拿到大部分指数的
    print("① 腾讯批量")
    tx = fetch_tx_batch(codes)
    for c, it in tx.items():
        if it.get("pct") is not None:
            items[c] = it
    print(f"   拿到 {len(items)}/{len(codes)}")
    print()

    # ── 第二步：剩下的才是中证官网（93xxxx/95xxxx/Hxxxxx）────────────
    rest = [c for c in codes if c not in items]
    if rest:
        # 中证官网只对 93xxxx / 95xxxx / Hxxxxx 有意义
        cs_codes = [c for c in rest
                    if _re.fullmatch(r"(93|95)\d{4}|H\d{5}", c)]
        if cs_codes:
            print(f"② 中证官网（{len(cs_codes)} 个）")
            for i, c in enumerate(cs_codes, 1):
                try:
                    it = fetch_one(c)
                    if it and it.get("pct") is not None:
                        it["src"] = "中证官网"
                        items[c] = it
                        print(f"   [{i:2}/{len(cs_codes)}] {c:8} ✓ {it['date']} "
                              f"pct={it['pct']:+.2f}%  {it['name']}")
                    else:
                        fails.append(c)
                        print(f"   [{i:2}/{len(cs_codes)}] {c:8} ✗ 无数据")
                except Exception as exc:      # noqa: BLE001
                    fails.append(c)
                    print(f"   [{i:2}/{len(cs_codes)}] {c:8} ✗ {type(exc).__name__}")
            print()

    # 完全没拿到的（既不在腾讯也不在中证官网）
    fails = [c for c in codes if c not in items]

    if not items:
        print("\n一个都没取到，放弃写入（保留旧文件）")
        return 1

    payload = {
        "generated_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "source": "腾讯批量 + csindex index-perf",
        "items": items,
    }
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"写入 {out}：{len(items)}/{len(codes)} 成功")
    if fails:
        print(f"取不到的 {len(fails)} 个：{', '.join(fails)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
