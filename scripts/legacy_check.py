"""联网复核上市日至 2020 年底的历史分红。默认只读 data/history/*.json.gz。

运行 python scripts/legacy_check.py 或指定 --snapshot public/snapshot.js。
按除权日合计各期税前现金及送转；不将股权分置改革对价、配股、上市前分配算作普通分红。
"""

import argparse
import gzip
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path

from verify import _ROOT, _rows

REPO = Path(__file__).resolve().parents[1]
END = "2020-12-31"
# 仅排除定向对价。同期实施的全体股东派现、送转照常保留。
# 键为代码、公告日。值为巨潮股权分置改革实施公告 ID，可按
# https://static.cninfo.com.cn/finalpage/{公告日}/{ID}.PDF 查看。
_REFORM = {
    ("000001", "2007-06-14"): "29054990",
    ("000408", "2006-06-29"): "17606833",
    ("000423", "2007-05-30"): "23860753",
    ("000538", "2006-05-25"): "17164970",
    ("000672", "2007-04-17"): "22753792",
    ("000915", "2006-07-18"): "17738801",
    ("000963", "2006-10-28"): "18572883",
    ("600039", "2006-12-29"): "19902232",
    ("600132", "2006-09-22"): "18374107",
    ("600211", "2007-09-06"): "31412890",
    ("600219", "2006-03-28"): "16621792",
    ("600681", "2011-09-01"): "59907184",
    ("600755", "2006-07-05"): "17654266",
    ("600757", "2007-04-23"): "22972077",
    ("600872", "2006-05-12"): "17065829",
}

# 融捷股份重组业绩补偿由承诺方支付，新浪将进展或完成公告列在分红表，无除息日。
# 键为代码、列表公告日、登记日、列表每 10 股金额。值为巨潮实施公告路径。
_COMPENSATION = {
    ("002192", "2017-08-31", "2017-04-28", "0.4754"): "2017-08-15/1203796728.PDF",
    ("002192", "2018-10-18", "2018-04-24", "2.07373"): "2018-07-19/1205194969.PDF",
    ("002192", "2019-10-29", "2019-04-23", "2.87213"): "2019-10-22/1206998216.PDF",
}

# 新浪的六位有效数字会截短金额，按逐笔实施公告值核对。
# 键为代码、除息日；值为新浪显示、公告税前每股金额、巨潮公告路径。
_PRECISE = {
    ("000333", "2019-05-30"): ("1.30396", "1.303962", "2019-05-23/1206296145.PDF"),
    ("000513", "2020-06-04"): ("1.15006", "1.1500552", "2020-05-29/1207871998.PDF"),
    ("000538", "2019-06-05"): ("2.00013", "2.0001254", "2019-05-30/1206313318.PDF"),
    ("002304", "2014-06-18"): ("2.00665", "2.006651", "2014-06-12/64128760.PDF"),
    # 中国平安及中国铝业的特别股息与普通股息同日派发，按实施公告的合计金额。
    ("601318", "2018-06-07"): ("1", "1.2", "2018-05-31/1205017466.PDF"),
    ("601600", "2007-10-24"): ("0.137", "0.15", "2007-10-17/33733561.PDF"),
}

# 早期深发展由搜狐、证券之星的送配表与公司历史股本变动说明复核。
# https://q.stock.sohu.com/cn/000001/fhsp.shtml
# https://static.cninfo.com.cn/finalpage/2011-06-30/59614577.PDF 第 37 页
# 华夏银行两期合并实施 https://static.cninfo.com.cn/finalpage/2003-10-29/13018373.html
# 徐工机械列表误标不分配 https://static.cninfo.com.cn/finalpage/2011-03-10/59101000.PDF
_ADDITIONS = {
    ("000001", "1992-03-23"): ("0.2", "0.5"),
    ("000425", "2011-03-16"): ("0.12", "1"),
}


def _add(table, day, cash, bonus):
    date.fromisoformat(day)
    old_cash, old_bonus = table.get(day, (0, 0))
    table[day] = old_cash + Decimal(str(cash)), old_bonus + Decimal(str(bonus))


