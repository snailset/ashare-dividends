# 数据核验记录

## 2026-12-11 收盘快照

2026-12-13 采集。行业覆盖 28 类。下表链接为官方网站滚动更新的成分文件，仓库 `audit` 目录保存了对应日期的原始表格，以指数代码和日期命名。

| 官方成分表 | 指数代码 | 样本数 |
| --- | --- | ---: |
| [中证红利](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000922cons.xls) | 000922 | 100 |
| [上证红利](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000015cons.xls) | 000015 | 50 |
| [红利低波](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/H30269cons.xls) | H30269 | 50 |
| [红利低波100](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/930955cons.xls) | 930955 | 100 |
| [央企红利](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000825cons.xls) | 000825 | 50 |
| [300红利](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000821cons.xls) | 000821 | 50 |
| [红利质量](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/931468cons.xls) | 931468 | 50 |
| [沪深300](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000300cons.xls) | 000300 | 300 |

7 个红利指数去重后得到 236 只，其中 101 只同时入选至少两个。另有 42 只沪深 300 成分股的近 12 个月股息率达到 3%。50 只行业代表股中，44 只已在以上两类之中，另 6 只作为对照保留。合计 284 只。

| 检查项目 | 结果 |
| --- | --- |
| 名单与行情 | 284 个唯一代码，腾讯收盘价与独立日线相符，趋势包含 243 个交易日 |
| 2021-01-01 至收盘日 | 2,250 笔已除权除息记录，包括 2,248 笔现金分红及 2 笔纯送转 |
| 2025-12-11 之后至 2026-12-11 含当天 | 283 家公司有 498 笔现金分红，另 1 家没有现金分红 |
| 公告核验 | 496 份实施公告，498 笔均匹配代码、登记日、除息日和税前派息。见[逐笔核验依据](audit/2026-12-11.json) |
| 股票池统计 | 股息率中位数为 4.01%，218 只达到 3%，144 只达到 4%，73 只达到 5% |
| 尚未计入的 6 笔未来分红 | 建设银行、南钢股份、贵州轮胎、伊利股份、重庆啤酒、贵州茅台 |

## 首批关注的三家公司

除息日、税前每股派息和不复权收盘价均按 A 股人民币口径。表中为两期分红，点击各笔金额可打开实施公告。

| 公司 | 第一笔（元） | 第二笔（元） | 近 12 个月合计 | 收盘价 | 股息率 | 当期红利指数归属 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 中国移动 600941 | [2.2012](https://static.cninfo.com.cn/finalpage/2026-05-29/1225336294.PDF) | [2.51](https://static.cninfo.com.cn/finalpage/2026-09-21/1225573518.PDF) | 4.7112 | 105.35 | 4.47% | 红利低波、红利低波100、央企红利、300红利 |
| 长江电力 600900 | [0.21](https://static.cninfo.com.cn/finalpage/2026-02-05/1224966232.PDF) | [0.79](https://static.cninfo.com.cn/finalpage/2026-07-10/1225416894.PDF) | 1.00 | 30.64 | 3.26% | 央企红利、红利质量 |
| 美的集团 000333 | [3.80](https://static.cninfo.com.cn/finalpage/2026-06-23/1225381921.PDF) | [0.50](https://static.cninfo.com.cn/finalpage/2026-11-24/1225684380.PDF) | 4.30 | 93.31 | 4.61% | 红利低波、红利低波100、300红利 |

## 复算示例

**工商银行 601398** 在窗口内有三次除息，税前每股分别为 [0.1414 元](https://static.cninfo.com.cn/finalpage/2025-12-09/1224857717.PDF)、[0.1689 元](https://static.cninfo.com.cn/finalpage/2026-05-07/1225279750.PDF) 和 [0.1511 元](https://static.cninfo.com.cn/finalpage/2026-10-15/1225604972.PDF)。合计 0.4614 元，除以 8.93 元收盘价得到 5.17%。第一笔自 2026-12-15 起移出统计区间。若只统计当年两笔就会得到不同结果。

**兔宝宝 002043** 的 [2025 年度及 2026 年一季度实施公告](https://static.cninfo.com.cn/finalpage/2026-05-26/1225328690.PDF) 同时列出每 10 股 1.32 元和 1.80 元，2026-06-01 合并除息。按两笔计共 0.312 元/股。加上[另一次 0.12 元](https://static.cninfo.com.cn/finalpage/2026-08-26/1225504373.PDF)后为 0.432 元，除以 14.68 元收盘价得到 2.94%。

## 日常更新的数据链路

1. `market.py` 与 `universe.py` 从中证指数下载上表中的 8 组样本，读取[腾讯行情](https://qt.gtimg.cn/q=sh601398)代码、交易日、价格、日涨跌幅、PE 与 PB。用[新浪不复权日线](https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh601398&scale=240&ma=no&datalen=280)核对收盘价，日线读取失败时改用东方财富日线。每次检查腾讯和实际采用的日线来源。样本文件日期与报价日期分别展示，样本日期不能晚于报价日或落后超过 10 个自然日。
2. `profiles.py` 使用[东方财富公司资料](https://emweb.eastmoney.com/)的 `RPT_F10_ORG_BASICINFO`，行业来自 `BOARD_NAME_1LEVEL`，企业性质来自 `ORG_FORM`。45 家公司实控人栏为“无”，保留原字段。本次快照有 111 家地方国企、74 家央企和 81 家民企，其他机构分类合计 18 家。
3. `dividends.py` 以[东方财富分红送配](https://data.eastmoney.com/yjfp/)的 `RPT_SHAREBONUS_DET` 读取实施分配与除权日、税前派息和送转，`verify.py` 独立读取[新浪财经分红配股](https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/601398.phtml)核对每一笔历史事件。按每股绝对误差 0.00000051 元兼容来源的小数位差异。只使用实施公告确认过的例外。东方财富漏项包括[中国海油特别股息](https://static.cninfo.com.cn/finalpage/2022-07-08/1213984602.PDF)、[恒源煤电临时分红](https://static.cninfo.com.cn/finalpage/2025-01-15/1222330950.PDF)等。来源日后补录同一笔时不重复相加。
4. `dividend_sources.json` 索引股票代码、公告日期与巨潮 PDF 编号，未收录的新日期通过[巨潮资讯](https://www.cninfo.com.cn/)查询。`audit_pdf.py` 对 TTM 内现金分红匹配 PDF 文本，保存页码、短摘录、公告金额与文件哈希。每笔金额和同一公告的总额都须匹配。可用 `Update.ps1 -RecheckPdf` 强制重新下载。本地核验记录复用时不会自动察觉同一 URL 的 PDF 被替换。
5. `update.py` 聚合分红并计算历史滚动股息率。收盘日、代码、金额或校验不一致时拒绝发布。快照按文件原子替换，第二份写入失败时尝试回滚第一份。`tests/test_update.py` 另以持有一股开始、正向累积现金和股数的方法复核每只股票的计算结果。

同日特别分红与普通分红合并的情形按公告合计纠正，如[宁德时代 2024 年实施公告](https://static.cninfo.com.cn/finalpage/2024-04-23/1219767154.PDF)。[宝丰能源差异化分红](https://static.cninfo.com.cn/finalpage/2026-04-22/1225136155.PDF)按普通中小股东适用金额统计。

本期全部 PDF 匹配采用程序提取和规则核验。较早的历史记录主要依靠两处结构化来源核验。未来除息、股本异动和数据源更正可能改变结果。按股息率选择股票时也应关注盈利、现金流与派息可持续性。
