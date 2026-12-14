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
| 名单与行情 | 284 个唯一代码，腾讯收盘价与独立日线相符，全历史含 1,266,414 条逐日收盘和股息率 |
| 2021-01-01 至收盘日 | 2,250 笔已除权除息记录，包括 2,248 笔现金分红及 2 笔纯送转 |
| 2025-12-11 之后至 2026-12-11 含当天 | 283 家公司有 498 笔现金分红，另 1 家没有现金分红 |
| 公告核验 | 496 份实施公告，498 笔均匹配代码、登记日、除息日和税前派息。见[逐笔核验依据](audit/2026-12-11.json) |
| 股票池统计 | 股息率中位数为 4.01%，218 只达到 3%，144 只达到 4%，73 只达到 5% |
| 尚未计入的 6 笔未来分红 | 建设银行、南钢股份、贵州轮胎、伊利股份、重庆啤酒、贵州茅台 |

## 上市以来的归档与复算

本次 284 只股票均核对到各自上市首日，最早为平安银行前身的 1991-04-03，最早现金除息日为 1991-05-02。全体历史共有 5,539 条分配，含 5,403 笔已除息现金、130 笔纯送转和 6 笔未来分红。每只股票的起止区间见 [逐股覆盖表](data/coverage.csv)。已知 6 笔未来分红的发放日按巨潮公告核对，目前均与除息日相同。日期估计另见持仓说明。

| 股票 | 上市首日 | 有报价交易日 | 最早现金除息日 |
| --- | --- | ---: | --- |
| 平安银行 000001 | 1991-04-03 | 8,539 | 1991-05-02 |
| 长江电力 600900 | 2003-11-18 | 5,179 | 2004-06-01 |
| 美的集团 000333 | 2013-09-18 | 3,153 | 2014-04-30 |
| 中国移动 600941 | 2022-01-05 | 1,196 | 2022-06-01 |

1. 首次校验使用新浪、搜狐、腾讯和东方财富等行情源。共有 1,995 笔价格修正、54 条补录，合计 1,262,814 条有至少两源一致支持。其余 3,600 条均早于 2019 年，其中 3,403 条仅有新浪、115 条来源分歧、82 条涉及拆股前报价，保留新浪原价并在曲线中提示。各种来源可能共享底层数据。详见 [价格复核方法与逐项清单](audit/price-history/README.md)。脚本会保留已核实的更正，不会在每次刷新时重做所有历史价格的跨平台对照。
2. 同一证券换代码时，招商港口接续原 000022，上海医药接续原 600849。报价和派息可能反映重组前业务。北交所同力股份自 2021-02-22 精选层挂牌起算。档案外的 10 条上市前分配和同力股份 171 条更早交易记录另存于 `audit/prelisting.json.gz`，不参与 A 股曲线。
3. 截至 2020 年底的 3,283 条分配，按同一股票和除权日合计得到 3,282 组，已按新浪历史和实施公告复核。其中 3,014 条带公告链接，269 条只有逐股资料等来源。按公告补入 9 笔股改同期实施的全体股东分配，剔除定向对价。包括[长江电力 2005 年实施公告](https://static.cninfo.com.cn/finalpage/2005-08-09/15741098.PDF)。特别派息按同日合计，如[中国平安](https://static.cninfo.com.cn/finalpage/2018-05-31/1205017466.PDF)和[中国铝业](https://static.cninfo.com.cn/finalpage/2007-10-17/33733561.PDF)。
4. 完整日线用新浪 20,000 根不复权报价接口，首日按东财上市日核验。滚动窗口的起止都取各个交易日自己的日历边界。每次派息进入或滚出、送转变动时重新折算每股现金，每个交易日再除以当天收盘。档案中 `cashSteps` 存分子变动，`yieldHistory` 保存以百分数表示的数值。未上市、停牌及没有行情的日期不补零。上市初期未满一年时仅使用上市以来已记录的派息。
5. `tests/test_history.py` 按各日交易日期查找当时窗口，从持有一股开始正向收息和增股，独立核对全部 1,266,414 条日线以及网页与压缩档一致性。测试通过说明计算符合已归档数据，不能排除原始来源共同漏报。其他配股、换股和面值变更未按送转统一调整。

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
4. `dividend_sources.json` 索引股票代码、公告日期与巨潮 PDF 编号，未收录的新日期通过[巨潮资讯](https://www.cninfo.com.cn/)查询。`audit_pdf.py` 对 TTM 内现金分红匹配 PDF 文本，保存页码、短摘录、公告金额与文件哈希。每笔金额和同一公告的总额都须匹配。可用 `./deploy.sh recheck-pdf` 强制重新下载。本地核验记录复用时不会自动察觉同一 URL 的 PDF 被替换。
5. `update.py` 聚合分红并计算历史滚动股息率。收盘日、代码、金额或校验不一致时拒绝发布。按文件原子替换，写入异常时逆序恢复已改动的本期审计记录、逐股档案、覆盖表和快照。`tests/test_update.py` 另以持有一股开始、正向累积现金和股数的方法复核每只股票的计算结果。

新入池股票首次补档时，`legacy_dividends.py` 和 `legacy_check.py` 按除权日核对 2020 年及以前的分配。未核实的缺失日期或金额差异会阻止发布。常见例外按原始公告逐笔处理。

- [融捷股份业绩补偿](https://static.cninfo.com.cn/finalpage/2019-10-22/1206998216.PDF)由重组承诺方支付。[万鸿集团](https://static.cninfo.com.cn/finalpage/2011-09-01/59907184.PDF)和[中炬高新](https://static.cninfo.com.cn/finalpage/2006-05-12/17065829.PDF)的股改对价只发给流通股股东。这些记录不计入普通分红或送转。
- [江铃汽车中期特别派息](https://static.cninfo.com.cn/finalpage/2018-03-20/1204488117.PDF)按 2018-03-27 除息、每股税前 2.317 元补录，来源已有相同记录时只计一次。
- [紫江企业](https://static.cninfo.com.cn/finalpage/2009-12-24/57431668.PDF#page=19)和[中炬高新](https://static.cninfo.com.cn/finalpage/2015-03-05/1200670975.PDF#page=6)在配股后实施送转，按公告中的股本变动核实每股比例。

同日特别分红与普通分红合并的情形按公告合计纠正，如[宁德时代 2024 年实施公告](https://static.cninfo.com.cn/finalpage/2024-04-23/1219767154.PDF)。[宝丰能源差异化分红](https://static.cninfo.com.cn/finalpage/2026-04-22/1225136155.PDF)按普通中小股东适用金额统计。

本期全部 PDF 匹配采用程序提取和规则核验。较早的历史记录主要依靠两处结构化来源核验。未来除息、股本异动和数据源更正可能改变结果。按股息率选择股票时也应关注盈利、现金流与派息可持续性。
