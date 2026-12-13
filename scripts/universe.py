"""多指数样本并集。沪深 300 补充筛选只用于发现候选，最终数据统一核验。"""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import json
from pathlib import Path
import re
from dividends import get_dividends
from market import constituents, CSI, quotes

INDEXES = {
    "000922": ("中证红利", 100),
    "000015": ("上证红利", 50),
    "H30269": ("红利低波", 50),
    "930955": ("红利低波100", 100),
    "000825": ("央企红利", 50),
    "000821": ("300红利", 50),
    "931468": ("红利质量", 50),
    "000300": ("沪深300", 300),
}
THRESHOLD = 3.0


def official_lists():
    def read(index):
        return constituents(index, INDEXES[index][1])

    with ThreadPoolExecutor(max_workers=4) as workers:
        tables = dict(zip(INDEXES, workers.map(read, INDEXES)))
    days = {t[0] for t in tables.values()}
    if len(days) != 1:
        raise ValueError(f"中证指数名单的日期不一致，请在官网文件更新完成后重试 {days}")
    return days.pop(), {idx: rows for idx, (_, rows) in tables.items()}


def probe_300(codes, previous_year, cash_total):
    if not codes:
        return set()
    ticks = quotes(codes)
    end = max(v["date"] for v in ticks.values())
    boundary = previous_year(date.fromisoformat(end))
    events = get_dividends(codes, (boundary + timedelta(days=1)).isoformat(), include_links=False)
    return {
        c
        for c, t in ticks.items()
        if t["date"] == end
        and cash_total(events[c], boundary.isoformat(), end) * 100 / t["price"] >= THRESHOLD
    }


def tracked():
    custom = json.loads(Path(__file__).with_name("tracked.json").read_text(encoding="utf-8-sig"))
    if not isinstance(custom, dict) or not all(
        re.fullmatch(r"[0369][0-9]{5}", k) and isinstance(v, str) and v.strip()
        for k, v in custom.items()
    ):
        raise ValueError("tracked.json 需要六位代码到股票简称的对象")
    return custom


def select_universe(previous_year, cash_total):
    day, tables = official_lists()
    representatives = json.loads(
        Path(__file__).with_name("representatives.json").read_text(encoding="utf-8")
    )
    if not all(
        re.fullmatch(r"[0369][0-9]{5}", k) and isinstance(v, str) and v.strip()
        for k, v in representatives.items()
    ):
        raise ValueError("行业代表股名单需使用六位代码和股票简称")
    selected = {}
    for index, table in tables.items():
        if index != "000300":
            selected.update(table)
    print(f"红利指数合并去重 {len(selected)} 只，正在筛查沪深 300 的其他成分股", flush=True)
    for c, n in tracked().items():
        selected.setdefault(c, tables["000300"].get(c, n))
    other = sorted(tables["000300"].keys() - selected.keys() - representatives.keys())
    candidates = probe_300(other, previous_year, cash_total)
    for c in sorted(candidates | representatives.keys()):
        selected.setdefault(c, tables["000300"].get(c, representatives.get(c)))
    sources = [
        {"id": idx, "name": name, "size": size, "url": CSI.replace("000922", idx)}
        for idx, (name, size) in INDEXES.items()
    ]
    memberships = {c: [idx for idx, t in tables.items() if c in t] for c in selected}
    return day, selected, sources, memberships, list(representatives)


def annotate(data, sources, memberships, representatives):
    included = []
    custom = tracked()
    for stock in data["stocks"]:
        indexes = memberships[stock["code"]]
        stock["indexes"] = indexes
        stock["representative"] = stock["code"] in representatives
        stock["tracked"] = stock["code"] in custom
        if (
            stock["tracked"]
            or stock["representative"]
            or any(idx != "000300" for idx in indexes)
            or stock["yieldRate"] >= THRESHOLD
        ):
            included.append(stock)
    data.update(stocks=included, sources=sources, representatives=representatives, threshold=THRESHOLD)
    return data
