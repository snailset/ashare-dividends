"""独立交叉核验。新浪「分红配股」表每 10 股税前派息换算为每股金额。"""

import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from urllib.request import Request, urlopen

_ROOT = "https://vip.stock.finance.sina.com.cn/corp"
# 仅修正逐条核实过的新浪记录。若列表值发生其他变化，保留原值交给双源对账拦截。
# 键为（代码、除息日），值为（列表每股金额、公告每股金额、巨潮实施公告路径）。
_CASH_CORRECTIONS = {
    # 新浪分红列表只显示六位有效数字。按公告还原，避免放宽全部股票的校验容差。
    ("000333", "2021-06-02"): (1.60058, 1.6005847, "2021-05-26/1210091870"),
    ("000333", "2022-06-02"): (1.70089, 1.7008943, "2022-05-27/1213516434"),
    ("000423", "2023-06-21"): (1.17809, 1.1780936, "2023-06-15/1217066147"),
    ("000423", "2024-09-10"): (1.14669, 1.146693, "2024-09-04/1221123529"),
    ("000423", "2025-09-03"): (1.27009, 1.2700919, "2025-08-27/1224578894"),
    ("000423", "2026-08-31"): (1.34481, 1.344811, "2026-08-25/1225495562"),
    ("000568", "2024-08-23"): (5.40008, 5.400078, "2024-08-16/1220881700"),
    ("000568", "2026-08-28"): (4.41712, 4.4171215, "2026-08-20/1225481717"),
    ("000858", "2026-07-16"): (2.57969, 2.5796852, "2026-07-10/1225417855"),
    ("600519", "2026-06-26"): (28.0242, 28.02423, "2026-06-22/1225379934"),
    # 宁德时代 2024 年两家汇总表均少计，2026 年新浪少计。老百姓同时每股转增 0.3 股。
    ("300750", "2024-04-30"): (2.011, 5.028, "2024-04-23/1219767154"),
    ("300750", "2026-04-22"): (2.178, 6.957, "2026-04-15/1225107879"),
    ("603883", "2024-06-27"): (0.5, 0.66, "2024-06-21/1220415873"),
    # 以下公告同日合计派发，汇总表未包含全部现金。
    ("600007", "2024-06-24"): (0.8, 1.3, "2024-06-18/1220377252"),
    ("600188", "2021-07-23"): (0.6, 1.0, "2021-07-15/1210483961"),
    ("600188", "2022-07-14"): (1.6, 2.0, "2022-07-08/1213984600"),
    ("600188", "2023-07-17"): (3.07, 4.3, "2023-07-10/1217254673"),
    ("600803", "2024-08-01"): (0.66, 0.91, "2024-07-26/1220731024"),
    ("600803", "2025-07-22"): (0.81, 1.03, "2025-07-16/1224176257"),
    ("601898", "2024-08-20"): (0.442, 0.555, "2024-08-13/1220848913"),
}

# 兔宝宝和迈瑞医疗同一除息日合并派发两期分红，新浪列表只展示第一期。
_COMBINED = {
    ("002043", "2026-06-01"): (0.132, 0.18, "2026-05-26/1225328690"),
    ("300760", "2025-05-29"): (0.56, 1.41, "2025-05-22/1223626414"),
    ("300760", "2026-05-28"): (0.31, 1.25, "2026-05-20/1225320390"),
}


def _apply_announcements(code, events):
    for row in events:
        key = code, row["exDate"]
        if correction := _CASH_CORRECTIONS.get(key):
            reported, actual, path = correction
            if row["cash"] == reported:
                row.update(cash=actual, source=f"https://static.cninfo.com.cn/finalpage/{path}.PDF")
    for (stock, ex), (first, second, path) in _COMBINED.items():
        if code != stock:
            continue
        rows = [e for e in events if e["exDate"] == ex]
        amounts = (first, second, float(Decimal(str(first)) + Decimal(str(second))))
        if len(rows) == 1 and rows[0]["cash"] in amounts and not rows[0]["bonus"]:
            events.remove(rows[0])
            source = f"https://static.cninfo.com.cn/finalpage/{path}.PDF"
            events.extend(
                {"exDate": ex, "cash": value, "bonus": 0, "source": source} for value in (first, second)
            )


def _rows(code: str, url: str, table_id: str) -> list[list[str]]:
    req = Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://finance.sina.com.cn/"})
    for attempt in range(3):
        time.sleep(0.2 + attempt)
        try:
            with urlopen(req, timeout=12) as response:
                page = response.read().decode("gb18030", "replace")
            if not re.search(rf"<title>[^<]*\({code}\)", page):
                raise ValueError("新浪页面中的股票代码不匹配")
            match = re.search(rf'<table id="{table_id}">(.*?)</table>', page, re.S)
            if not match:
                raise ValueError(f"新浪未返回 {table_id} 表")
            body = match[1]
            if table_id == "sharebonus_1":
                if not all(
                    label in body for label in ("每10股", "派息(税前)", "除权除息日", "<tbody>")
                ):
                    raise ValueError("新浪分红表字段或计量单位变化")
                body = body.split("<tbody>", 1)[1]
            rows = []
            for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", body, re.S):
                cells = re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S)
                rows.append([re.sub(r"<[^>]*>", "", s).strip() for s in cells])
            if not rows:
                raise ValueError("新浪分红表为空")
            return rows
        except (OSError, ValueError) as exc:
            if attempt == 2:
                raise RuntimeError(f"{code} 分红交叉核验失败，{exc}") from exc


def _check_one(code: str, since: str) -> list[dict]:
    url = f"{_ROOT}/go.php/vISSUE_ShareBonus/stockid/{code}.phtml"
    events = []
    for cells in _rows(code, url, "sharebonus_1"):
        if len(cells) != 9:
            raise ValueError(f"{code} 新浪分红列数变化")
        announced, gift, transfer, dividend, status, ex, *_ = cells
        if status != "实施":
            continue
        if ex == "--" and announced < since:
            continue  # 早年的个别方案不带除权日期
        if date.fromisoformat(ex).isoformat() < since:
            continue
        source = url
        bonus = Decimal(gift) + Decimal(transfer)
        if not Decimal(dividend) and not bonus:
            # 部分北交所公司的列表派息显示为 0，详情页才有税前金额。
            stamp = date.fromisoformat(announced).isoformat()
            source = f"{_ROOT}/view/vISSUE_ShareBonusDetail.php?stockid={code}&type=1&end_date={stamp}"
            detail = dict(_rows(code, source, "sharebonusdetail"))
            dividend = detail["税前红利（报价币种）"]
            if detail.get("除息日") != ex or Decimal(dividend) <= 0:
                raise ValueError(f"{code} {ex} 新浪详情与列表不一致")
        events.append(
            {
                "exDate": ex,
                "cash": float(Decimal(dividend) / 10),
                "bonus": float(bonus / 10),
                "source": source,
            }
        )

    _apply_announcements(code, events)
    return sorted(events, key=lambda e: (e["exDate"], e["cash"]), reverse=True)


def get_check(codes: list[str], since: str) -> dict[str, list[dict]]:
    """含起始日。已公告实施但未到除息日的记录也会返回，调用方需按行情日截断。"""
    since = date.fromisoformat(since).isoformat()
    codes = list(dict.fromkeys(codes))
    if any(not re.fullmatch(r"[0-9]{6}", code) for code in codes):
        raise ValueError("新浪分红核验需使用六位数字股票代码")
    with ThreadPoolExecutor(max_workers=4) as workers:
        return dict(zip(codes, workers.map(lambda code: _check_one(code, since), codes)))
