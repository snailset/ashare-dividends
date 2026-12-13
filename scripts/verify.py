"""独立交叉核验。新浪「分红配股」表每 10 股税前派息换算为每股金额。"""

import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from urllib.request import Request, urlopen

_ROOT = "https://vip.stock.finance.sina.com.cn/corp"
_BULLETIN = "https://static.cninfo.com.cn/finalpage/2026-05-26/1225328690.PDF"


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

    if code == "002043" and since <= "2026-06-01":
        # 兔宝宝 2026-027 号实施公告第 1–2 页。同日两期合并派发，新浪列表漏列一季度。
        same_day = [e for e in events if e["exDate"] == "2026-06-01"]
        if [e["cash"] for e in same_day] in ([0.132], [0.312]) and not same_day[0]["bonus"]:
            events.remove(same_day[0])
            events.extend(
                {"exDate": "2026-06-01", "cash": cash, "bonus": 0, "source": _BULLETIN}
                for cash in (0.132, 0.18)
            )
    return sorted(events, key=lambda e: (e["exDate"], e["cash"]), reverse=True)


def get_check(codes: list[str], since: str) -> dict[str, list[dict]]:
    """含起始日。已公告实施但未到除息日的记录也会返回，调用方需按行情日截断。"""
    since = date.fromisoformat(since).isoformat()
    codes = list(dict.fromkeys(codes))
    if any(not re.fullmatch(r"[0-9]{6}", code) for code in codes):
        raise ValueError("新浪分红核验需使用六位数字股票代码")
    with ThreadPoolExecutor(max_workers=4) as workers:
        return dict(zip(codes, workers.map(lambda code: _check_one(code, since), codes)))
