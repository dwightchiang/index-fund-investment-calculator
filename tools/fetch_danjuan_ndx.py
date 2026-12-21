# -*- coding: utf-8 -*-
"""
拉雪球（蛋卷）的纳指100（NDX）估值，写进 data/danjuan.json。

背景（2026-12-11，用户要求）：
    「纳指100帮我改成雪球基金获取PE百分位和PE，之前的计算公式不用改，
      我发现韭菜圈的数据可能滞后」

实测对比：
    韭圈儿 jiucai.json  NDX.GI: PE 25.115, 百分位 13.15%, 日期 12-09
    雪球   danjuan      NDX   : PE 24.178, 百分位 7.36%, 日期 12-10  ← 日更

雪球是日更的，比韭圈儿新一天，所以纳指100 改用雪球的数据。
公式（calcJC）不变，只是分位值来源换了。

接口：
    GET https://danjuanfunds.com/djapi/index_eva/detail/NDX
    → { "data": { "index_code":"NDX", "name":"纳指100",
                    "pe": 24.1779, "pe_percentile": 0.0736,
                    "ts": 1796832000000, "date":"12-10", ... } }

注意 pe_percentile 是**小数**（0.0736 = 7.36%），要转成百分数。
"""
import datetime as dt
import json
import pathlib
import re
import sys
import time
import urllib.request


def _harden_console() -> None:
    """让控制台不再因编码崩溃。

    Windows 的 GBK 控制台编不了 ✓ / ✗（U+2713 / U+2717），直接 print 会抛
    UnicodeEncodeError。Actions 跑在 Linux（UTF-8）上，所以这个坑一直没暴露，
    本地一跑就崩在最后一句 —— 数据明明已经拉到了，却报错退出、看不出结果。

    ① 输出被重定向到管道/文件时统一成 UTF-8（Actions、脚本捕获、各种工具链
       都按 UTF-8 解码；Python 默认用系统 locale，Windows 上就是 cp936，会乱码）；
       直接输出到控制台时不动编码，保持控制台自己的编码（cmd 是 cp936、
       PowerShell 7 是 UTF-8，Python 会自动对上）；
    ② 无论哪种情况都把 errors 设成 replace，任何字符都不会再抛；
    ③ _marks() 再按最终编码挑一组真能显示出来的标记。
    """
    for stream in (sys.stdout, sys.stderr):
        try:
            if stream is None:
                continue
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8", errors="replace")
            else:
                stream.reconfigure(errors="replace")
        except (AttributeError, ValueError, OSError):
            pass


def _marks() -> tuple:
    """按 stdout 的实际编码挑成功/失败标记（GBK 下退化成 [OK] / [FAIL]）。"""
    enc = getattr(sys.stdout, "encoding", None) or "utf-8"
    try:
        "✓✗".encode(enc)
        return "✓", "✗"
    except (UnicodeEncodeError, LookupError, TypeError):
        return "[OK]", "[FAIL]"


HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "danjuan.json"

UA = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                   "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0"),
    "Referer": "https://danjuanfunds.com/",
}

# 纳指100 在雪球的 index_code
TARGETS = {
    "NDX": "NDX",
}


def fetch(url: str, retries: int = 3) -> str:
    last = None
    for _ in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            return urllib.request.urlopen(req, timeout=20).read().decode(
                "utf-8", "ignore")
        except Exception as exc:          # noqa: BLE001
            last = exc
            time.sleep(1.5)
    raise last


def pct100(v):
    """雪球给的是 0.0736 这种小数，转成 7.36（百分数）。"""
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    # 小于 1.5 的一律当小数（分位不可能是 0.5% 以下还带百分号）
    return round(f * 100, 2) if abs(f) <= 1.5 else round(f, 2)


def norm_date(v, today=None) -> str:
    """归一成 YYYY-MM-DD。雪球可能给 '12-10' 或毫秒时间戳。"""
    if not v:
        return ""
    if isinstance(v, (int, float)) and v > 1e11:
        return dt.datetime.fromtimestamp(v / 1000).strftime("%Y-%m-%d")
    s = str(v).strip()
    m = re.fullmatch(r"\d{2}-\d{2}", s)
    if m:
        return f"{(today or dt.date.today()).year}-{s}"
    m2 = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m2:
        return s
    m3 = re.fullmatch(r"\d{8}", s)
    if m3:
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    return ""


def build_item(index_code: str) -> dict:
    url = f"https://danjuanfunds.com/djapi/index_eva/detail/{index_code}"
    body = fetch(url)
    j = json.loads(body)
    d = j.get("data") or {}
    if not d or d.get("pe") is None:
        raise ValueError("雪球无数据")

    today = dt.date.today()
    item = {
        "name": d.get("name") or index_code,
        "code": index_code,
        "src": url,
        "source": "danjuan",
        "pe": d.get("pe"),
        "pb": d.get("pb"),
        "pe_pct": pct100(d.get("pe_percentile")),
        "pb_pct": pct100(d.get("pb_percentile")),
        "date": norm_date(d.get("date") or d.get("ts"), today),
    }
    return item


def main() -> int:
    _harden_console()
    ok_mark, ng_mark = _marks()
    items = {}
    for code, dj_code in TARGETS.items():
        try:
            it = build_item(dj_code)
            items[code] = it
            print(f"  {code:8} {ok_mark} {it['date']}  PE {it['pe']}({it['pe_pct']}%)  "
                  f"PB {it['pb']}({it['pb_pct']}%)")
        except Exception as exc:          # noqa: BLE001
            print(f"  {code:8} {ng_mark} {type(exc).__name__}: {exc}")

    if not items:
        print("全部失败，不写文件")
        return 1

    # ★ 2026-12-21：同一天第二次跑只做校对 —— 数据没变就不写文件，
    # Actions 里也就不会产生一次空提交（用户要求「第二次和第一次相同则不用更新」）。
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))
        if old.get("items") == items:
            print(f"数据没变（{next(iter(items.values()))['date']}），不写文件")
            return 0
    except Exception:
        pass

    OUT.parent.mkdir(parents=True, exist_ok=True)
    out = {
        "generated_at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "source": "https://danjuanfunds.com/djapi/index_eva/detail/NDX",
        "items": items,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n已写入 {OUT}（成功 {len(items)}/{len(TARGETS)}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