def _sina(code, listed):
    # 旧证券代码以实际交易区间拼接。新浪 001872 也列旧代码记录，避免计两遍。
    sources = [(code, listed, END)]
    if code in ("001872", "601607"):
        old, last, first = {
            "001872": ("000022", "2018-12-20", "2018-12-21"),
            "601607": ("600849", "2010-02-03", "2010-02-04"),
        }[code]
        sources = [(old, listed, last), (code, max(listed, first), END)]
    out = {}
    for symbol, start, stop in sources:
        if start > stop:
            continue
        for cells in _rows(
            symbol, f"{_ROOT}/go.php/vISSUE_ShareBonus/stockid/{symbol}.phtml", "sharebonus_1"
        ):
            notice, gift, transfer, dividend, status, ex, record, *_ = cells
            if status != "实施" or (code, notice) in _REFORM:
                continue
            # 康恩贝仅面向发行前股东，公告明确流通股不除息。
            # https://static.cninfo.com.cn/finalpage/2004-06-30/14199453.html
            if (code, notice) == ("600572", "2004-06-30"):
                continue
            if ex == "--":
                if gift == transfer == "0" and (code, notice, record, dividend) in _COMPENSATION:
                    continue
                raise ValueError(f"{code} {notice} 新浪实施方案缺少除权日")
            if code == "000001":
                if ex == "1991-08-17":
                    continue  # 1991 年 7 月增资配股，不属于送红股。
                if ex == "1991-04-03":
                    ex = "1991-05-02"
            # 双汇发展 2006 年报明确除息日为 3 月 28 日，5 月 23 日为复牌日。
            # https://static.cninfo.com.cn/finalpage/2007-03-07/21255984.PDF
            if (code, ex) == ("000895", "2006-05-23"):
                ex = "2006-03-28"
            if not start <= ex <= stop:
                continue
            cash = Decimal(dividend) / 10
            bonus = (Decimal(gift) + Decimal(transfer)) / 10
            if correction := _PRECISE.get((code, ex)):
                displayed, actual, _ = correction
                if cash == Decimal(displayed):
                    cash = Decimal(actual)
            # 上海医药原代码 600849，发行后实际转增比例按股权登记日股本确定。
            # https://static.cninfo.com.cn/finalpage/2021-06-11/1210223480.PDF 第 9 页
            if (code, ex) == ("601607", "2001-05-15") and bonus == Decimal("0.16985"):
                bonus = Decimal("0.169852")
            # 中炬高新配股后总股本由 315,235,680 增至 450,055,950 股。
            # https://static.cninfo.com.cn/finalpage/2015-03-05/1200670975.PDF 第 6 页
            if (code, ex) == ("600872", "1999-06-03") and bonus == Decimal("0.427709"):
                bonus = Decimal(134820270) / 315235680
            _add(out, ex, cash, bonus)
    if code == "600015" and out.get("2003-11-04") == (Decimal("0.223"), 0):
        _add(out, "2003-11-04", "0.13", 0)
    for (stock, day), (cash, bonus) in _ADDITIONS.items():
        if code == stock and listed <= day and day not in out:
            _add(out, day, cash, bonus)
    return out


def compare(stock):
    code, listed = stock["code"], stock["listingDate"]
    if not re.fullmatch("[0-9]{6}", code):
        raise ValueError("股票代码必须为六位数字")
    date.fromisoformat(listed)
    local = {}
    for row in stock["events"]:
        if row["exDate"] <= END:
            if row["exDate"] < listed:
                raise ValueError(f"{code} 包含上市前记录 {row['exDate']}")
            _add(local, row["exDate"], row["cash"], row["bonus"])
    remote = _sina(code, listed)
    issues = []
    for day in sorted(local.keys() | remote.keys()):
        if (
            day not in local
            or day not in remote
            or any(abs(x - y) > Decimal("0.00000051") for x, y in zip(local[day], remote[day]))
        ):
            issues.append(f"{code} {day} 本地 {local.get(day)}，复核 {remote.get(day)}")
    return len(local), issues


def load_stocks(snapshot=None):
    if snapshot:
        text = snapshot.read_text(encoding="utf8").strip()
        return json.loads(text.removeprefix("window.DIVIDENDS=").removesuffix(";"))["stocks"]
    stocks = []
    for path in sorted((REPO / "data" / "history").glob("??????.json.gz")):
        with gzip.open(path, "rt", encoding="utf8") as stream:
            raw = json.load(stream)
        stocks.append({key: raw[key] for key in ("code", "listingDate", "events")})
    return stocks


def audit(stocks):
    if not stocks or len({s["code"] for s in stocks}) != len(stocks):
        raise ValueError("档案为空或包含重复证券代码")
    total, issues = 0, []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for count, errors in pool.map(compare, stocks):
            total += count
            issues.extend(errors)
    if issues:
        raise ValueError("以下历史分配需复核（每股税前现金、每股送转）\n" + "\n".join(issues))
    print(f"{len(stocks)} 只证券，截至 {END} 的 {total} 组分配记录通过核对，同股同日合并计算。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="从新浪及已核实的公告独立复核 2020 年及以前分红")
    parser.add_argument("--snapshot", type=Path, help="改查指定的网页快照")
    audit(load_stocks(parser.parse_args().snapshot))
