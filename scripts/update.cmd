@echo off
chcp 65001 >nul
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "@@ROOT@@\Update.ps1" -DeployDir "%~dp0."
if errorlevel 1 (
    echo 更新失败，详情请见仓库 logs 文件夹。
    pause
    exit /b 1
)
echo 数据更新完成，请在浏览器刷新看板。
pause
