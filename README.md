# 红利罗盘

本地浅色 A 股股息看板。双击 `E:\A股高股息\index.html` 打开，双击同目录的 `更新数据.cmd` 联网更新，成功后按 F5。浏览、筛选、保存自选和导出均可离线完成。查看原始公告需要联网。

| 位置 | 用途 |
| --- | --- |
| `E:\A股高股息` | 部署好的网页、数据快照与双击更新入口 |
| `D:\code\ashare-dividends` | 本地 Git 仓库、源码、脚本与说明 |
| `public\snapshot.js` | 仓库内的快照，和 E 盘网页使用同一份数据 |
| `audit\YYYY-MM-DD.json` | 按收盘日存放每笔分红的公告链接、页码、核验依据和 PDF 的 SHA-256 |
| `logs\update-YYYY-MM.log` | 联网更新与测试的月度日志，不纳入 Git |

## 看板用法

1. **看股息率。** 样本取自[中证红利指数官方成分表](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000922cons.xls)。每次重新读取名单，在当期 100 只样本内按实算股息率排序。覆盖范围不等同于全 A 股当日股息率前 100 名。样本中也可能包含最近一年零派息的股票。
2. **复核一只股票。** 点股票名称，查看股息率算式、历史每股派息和分红明细。勾选“仅计入 TTM”能逐笔对账，点“公告”看实施公告。目标股息率对应股价只是假定派息不变的算术结果。
3. **筛选与保存。** 点击环形图、行业条形图或列表的下拉框快速筛选。在“策略筛选”里可组合收益区间、分红记录、企业性质、行业、PE、PB 等条件。勾选“保存到策略库”并命名，以后在“策略库”应用、修改或删除。示例策略只用于演示条件组合。
4. **关注变化。** 点击星标建立“我的自选”。自选代码和策略存在当前浏览器的本地存储中，请尽量固定同一浏览器、同一文件路径。清理站点数据、无痕模式或更换浏览器可能导致记录丢失。调出样本的自选股显示提醒，暂停行情追踪。
5. **查日历与导出。** “分红日历”区分已公告待除息和历史除息，仅覆盖已获取的实施方案。列表的“导出 CSV”导出当前筛选的全部页，附计入日期、每股金额和未来 30 天移出提示。时钟图标表示近期有派息将移出滚动区间，策略中可以排除这类股票。

## 数据口径

设 D 为统一收盘日。最近 12 个月取 **上年同日之后至 D 当天**，以前一年的 2 月 28 日作为闰日的对应日。

- 以除权除息日计入已实施税前现金，单位是人民币元/股。每 10 股派息先除以 10。同日多个报告期分别计入，同日公告总额与各笔之和只计一次。特别、临时及中期分红均按实际除息日纳入。预案与将来除息的方案不计入。
- 有送股或转增时，把每笔现金除以从该笔当日到 D 的累计送转倍数，折合到期末每股。送转股本身不算现金。未对配股、合并、拆股等其他特殊股本事件做额外调整，遇到这类公司要结合公告复核。
- **TTM 股息率 = 近 12 个月折算后的每股现金合计 ÷ D 日不复权收盘价 × 100%。** 金额与股息率展示有舍入，筛选和排序使用更高精度。区间含下限、不含上限。日涨跌幅采用腾讯行情的公布值，近 30 日折线为最近 30 个交易日不复权收盘价，颜色按区间首尾比较。
- 图表按当前名单和筛选结果，回算过去一年各交易日的股息率中位数。当日无报价的股票不参加该日中位数计算。这条线不体现历史成分更替，不能用作指数收益回测。年度派息按除息自然年汇总，按当年末股本口径展示，连续年数最多统计最近 5 个完整自然年。
- 企业性质来自东方财富 F10 机构分类。央企含央企子公司和中央金融企业，国企汇总央企、地方国企及其他国企。实控人和控股股东单列，分类标签不能代替控制权认定。PE 为滚动市盈率，PB 为市净率，设定估值上限时会排除对应指标非正或缺失的股票。

