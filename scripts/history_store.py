"""上市以来的不复权日线、本地逐股档案和逐日滚动计算。"""

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
import csv
import gzip
import io
import json
import time
from functools import lru_cache

from market import symbol, fetch
from listings import get_listings

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "data" / "history"
RECENT = "2021-01-01"
LEGACY_END = "2020-12-31"
PREVIOUS_CODES = {
    "001872": ("000022", "2018-12-20"),
    "601607": ("600849", "2010-02-03"),
}


def full_quotes(code):
    time.sleep(0.35)
    url = (
        "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/"
        f"CN_MarketData.getKLineData?symbol={symbol(code)}&scale=240&ma=no&datalen=20000"
    )
    return json.loads(fetch(url))


def read_all(code, listed, end, provider=full_quotes):
    """同证券前身代码按变更日衔接，不混入其他被吸收公司。"""
    rows = provider(code)
    if code in PREVIOUS_CODES:
        old, cutoff = PREVIOUS_CODES[code]
        before = [q for q in provider(old) if q["day"] <= cutoff]
        if not before or before[-1]["day"] >= rows[0]["day"]:
            raise ValueError(f"{code} 证券变更前行情缺失或重叠")
        rows = before + rows
    prices = {}
    for row in rows:
        day = row["day"]
        if listed <= day <= end:
            price = float(row["close"])
            if price <= 0 or day in prices or date.fromisoformat(day).isoformat() != day:
                raise ValueError(f"{code} 行情记录异常 {day}")
            prices[day] = price
    if not prices or list(prices) != sorted(prices) or min(prices) != listed:
        raise ValueError(f"{code} 日线首日与上市日 {listed} 不符，需核对旧代码、历史来源")
    return prices


@lru_cache(maxsize=1)
def corrections():
    return json.loads(Path(__file__).with_name("price_history_fixes.json").read_text(encoding="utf8"))


def patched(code, prices):
    overrides = corrections()
    for d, pair in overrides.get("corrections", {}).get(code, {}).items():
        old, corrected = pair
        if prices.get(d) not in (old, corrected):
            raise ValueError(f"{code} {d} 价格更正与数据源冲突")
        prices[d] = corrected
    for d, price in overrides.get("additions", {}).get(code, {}).items():
        if d in prices and prices[d] != price:
            raise ValueError(f"{code} {d} 缺失日补录与数据源冲突")
        prices[d] = price
    return dict(sorted(prices.items()))


def read_cache(code):
    path = ARCHIVE / (code + ".json.gz")
    if not path.exists():
        return None
    with gzip.open(path, "rt", encoding="utf8") as stream:
        entry = json.load(stream)
    if entry.get("code") != code or entry["listingDate"] != min(entry["closes"]) or not entry["events"]:
        raise ValueError(f"{code} 本地历史档案异常，请重新拉取全量数据")
    return entry


def extend_history(codes, prices, events, end, refresh=False):
    """已存行情只重取最近 280 根日线。长时间断更或新代码自动全量回补。"""
    archive = {c: None if refresh else read_cache(c) for c in codes}
    missing = [c for c in codes if not archive[c]]
    listed = {c: entry["listingDate"] for c, entry in archive.items() if entry}
    extra = {}
    if missing:
        listed.update(get_listings(missing))
        need_legacy = [c for c in missing if listed[c] < RECENT]
        if need_legacy:
            from legacy_dividends import get_legacy
            from legacy_check import audit as audit_legacy

            extra = get_legacy(need_legacy, LEGACY_END)
            audit_legacy(
                [
                    dict(
                        code=c,
                        listingDate=listed[c],
                        events=[r for r in extra[c] if r["exDate"] >= listed[c]],
                    )
                    for c in need_legacy
                ]
            )

    def merge(c):
        cache = archive[c]
        recent = prices[c]
        if cache and max(cache["closes"]) >= min(recent):
            prev = cache["closes"]
            if max(prev) > end:
                raise ValueError(f"{c} 本地行情日期更新，取消覆盖")
        else:
            prev = read_all(c, listed[c], end)
        for d, (raw, verified) in corrections()["corrections"].get(c, {}).items():
            if recent.get(d) == raw:
                recent[d] = verified
            if prev.get(d) == raw:
                prev[d] = verified
        if any(prev[d] != recent[d] for d in prev.keys() & recent.keys()):
            raise ValueError(f"{c} 重叠行情有变动，核实数据源后进行全量重拉")
        combined = patched(c, {**prev, **recent})
        older = cache["events"] if cache else extra.get(c, [])
        rows = [r for r in older if listed[c] <= r["exDate"] < RECENT]
        # 上市前新三板分配不混入 A 股行情。
        rows.extend(r for r in events[c] if r["exDate"] >= max(RECENT, listed[c]))
        return combined, rows

    with ThreadPoolExecutor(max_workers=4) as pool:
        for c, (combined, rows) in zip(codes, pool.map(merge, codes)):
            prices[c] = combined
            events[c] = rows
    return listed


