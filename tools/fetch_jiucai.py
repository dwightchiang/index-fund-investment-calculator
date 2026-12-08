# -*- coding: utf-8 -*-
"""韭圈儿（jiucaishuo）指数估值分位抓取。

★ 两套口径（2026-12-08 实测，必须用下面这套）
  韭圈儿页面里 PE/分位 有**两份**，刷新节奏不一样：

    页面位置            接口                                    数据日
    ────────────────────────────────────────────────────────────────
    顶部标量条          /index-valuation/detail  header.value    2026-12-04
    底部「估值走势」图   /index-valuation/history series[-1]      2026-12-07  ← 新

  detail 的 header.percent 是**收盘后**才重算的快照，会慢 1~2 个交易日；
  history 的 percentile 是**按最新收盘价实时算**的，series 里直接带当天
  （close 2026-12-07 = 26454.18，与页面「今收」一致）。
  实测同一天：detail PE 25.20 / 13.59%，history PE 25.21 / 13.67%。
  → 定投要做的是「今天的估值贵不贵」，必须用 history。

  所以：**history 优先**，拿不到才退回 detail，并在 src 里记下用的哪套。

输出 data/jiucai.json：
{
  "generated_at": "2026-12-08 08:50:00",
  "source": "韭圈儿 index-valuation/history · 近十年分位",
  "items": {
     "NDX.GI": {"name":"纳斯达克100", "pe":25.21, "pe_pct":13.67,
                "pb":9.8168, "pb_pct":93.38, "level":"低", "date":"2026-12-07",
                "basis":"history"}
  }
}
"""
import argparse
import datetime as dt
import json
import pathlib
import ssl
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "jiucai.json"

BASE = "https://ai2.jiucaishuo.com/api"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")

# 关注的指数：lixiang 代码 → 展示名（可继续加）
WATCH = {
    "NDX.GI": "纳斯达克100",
}

CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def get_json(path, retries=3):
    url = BASE + path
    h = {
        "User-Agent": UA,
        "Accept": "application/json, text/plain, */*",
        "Origin": "https://www.jiucaishuo.com",
        "Referer": "https://www.jiucaishuo.com/",
    }
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers=h)
            with urllib.request.urlopen(req, timeout=30, context=CTX) as r:
                return json.loads(r.read().decode("utf-8", "ignore"))
        except Exception as exc:                      # noqa: BLE001
            last = exc
            print(f"  [retry {i+1}] {path} -> {exc}")
    raise RuntimeError(f"{path} 取不到：{last}")


def pick(table, name):
    for row in table or []:
        if row.get("name") == name:
            return row
    return {}


def from_history(code):
    """走势图口径（优先）：PE/PB 的 latest + percentile，日期取 series 最后一条。"""
    out = {}
    for metric in ("pe", "pb"):
        js = get_json(
            f"/index-valuation/history?code={urllib.parse.quote(code)}"
            f"&period=all&metric={metric}"
        )
        series = js.get("series") or []
        last = series[-1] if series else {}
        out[metric] = {
            "latest": js.get("latest"),
            "percentile": js.get("percentile"),
            "avg": js.get("avg"),
            "date": last.get("date") or "",
            "close": last.get("close"),
            "n": len(series),
        }
    return out