股票除息时间前后移动，可能让同一滚动窗口覆盖两期年度分红或一笔都没有。历史分红、高股息率和低估值都不保证未来收益。请以最新公司公告为准。

## 更新与定时运行

更新数据无需重新构建页面。常用命令可以在 Windows PowerShell 或 PowerShell 7 中运行。`RemoteSigned` 仅用于当前脚本进程，全局执行策略保持不变。

```powershell
Set-Location 'D:\code\ashare-dividends'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Update.ps1
```

- 建议在交易日收盘后、当日数据源均已更新时运行。北京时间周一至周五 09:15 至 15:15 前会拒绝更新，避免把盘中价格当成收盘价。休市日可能仍返回上一交易日。页面右上角的收盘日期才是计算基准。
- 更新会检查样本数量、行情日期、价格一致性、分红双源对账和本期公告。已核验且各项字段未变的公告直接复用核验记录。出现缺失、冲突、网络异常或新 PDF 版式无法识别时停止发布，保留上一份网页。先查看月度日志，稍后重试。持续报错时按日志中的股票代码、日期和链接查公告。
- `-SourceOnly` 仅更新仓库快照。`-RecheckPdf` 对当前快照的本期分红重新下载全部 PDF 核验。`-TestOnly` 运行离线单元测试。`-PythonPath` 可指定 Python 3.11 或更新版本。
- 初次交付未注册计划任务。需要时，下面的命令会在 Windows 任务计划程序中登记周一至周五 18:30 更新。使用当前用户权限，需要当时电脑处于开机、登录和联网状态。脚本不保管密码，任务不唤醒睡眠中的电脑。

```powershell
Set-Location 'D:\code\ashare-dividends'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Schedule.ps1 -Action Enable -At 18:30
```

查看状态或取消时，分别运行下列对应的一行。改时间时用新的 `-At` 值再次启用。

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Schedule.ps1 -Action Status
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Schedule.ps1 -Action Disable
```

## 开发与复现

前端采用 React、TypeScript、Vite 和 Lucide 图标。Vite 构建成普通脚本与 CSS，支持 `file://`，没有远程字体或 CDN 运行依赖。调研了 [AKShare](https://github.com/akfamily/akshare) 和 [cnbankinvest](https://github.com/jintok/cnbankinvest) 等开源项目。为保留公告级追溯，采集端用 Python 直接解析公开接口，依赖 `xlrd` 和 `pypdf`。

```powershell
Set-Location 'D:\code\ashare-dividends'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Update.ps1 -TestOnly
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Build.ps1
```

- PowerShell 脚本优先使用本机 Codex 自带的 Python 和 Node，缺失时使用系统环境。Python 包按 `requirements.txt` 安装到仓库 `.packages`。前端推荐 Node.js 22.12+ 或 24，初次构建按锁文件安装依赖。`Build.ps1 -Install` 可重装依赖。已有合适的 Node 和 npm 时也可用 `npm ci`、`npm run dev`、`npm run build`。本机原有的 Node 12 不适用。
- `Build.ps1` 把 `dist` 中的页面和当前仓库快照部署到 E 盘。只在改动前端或首次部署时需要。网页更新入口指向此仓库，移动仓库后要重建入口，并检查计划任务路径。
- `tests/site.cjs` 需要 Playwright 和本机 Edge，可用 `node tests/site.cjs "E:\A股高股息\index.html"` 进行隔离浏览器测试。安装 Playwright 非日常使用所需。源码采集脚本位于 `scripts`，界面位于 `src`。
- 对账过程、例外处理和首次快照的复算示例见 [数据核验记录](DATA.md)。公开网站接口、文件格式和分类可能变化，程序无法消除所有源数据误差。此仓库仅用于本地研究，更新不会自动提交 Git。
