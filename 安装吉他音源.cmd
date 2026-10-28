@echo off
chcp 65001 >nul
cd /d "%~dp0"
python app\install_instruments.py
if errorlevel 1 (
  echo 音源安装未完成。请检查网络后重新运行；已下载的内容会保留。
  pause
  exit /b 1
)
echo 音源安装完成，刷新 TabLens 页面后即可选择。
pause
