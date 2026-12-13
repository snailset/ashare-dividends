[CmdletBinding()]
param([string]$DeployDir = 'E:\A股高股息', [switch]$Install)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:TEMP = 'D:\codex\ashare-dividends'
$env:TMP = $env:TEMP
$env:npm_config_cache = Join-Path $env:TEMP 'npm-cache'
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
$bundled = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin'
if (Test-Path "$bundled\node.exe") { $env:Path = "$bundled;$env:Path" }
& node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)"
if ($LASTEXITCODE -ne 0) { throw '需要 Node.js 20.19+ 或 22.12+。' }

if ($Install -or -not (Test-Path 'node_modules/vite/bin/vite.js')) {
    # 避免机器上旧 npm 自带的 Node 12。项目工具只放在当前目录。
    $cli = '.tools\package\bin\npm-cli.js'
    if (-not (Test-Path $cli)) {
        New-Item -ItemType Directory -Path '.tools' -Force | Out-Null
        $archive = Join-Path $env:TEMP 'npm-11.6.2.tgz'
        Invoke-WebRequest -UseBasicParsing 'https://registry.npmjs.org/npm/-/npm-11.6.2.tgz' -OutFile $archive
        if ((Get-FileHash -Algorithm SHA512 $archive).Hash -ne 'EE22B335FCBC95662CDF3AB8A053DAF045D9CF9C6DF6040D28965ABB707512B2C16FA6C5EEC049D34C74F78F390CEBD14F697919EADB97756564D4F9ECCC4954') {
            throw 'npm 归档校验未通过。'
        }
        tar.exe -xzf $archive -C .tools
        if ($LASTEXITCODE -ne 0) { throw 'npm 解压失败。' }
    }
    & node $cli ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw '安装前端依赖失败。' }
}
& node node_modules/typescript/bin/tsc --noEmit
if ($LASTEXITCODE -ne 0) { throw 'TypeScript 检查失败。' }
& node node_modules/vite/bin/vite.js build
if ($LASTEXITCODE -ne 0) { throw '构建失败。' }
if (-not (Test-Path 'dist/snapshot.js')) { throw '缺少初始快照，请先用 Update.ps1 -SourceOnly 更新。' }
New-Item -ItemType Directory -Path $DeployDir -Force | Out-Null
foreach ($file in 'app.js','app.css','snapshot.js','logo.svg','index.html') {
    Copy-Item -LiteralPath "dist\$file" -Destination $DeployDir -Force
}
$launcher = (Get-Content -LiteralPath 'scripts\update.cmd' -Encoding UTF8) -join [Environment]::NewLine
$launcher = $launcher.Replace('@@ROOT@@', $PSScriptRoot)
[IO.File]::WriteAllText((Join-Path $DeployDir '更新数据.cmd'), $launcher + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
Write-Output "已部署到 $DeployDir\index.html"
