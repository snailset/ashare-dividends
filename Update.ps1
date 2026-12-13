[CmdletBinding()]
param(
    [string]$DeployDir = 'E:\A股高股息',
    [string]$PythonPath,
    [switch]$SourceOnly,
    [switch]$TestOnly,
    [switch]$RefreshHistory,
    [switch]$RecheckPdf
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:TEMP = 'D:\codex\ashare-dividends'
$env:TMP = $env:TEMP
$packageDir = Join-Path $PSScriptRoot '.packages'
$logDir = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Path $env:TEMP,$logDir -Force | Out-Null
$env:PYTHONUTF8 = '1'
$env:PYTHONPATH = $packageDir
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$mutex = [Threading.Mutex]::new($false, 'Local\AshareDividendsSnapshot')
try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
if (-not $locked) { throw '已有更新在运行。' }
try {
    $log = Join-Path $logDir ('update-' + (Get-Date -Format yyyy-MM) + '.log')
    Add-Content -LiteralPath $log -Value ("=== " + (Get-Date -Format o) + " ===") -Encoding UTF8
    function Invoke-DividendsPython {
        param([string[]]$Arguments)
        # Windows PowerShell 的转录默认漏掉原生子进程输出。把两个流都写入月度日志。
        $ErrorActionPreference = 'Continue'
        & $PythonPath -B @Arguments 2>&1 | ForEach-Object {
            $line = $_.ToString()
            if ($line -eq "System.Management.Automation.RemoteException") { $line = "" }
            Add-Content -LiteralPath $log -Value $line -Encoding UTF8
            Write-Output $line
        }
        if ($LASTEXITCODE -ne 0) { throw "操作失败，请查看 $log 。" }
    }
    if (-not $PythonPath) {
        $bundled = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
        if (Test-Path -LiteralPath $bundled) { $PythonPath = $bundled }
        else { $PythonPath = (Get-Command python.exe -ErrorAction Stop).Source }
    }
    & $PythonPath -B -c "import sys; sys.exit(sys.version_info < (3, 11))"
    if ($LASTEXITCODE -ne 0) { throw '需要 Python 3.11 或更高版本，可用 -PythonPath 指定。' }
    if (-not ((Test-Path "$packageDir\xlrd\__init__.py") -and (Test-Path "$packageDir\pypdf\__init__.py"))) {
        & $PythonPath -m pip install --disable-pip-version-check --no-cache-dir --upgrade --target $packageDir -r requirements.txt
        if ($LASTEXITCODE -ne 0) { throw '项目依赖安装失败，请检查 PyPI 网络连接。' }
    }
    if ($TestOnly) {
        Invoke-DividendsPython -Arguments @('-m','unittest','discover','-s','tests','-v')
    } elseif ($RecheckPdf) {
        Invoke-DividendsPython -Arguments @('scripts/audit_pdf.py','--force')
    } else {
        $params = @('scripts/update.py')
        if ($RefreshHistory) { $params += "--refresh-history" }
        if (-not $SourceOnly) { $params += @('--deploy', $DeployDir) }
        Invoke-DividendsPython -Arguments $params
    }

} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()

}
