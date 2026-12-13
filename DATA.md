# 数据核验记录

## 2026-12-11 收盘快照

2026-12-13 采集。以[中证红利官方成分文件](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000922cons.xls)中的 2026-12-11 名单为准，共 100 只，覆盖 23 个行业。首次原表保存在 [audit/000922-2026-12-11.xls](audit/000922-2026-12-11.xls)，避免官网滚动更新后无法复查。

| 项目 | 检查结果 |
| --- | --- |
| 名单与行情 | 100 个唯一代码。腾讯、新浪、东方财富的当日收盘价均一致 |
| 走势 | 新浪和东方财富近一年 243 个交易日、24,300 个收盘价一致 |
| 2021-01-01 至收盘日 | 784 笔已除权除息记录，包括 783 笔现金分红及 1 笔纯转增 |
| 2025-12-11 之后至 2026-12-11 含当天 | 99 家公司有 165 笔现金分红，另 1 家没有现金分红 |
| 公告核验 | 164 份实施公告，165 笔均匹配代码、登记日、除息日和税前派息。见[逐笔核验依据](audit/2026-12-11.json) |
| 股票池统计 | 股息率中位数 4.36%，34 只股息率至少为 5%。使用各股等权的横截面统计 |
| 未计入的未来分红 | 建设银行 2026-12-14、[南钢股份 2026-12-15](https://static.cninfo.com.cn/finalpage/2026-12-09/1225714122.PDF) |

## 复算示例

**工商银行 601398** 在窗口内有三次除息，税前每股分别为 [0.1414 元](https://static.cninfo.com.cn/finalpage/2025-12-09/1224857717.PDF)、[0.1689 元](https://static.cninfo.com.cn/finalpage/2026-05-07/1225279750.PDF) 和 [0.1511 元](https://static.cninfo.com.cn/finalpage/2026-10-15/1225604972.PDF)。合计 0.4614 元，除以 8.93 元收盘价得到 5.17%。第一笔自 2026-12-15 起移出统计区间。若只统计当年两笔就会得到不同结果。

**兔宝宝 002043** 的 [2025 年度及 2026 年一季度实施公告](https://static.cninfo.com.cn/finalpage/2026-05-26/1225328690.PDF) 同时列出每 10 股 1.32 元和 1.80 元，2026-06-01 合并除息。按两笔计共 0.312 元/股。加上[另一次 0.12 元](https://static.cninfo.com.cn/finalpage/2026-08-26/1225504373.PDF)后为 0.432 元，除以 14.68 元收盘价得到 2.94%。

## 日常更新的数据链路

1. `market.py` 从中证指数下载 000922 样本，读取[腾讯行情](https://qt.gtimg.cn/q=sh601398)代码、交易日、价格、日涨跌幅、PE 与 PB。用[新浪不复权日线](https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh601398&scale=240&ma=no&datalen=280)核对收盘价，日线读取失败时改用东方财富日线。每次检查腾讯和实际采用的日线来源。样本文件日期与报价日期分别展示，样本日期不能晚于报价日或落后超过 10 个自然日。
2. `profiles.py` 使用[东方财富公司资料](https://emweb.eastmoney.com/)的 `RPT_F10_ORG_BASICINFO`，行业来自 `BOARD_NAME_1LEVEL`，企业性质来自 `ORG_FORM`。23 家公司实控人栏为“无”，保留原字段。初始快照按归类为 53 家地方国企、18 家央企、26 家民企、2 家其他、1 家外资。
3. `dividends.py` 以[东方财富分红送配](https://data.eastmoney.com/yjfp/)的 `RPT_SHAREBONUS_DET` 读取实施分配与除权日、税前派息和送转，`verify.py` 独立读取[新浪财经分红配股](https://vip.stock.finance.sina.com.cn/corp/go.php/vISSUE_ShareBonus/stockid/601398.phtml)核对每一笔历史事件。按每股绝对误差 0.00000051 元兼容来源的小数位差异。只使用实施公告确认过的例外。东方财富漏项包括[中国海油特别股息](https://static.cninfo.com.cn/finalpage/2022-07-08/1213984602.PDF)、[恒源煤电临时分红](https://static.cninfo.com.cn/finalpage/2025-01-15/1222330950.PDF)等。来源日后补录同一笔时不重复相加。
4. `dividend_sources.json` 索引股票代码、公告日期与巨潮 PDF 编号，未收录的新日期通过[巨潮资讯](https://www.cninfo.com.cn/)查询。`audit_pdf.py` 对 TTM 内现金分红匹配 PDF 文本，保存页码、短摘录、公告金额与文件哈希。每笔金额和同一公告的总额都须匹配。可用 `Update.ps1 -RecheckPdf` 强制重新下载。本地核验记录复用时不会自动察觉同一 URL 的 PDF 被替换。
5. `update.py` 聚合分红并计算历史滚动股息率。收盘日、代码、金额或校验不一致时拒绝发布。快照按文件原子替换，第二份写入失败时尝试回滚第一份。`tests/test_update.py` 另以持有一股开始、正向累积现金和股数的方法复核每只股票的计算结果。

本期全部 PDF 匹配采用程序提取和规则核验。较早的历史记录主要依靠两处结构化来源核验。未来除息、股本异动和数据源更正可能改变结果。按股息率选择股票时也应关注盈利、现金流与派息可持续性。
