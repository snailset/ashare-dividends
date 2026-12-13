# 上市以来的不复权收盘价核验

截至 2026-12-11，284 只 A 股共采用 **1,266,414 条**日收盘价，其中 1,262,814 条有至少两个公开来源支持，约占 99.72%。其余 3,600 条保留新浪价格，均早于 2019 年。已将采用值逐股逐日对照本次 [历史归档](../../data/history)，未发现差异。多个行情平台可能共用上游数据，跨平台一致仍有出错的可能。

## 查一笔价格

按“当前证券代码”和“交易日期”筛选下表。价格均为人民币元/股，空白表示本次未取得或未使用该来源的报价。历史更名前的简称统一显示为本期简称，查原始行情时使用“行情查询代码”。

| 文件 | 条数 | 内容 |
| --- | ---: | --- |
| [逐股统计](coverage.csv) | 284 | 每只股票的起止日、行数、各类核验结果 |
| [修正与补录](changes.csv) | 2,049 | 两轮核验前后的收盘价和依据 |
| [未确认](unresolved.csv) | 3,600 | 仅新浪 3,403 条、来源分歧 115 条、拆股前口径差异 82 条 |
| [核对后保留](confirmed.csv) | 756 | 新浪与腾讯相同、搜狐不同的记录 |
| [未采用](excluded.csv) | 1 | 华特达因 2008-05-16 仅搜狐返回 1,904.48 元，未获其他来源支持，未补入 |

## 价格怎样选取

以新浪的 1,266,360 条日收盘价为底稿。新浪和搜狐一致的有 1,254,753 条。搜狐缺失时，另有 5,197 条得到东财支持、59 条得到腾讯支持。对来源分歧及新浪缺失的日期，按下表记录核验结果。

| 轮次 | 采纳依据 | 修正 | 补录 |
| --- | --- | ---: | ---: |
| 第一轮 | 搜狐和腾讯相同 | 1,983 | 51 |
| 第二轮 | 搜狐和东财相同 | 12 | 3 |
| 合计 | [更新脚本使用的修正表](../../scripts/price_history_fixes.json) | 1,995 | 54 |

- **拆股**　老凤祥 600612 于 1992 年 12 月由每股面值 10 元拆为 1 元。8 月 14 日至 12 月 9 日共 82 条原始行情保留当时面值下的报价，避免误用按拆股后单位换算的价格。[公司重组报告](https://static.cninfo.com.cn/finalpage/2009-09-03/56837841.PDF#page=200)
- **更换代码**　招商港口衔接 000022 至 2018-12-20 的历史，上海医药衔接 600849 至 2010-02-03 的历史。[招商港口公告](https://static.cninfo.com.cn/finalpage/2018-12-21/1205681867.PDF#page=1) 和 [上海医药公告](https://static.cninfo.com.cn/finalpage/2011-06-10/59534128.PDF#page=8)
- **起始日和周末交易**　同力股份 920599 自 2021-02-22 原精选层挂牌日起计。早年深圳周末有交易，保留有行情佐证的记录。[北交所新旧代码对照表](https://www.bse.cn/service/code_mapping.html) 和 [深交所历史资料](https://www.szse.cn/aboutus/research/secuities/documents/t20040106_531175.html)

## 公开行情查询示例

以平安银行 1992-08-03 为例，新浪曾报收 14.44 元，搜狐、腾讯均报收 42.90 元，采用 42.90 元。历史接口可能修订旧值，表中保留本次查询结果。

- [新浪日线](https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sz000001&scale=240&ma=no&datalen=20000) 读取 day 和 close。
- [搜狐历史行情](https://q.stock.sohu.com/hisHq?code=cn_000001&start=19920715&end=19920815&stat=1&order=A&period=d&callback=historySearchHandler&rt=json) 读取 hq 每行第 1 和第 3 列。
- [腾讯不复权日线](https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz000001,day,1992-07-15,1992-08-15,640,) 读取 day 每行第 1 和第 3 列。
- [东财估值表](https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_VALUEANALYSIS_DET&columns=SECURITY_CODE,TRADE_DATE,CLOSE_PRICE&filter=%28SECURITY_CODE%3D%22920599%22%29%28TRADE_DATE%3E%3D%272021-07-01%27%29%28TRADE_DATE%3C%3D%272021-10-31%27%29&pageSize=100) 读取 TRADE_DATE 和 CLOSE_PRICE。这里以同力股份 2021 年 7 至 10 月为例。
