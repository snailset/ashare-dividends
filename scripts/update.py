"""生成可直接由本地网页读取的快照。校验全部通过后才替换上期文件。"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import date, datetime
from decimal import Decimal
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile

from market import CN, market
from history_store import price_notes, extend_history, save_archives, rolling_series, RECENT
from universe import select_universe, annotate
from profiles import get_profiles
from dividends import get_dividends
from verify import get_check
from audit_pdf import audit, AUDIT

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "window.DIVIDENDS="


def previous_year(day: date):
    try:
        return day.replace(year=day.year - 1)
    except ValueError:  # 2 月 29 日
        return day.replace(year=day.year - 1, day=28)


def cash_total(rows, after, through):
    """区间 (after, through]，同日派息合计后除以同日及之后的送转倍数。"""
    cash, factor = Decimal(0), Decimal(1)
    for day in sorted({r["exDate"] for r in rows if after < r["exDate"] <= through}, reverse=True):
        group = [r for r in rows if r["exDate"] == day]
        factor *= 1 + sum(Decimal(str(r["bonus"])) for r in group)
        cash += sum(Decimal(str(r["cash"])) for r in group) / factor
    return float(cash)


def validate(code, rows, check, asof):
    def tuples(events):
        return sorted((e["exDate"], e["cash"], e["bonus"]) for e in events if e["exDate"] <= asof)

    a, b = tuples(rows), tuples(check)
    if (
        not a
        or len(a) != len(b)
        or any(
            x != y or abs(v - w) > 0.00000051 or abs(g - h) > 0.00000051
            for (x, v, g), (y, w, h) in zip(a, b)
        )
    ):
        raise ValueError(f"{code} 分红核对不通过，请查实施公告。东财及补录 {a}，新浪及补录 {b}")


def build_snapshot(member_day, members, asof, quotes, prices, profiles, events, checks, listings):
    if not 0 <= (asof - member_day).days <= 10:
        raise ValueError(f"成分日期 {member_day} 与行情日期 {asof} 不匹配")
    year = asof.year
    end = asof.isoformat()
    start = previous_year(asof).isoformat()
    dates = sorted({day for p in prices.values() for day in p if day <= end})
    if len(dates) < 210 or dates[-1] != end:
        raise ValueError("近一年日线不足或日期错误")
    boundaries = [previous_year(date.fromisoformat(d)).isoformat() for d in dates]
    stocks = []
    notes = price_notes()
    for code, name in members.items():
        rows = sorted(events[code], key=lambda r: (r["exDate"], r["cash"]), reverse=True)
        listed = listings[code]
        validate(
            code,
            [r for r in rows if r["exDate"] >= RECENT],
            [r for r in checks[code] if r["exDate"] >= listed],
            end,
        )
        selected = [r for r in rows if start < r["exDate"] <= end and r["cash"] > 0]
        close = quotes[code]["price"]
        cash = cash_total(rows, start, end)
        yearly = [
            round(cash_total(rows, f"{y - 1}-12-31", f"{y}-12-31"), 9) for y in range(year - 5, year)
        ]
        streak = 0
        for v in reversed(yearly):
            if not v:
                break
            streak += 1
        history = prices[code]
        yields, steps = rolling_series(rows, history, dates, boundaries, cash_total)
        if yields[-1] != round(100 * cash / close, 9):
            raise ValueError(f"{code} 时序末值与横截面计算不符")
        stocks.append(
            {
                **quotes[code],
                **profiles[code],
                "name": name,
                "code": code,
                "listingDate": listed,
                "firstDay": min(history),
                "days": len(history),
                "cashSteps": steps,
                "priceNotes": notes.get(code, {}),
                "ttm": round(cash, 9),
                "yieldRate": round(100 * cash / close, 9),
                "times": len(selected),
                "annual": yearly,
                "streak": streak,
                "events": rows,
                "yieldHistory": yields,
                "prices": [history.get(d) for d in dates],
            }
        )
    return {
        "asOf": end,
        "start": start,
        "since": dates[0],
        "dates": dates,
        "stocks": stocks,
        "universeDate": member_day.isoformat(),
        "generated": datetime.now(CN).isoformat(timespec="seconds"),
    }


def snapshot(refresh=False):
    print("1/4  下载七个红利指数与沪深 300 官方成分表", flush=True)
    member_day, members, sources, memberships, reps = select_universe(previous_year, cash_total)
    codes = list(members)
    print("2/4  获取日线和企业资料，用不复权日线核对腾讯收盘价", flush=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        prof = pool.submit(get_profiles, codes)
        asof, quotes, prices = market(codes)
        profiles = prof.result()
    since = RECENT
    print(f"3/4  下载并交叉核对 {since} 至 {asof} 的分红记录", flush=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        checking = pool.submit(get_check, codes, since)
        events = get_dividends(codes, since)
        checks = checking.result()
    print("4/4  计算每个交易日的近 12 个月股息率", flush=True)
    listings = extend_history(codes, prices, events, asof.isoformat(), refresh)
    data = build_snapshot(member_day, members, asof, quotes, prices, profiles, events, checks, listings)
    return annotate(data, sources, memberships, reps)


def replace_bytes(path, body):
    # 在目标文件所在目录写完并关闭，再原子替换。TMPDIR 与站点可能挂在不同卷上。
    path.parent.mkdir(parents=True, exist_ok=True)
    candidate = NamedTemporaryFile(dir=path.parent, prefix=".", delete=False)
    try:
        with candidate:
            candidate.write(body)
        if os.name == "posix":
            # NamedTemporaryFile 默认为 0600，独立的 Web 服务用户无法读取。
            os.chmod(candidate.name, 0o644)
        os.replace(candidate.name, path)
    finally:
        Path(candidate.name).unlink(missing_ok=True)


def check_deploy(dest):
    if dest and not (dest / "index.html").is_file():
        raise ValueError(f"{dest} 尚未部署网页，请先运行构建部署脚本")


def publish(data, dest, verified=None):
    """先校验新旧快照，再写档案和网页。发生异常时逆序恢复已经写入的文件。"""
    check_deploy(dest)
    targets = [ROOT / "public" / "snapshot.js"]
    if dest:
        targets.append(dest / "snapshot.js")
    payload = (
        PREFIX + json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";\n"
    ).encode("utf8")
    before = {out: out.read_bytes() if out.exists() else None for out in targets}
    for out, raw in before.items():
        if raw is not None:
            old = json.loads(raw.decode("utf8").removeprefix(PREFIX).strip().removesuffix(";"))
            if old["asOf"] > data["asOf"]:
                raise ValueError(f"{out} 的快照更新，取消覆盖")

    with ExitStack() as rollback:
        def write(path, body):
            if path not in before:
                before[path] = path.read_bytes() if path.exists() else None
            replace_bytes(path, body)
            if before[path] is None:
                rollback.callback(path.unlink, missing_ok=True)
            else:
                rollback.callback(replace_bytes, path, before[path])

        if verified is not None:
            write(
                AUDIT / (data["asOf"] + ".json"),
                json.dumps(verified, ensure_ascii=False, indent=2).encode("utf-8"),
            )
            save_archives(data, write)
        for out in targets:
            write(out, payload)
        rollback.pop_all()

    for out in targets:
        print(f"已更新 {out}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--deploy", type=Path, help="已部署网站的目录，同时更新其中的 snapshot.js")
    parser.add_argument(
        "--refresh-history", action="store_true", help="强制检查全部股票的上市以来日线和旧分红"
    )
    args = parser.parse_args()
    check_deploy(args.deploy)
    data = snapshot(args.refresh_history)
    print("核对巨潮资讯实施公告，未通过时不发布", flush=True)
    verified = audit(data)
    data["verifiedPDFs"] = len({row["announcement"] for row in verified})
    data["verifiedEvents"] = len(verified)
    publish(data, args.deploy, verified)
    count = sum(s["times"] for s in data["stocks"])
    print(f"收盘日 {data['asOf']}，{len(data['stocks'])} 只股票，近 12 个月共 {count} 笔现金分红")