def rolling_series(rows, prices, days, boundaries, cash_total):
    # 只有事件进入或离开窗口才需重算分子。分母逐交易日更新。
    ordered = sorted(rows, key=lambda e: e["exDate"])
    i = j = 0
    value = 0.0
    steps = []
    rates = []
    for day, boundary in zip(days, boundaries):
        old_i, old_j = i, j
        while j < len(ordered) and ordered[j]["exDate"] <= day:
            j += 1
        while i < j and ordered[i]["exDate"] <= boundary:
            i += 1
        if (old_i, old_j) != (i, j):
            value = cash_total(ordered[i:j], boundary, day)
            steps.append([day, round(value, 12)])
        price = prices.get(day)
        rates.append(round(value * 100 / price, 9) if price else None)
    return rates, steps


def price_notes():
    """保留首次存档中缺乏一致报价的日期，供页面和逐日导出提示。"""
    notes = {}
    with (ROOT / "audit" / "price-history" / "unresolved.csv").open(
        encoding="utf-8-sig", newline=""
    ) as f:
        for row in csv.DictReader(f):
            code = row["当前证券代码"][:6]
            notes.setdefault(code, {})[row["交易日期"]] = row["处理"]
    return notes


def save_archives(data, replace_bytes):
    """本地保存所有已完成核验的逐股序列。调出样本的文件继续保留。"""
    buf = io.StringIO(newline="")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "代码",
            "简称",
            "上市日",
            "日线首日",
            "截止日",
            "交易日数",
            "最早除息日",
            "已除息现金笔数",
            "收盘价",
            "近12月股息率(%)",
        ]
    )
    for s in data["stocks"]:
        closes = {day: p for day, p in zip(data["dates"], s["prices"]) if p is not None}
        entry = {
            "code": s["code"],
            "name": s["name"],
            "listingDate": s["listingDate"],
            "asOf": data["asOf"],
            "closes": closes,
            "events": s["events"],
            "cashSteps": s["cashSteps"],
            "yieldHistory": [v for v in s["yieldHistory"] if v is not None],
            "priceNotes": s.get("priceNotes", {}),
            "previousCode": PREVIOUS_CODES.get(s["code"]),
            "dailySource": "新浪财经，详见 audit/price-history",
            "latestSource": s["priceSource"],
        }
        payload = json.dumps(entry, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode(
            "utf8"
        )
        path = ARCHIVE / (s["code"] + ".json.gz")
        raw = gzip.compress(payload, compresslevel=5, mtime=0)
        if not path.exists() or path.read_bytes() != raw:
            replace_bytes(path, raw)
        paid = [e["exDate"] for e in s["events"] if e["cash"] and e["exDate"] <= data["asOf"]]
        writer.writerow(
            [
                s["code"],
                s["name"],
                s["listingDate"],
                min(closes),
                max(closes),
                len(closes),
                min(paid, default=""),
                len(paid),
                s["price"],
                s["yieldRate"],
            ]
        )
    replace_bytes(ARCHIVE.parent / "coverage.csv", buf.getvalue().encode("utf-8-sig"))