def fetch_one(code, name):
    """取韭圈儿的分位。history 优先，detail 兜底。

    为什么要 history（见文件头注释）：
      detail.header 是收盘后重算的快照，慢 1~2 个交易日；
      history.percentile 跟着最新收盘价实时算，series 里有当天。
    定投要判断「今天贵不贵」，所以用 history。
    """
    h_pe = h_pb = {}
    hist_err = None
    try:
        h = from_history(code)
        h_pe, h_pb = h["pe"], h["pb"]
    except Exception as exc:                          # noqa: BLE001
        hist_err = exc
        print(f"  ⚠️ {name}: history 取不到（{exc}），退回 detail")

    # detail：既做兜底，也用来补 name / level / status_text 这些展示字段
    js = get_json(f"/index-valuation/detail?code={urllib.parse.quote(code)}")
    header = js.get("header") or {}
    table = js.get("table") or []
    pe_row = pick(table, "市盈率")
    pb_row = pick(table, "市净率")

    d_pe, d_pct = header.get("value"), header.get("percent")
    d_pb, d_pb_pct = pb_row.get("latest"), pb_row.get("percent")
    d_date = js.get("update_time") or ""

    # history 有值就用它（更新），否则退 detail
    use_hist = h_pe.get("latest") is not None
    pe = h_pe.get("latest") if use_hist else d_pe
    pe_pct = h_pe.get("percentile") if use_hist else d_pct
    pb = h_pb.get("latest") if h_pb.get("latest") is not None else d_pb
    pb_pct = h_pb.get("percentile") if h_pb.get("percentile") is not None else d_pb_pct
    date = (h_pe.get("date") if use_hist else d_date) or ""
    basis = "history" if use_hist else "detail"

    item = {
        "name": header.get("name") or name,
        "pe": pe,
        "pe_pct": round(pe_pct, 2) if isinstance(pe_pct, (int, float)) else pe_pct,
        "pe_avg": h_pe.get("avg") or pe_row.get("avg"),
        "pb": pb,
        "pb_pct": round(pb_pct, 2) if isinstance(pb_pct, (int, float)) else pb_pct,
        "level": header.get("level_desc") or header.get("level") or "",
        "metric": js.get("metric") or "pe",
        "date": date,
        "basis": basis,                     # 用的是哪套口径，方便排查
        "close": h_pe.get("close"),         # history 最后一条的收盘价（对账用）
        "status_text": js.get("status_text") or "",
        # 两套原始值都留着，口径差异一眼可见
        "src": {
            "history": {
                "pe": h_pe.get("latest"), "pe_pct": h_pe.get("percentile"),
                "pb": h_pb.get("latest"), "pb_pct": h_pb.get("percentile"),
                "date": h_pe.get("date"), "close": h_pe.get("close"),
                "err": str(hist_err) if hist_err else None,
            },
            "detail": {
                "pe": d_pe, "pe_pct": d_pct,
                "pb": d_pb, "pb_pct": d_pb_pct, "date": d_date,
            },
        },
    }
    if use_hist and d_pct is not None and isinstance(pe_pct, (int, float)):
        if abs(pe_pct - d_pct) > 0.01 or date != d_date:
            print(f"  ℹ️ {name}: 用 history（{date} PE={pe} 分位={item['pe_pct']}%），"
                  f"detail 是 {d_date}（PE={d_pe} 分位={d_pct}%）")
    if item["pe_pct"] is None:
        raise RuntimeError(f"{code} 没拿到 PE 分位：{js}")
    return item


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--code", default="", help="只抓一个代码（调试用），如 NDX.GI")
    args = ap.parse_args()

    watch = WATCH if not args.code else {args.code: WATCH.get(args.code, args.code)}
    items, fail = {}, 0
    for code, name in watch.items():
        try:
            it = fetch_one(code, name)
            items[code] = it
            print(f"[ok] {name:10} {code:10} PE={it['pe']} 分位={it['pe_pct']}% "
                  f"PB分位={it['pb_pct']}% 数据日={it['date']}")
        except Exception as exc:                       # noqa: BLE001
            print(f"[err] {name} {code}: {exc}")
            fail += 1

    if not items:
        print("一个都没取到，放弃写入（保留旧文件）")
        return 1

    payload = {
        "generated_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "source": "韭圈儿 index-valuation/detail · 近十年分位",
        "items": items,
    }
    out = pathlib.Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n写入 {out}：{len(items)} 个成功，{fail} 个失败")
    return 0


if __name__ == "__main__":
    import urllib.parse  # noqa: E402  （fetch_one 里用到）
    raise SystemExit(main())
