"""用按日期向前模拟持股的方法复算所有日线，与本地档案、浏览器快照逐个对照。"""

import calendar
import gzip
import json
from pathlib import Path
import unittest
import sys
from unittest.mock import patch
import importlib
from bisect import bisect_right
from datetime import date

ROOT = Path(__file__).resolve().parents[1]


def prior(d):
    x = date.fromisoformat(d)
    y = x.year - 1
    return date(y, x.month, min(x.day, calendar.monthrange(y, x.month)[1])).isoformat()


class LongHistory(unittest.TestCase):
    def test_every_daily_yield(self):
        data = json.loads(
            (ROOT / "public/snapshot.js").read_text(encoding="utf8").split("=", 1)[1].strip()[:-1]
        )
        days = data["dates"]
        self.assertEqual(days[0], data["since"])
        before = [prior(d) for d in days]
        checked = 0
        for s in data["stocks"]:
            code = s["code"]
            with self.subTest(code=code):
                with gzip.open(ROOT / "data/history" / f"{code}.json.gz", "rt", encoding="utf8") as f:
                    a = json.load(f)
                self.assertEqual(a["code"], code)
                self.assertEqual(a["asOf"], data["asOf"])
                self.assertEqual(s["listingDate"], s["firstDay"])
                self.assertEqual(s["listingDate"], min(a["closes"]))
                self.assertEqual(list(a["closes"]), sorted(a["closes"]))
                self.assertEqual(len(a["closes"]), s["days"])
                self.assertEqual(len(a["yieldHistory"]), s["days"])
                self.assertEqual(a["events"], s["events"])
                self.assertEqual(a["cashSteps"], s["cashSteps"])
                steps = dict(a["cashSteps"])
                self.assertEqual(sorted(steps), [d for d, v in s["cashSteps"]])
                self.assertEqual(len(steps), len(s["cashSteps"]))
                timeline = {}
                for e in a["events"]:
                    self.assertGreaterEqual(e["exDate"], s["firstDay"])
                    group = timeline.setdefault(e["exDate"], [0, 0])
                    group[0] += e["cash"]
                    group[1] += e["bonus"]
                dates = sorted(timeline)
                previous = None
                per_share = display = 0
                n = 0
                for d, b, close, rate in zip(days, before, s["prices"], s["yieldHistory"], strict=True):
                    display = steps.get(d, display)
                    if not close:
                        if close is not None or rate is not None or d in a["closes"]:
                            self.fail(f"{code} {d} 停牌或缺报价时无效记录")
                        continue
                    window = (bisect_right(dates, b), bisect_right(dates, d))
                    if window != previous:
                        previous = window
                        shares = 1
                        total = 0
                        for ex in dates[slice(*window)]:
                            div, bonus = timeline[ex]
                            total += shares * div
                            shares *= 1 + bonus
                        per_share = total / shares
                    if (
                        close <= 0
                        or a["closes"].get(d) != close
                        or abs(display - per_share) > 1e-10
                        or abs(rate - 100 * per_share / close) > 1e-8
                        or a["yieldHistory"][n] != rate
                    ):
                        self.fail(
                            f"{code} {d} 收盘 {close} 每股 {per_share} 记录 {display} 股息率 {rate}"
                        )
                    n += 1
                checked += n
                self.assertEqual(n, s["days"])
        print(
            f"完整复算 {len(data['stocks'])} 只股票的 {checked:,} 个交易日，起始 {days[0]}，截止 {days[-1]}。"
        )


class TrackedTests(unittest.TestCase):
    def test_manual_entry_below_threshold_and_duplicates(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        universe = importlib.import_module("universe")
        # 只在独立测试中构造名单，验证手动代码、与指数重叠的代码分别保留一次。
        tables = {"000922": {"000001": "平安银行"}, "000300": {"000001": "平安银行"}}
        with (
            patch.object(universe, "tracked", return_value={"000001": "平安银行", "600612": "老凤祥"}),
            patch.object(universe, "official_lists", return_value=(date(2026, 12, 11), tables)),
            patch.object(universe, "probe_300", return_value=set()),
        ):
            _, members, sources, groups, reps = universe.select_universe(None, None)
            rows = [dict(code=k, yieldRate=0) for k in members]
            result = universe.annotate(dict(stocks=rows), sources, groups, reps)
            tracked = [s for s in result["stocks"] if s["tracked"]]
            self.assertEqual(sorted(s["code"] for s in tracked), ["000001", "600612"])
            self.assertEqual(groups["600612"], [])
            self.assertEqual(groups["000001"], ["000922", "000300"])
