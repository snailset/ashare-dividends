"""中证指数样本、腾讯行情、新浪不复权日线（东方财富备选）。"""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import json
import re
import time
from urllib.request import Request, urlopen
import xlrd

CSI = (
    "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000922cons.xls"
)
CN = timezone(timedelta(hours=8))


def fetch(url):
    for i in range(3):
        try:
            with urlopen(
                Request(
                    url,
                    headers={
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
                        "Referer": "https://quote.eastmoney.com/"
                        if "eastmoney" in url
                        else "https://www.csindex.com.cn/"
                        if "csindex" in url
                        else "https://finance.sina.com.cn/"
                        if "sina" in url
                        else "https://gu.qq.com/",
                    },
                ),
                timeout=15,
            ) as response:
                return response.read()
        except OSError:
            if i == 2:
                raise
            time.sleep(1 + i)


def constituents(index="000922", count=100):
    sheet = xlrd.open_workbook(file_contents=fetch(CSI.replace("000922", index))).sheet_by_index(0)
    days, members = set(), {}
    for i in range(1, sheet.nrows):
        day, idx, _, _, code, name = sheet.row_values(i)[:6]
        if idx != index or not re.fullmatch("[0369][0-9]{5}", code):
            raise ValueError(f"中证指数文件格式或代码异常 {code}")
        days.add(date.fromisoformat(day))
        members[code] = "".join(name.split())
    if len(days) != 1 or len(members) != count or sheet.nrows != count + 1:
        raise ValueError(f"{index} 样本日期不一致或数量不为 {count}")
    return days.pop(), members


def symbol(code):
    return ("sh" if code[0] == "6" else "bj" if code[0] == "9" else "sz") + code


def quotes(codes):
    today = datetime.now(CN)
    if today.weekday() < 5 and "09:15" <= today.strftime("%H:%M") < "15:15":
        raise ValueError("为避免使用盘中价，请在交易日 15:15 之后运行")
    q = {}
    for start in range(0, len(codes), 50):
        url = "https://qt.gtimg.cn/q=" + ",".join(map(symbol, codes[start : start + 50]))
        for line in fetch(url).decode("gb18030").splitlines():
            f = line.split("~")
            if len(f) < 50:
                raise ValueError(f"腾讯行情字段不足 {line[:20]}")
            d = date.fromisoformat(f[30][:8])
            if d > today.date() or (today.date() - d).days > 13 or float(f[3]) <= 0:
                raise ValueError(f"腾讯行情日期或报价异常 {f[2]} {d}")
            q[f[2]] = dict(
                price=float(f[3]),
                name=f[1].strip(),
                date=d.isoformat(),
                change=float(f[32]),
                pe=float(f[39]) if f[39] else None,
                pb=float(f[46]) if f[46] else None,
            )
    if set(codes) != q.keys():
        raise ValueError(f"腾讯行情缺失或代码不匹配 {set(codes) - q.keys()}")
    return q


def eastmoney(code, end):
    secid = ("1." if code[0] == "6" else "0.") + code
    url = (
        "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid="
        + secid
        + "&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61"
        "&klt=101&fqt=0&end=" + end.replace("-", "") + "&lmt=280"
    )
    time.sleep(0.18)
    try:
        data = json.loads(fetch(url))["data"]
        rows = [row.split(",") for row in data["klines"]]
        prices = {r[0]: float(r[2]) for r in rows}
        if (
            data["code"] != code
            or len(prices) < 120
            or min(prices.values()) <= 0
            or list(prices) != sorted(prices)
        ):
            raise ValueError("行情记录不完整")
        return prices
    except Exception as error:
        raise RuntimeError(f"{code} 东方财富日线读取失败 {error}") from error


def daily(code, end):
    url = (
        "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/"
        f"CN_MarketData.getKLineData?symbol={symbol(code)}&scale=240&ma=no&datalen=280"
    )
    time.sleep(0.32)
    try:
        rows = json.loads(fetch(url))
        prices = {r["day"]: float(r["close"]) for r in rows if r["day"] <= end}
        if (
            len(prices) < 120
            or min(prices.values()) <= 0
            or list(prices) != sorted(prices)
            or end not in prices
        ):
            raise ValueError("新浪行情记录不完整")
        return prices, "新浪财经"
    except (OSError, TypeError, ValueError, KeyError):
        return eastmoney(code, end), "东方财富"


def market(codes):
    q = quotes(codes)
    asof = max(v["date"] for v in q.values())
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = dict(zip(codes, pool.map(lambda c: daily(c, asof), codes)))
    prices = {}
    for code, (history, provider) in results.items():
        prices[code] = history
        q[code]["priceSource"] = provider
        last = max(history)
        if last != asof or q[code]["date"] != asof or history[last] != q[code]["price"]:
            raise ValueError(
                f"{code} 收盘价或交易日不一致：{provider} {last} {history[last]}，腾讯 {q[code]}"
            )
    return date.fromisoformat(asof), q, prices
