@echo off
chcp 65001 >nul
title ListenTalk 一键启动器
cd /d "%~dp0"

echo ========================================================
echo   ListenTalk 开发环境一键启动（后端 + Tauri 2.0 桌面端）
echo ========================================================
echo.

if not exist ".env" (
    echo [提示] 未检测到 .env 文件，后端将以本地沙盒模式运行。
    echo        如需接入真实 Qwen / DeepSeek / 讯飞 API，可复制 .env.example 为 .env 并填入密钥。
    echo.
)

echo [1/2] 正在启动 Rust 商业后端 (http://127.0.0.1:8080)...
start "ListenTalk-Backend (Axum :8080)" cmd /k "chcp 65001 >nul && pnpm dev:server"

echo [2/2] 等待后端就绪后启动 Tauri 2.0 桌面客户端...
timeout /t 2 /nobreak >nul
start "ListenTalk-Client (Tauri 2.0)" cmd /k "chcp 65001 >nul && pnpm tauri:dev"

echo.
echo 已同时拉起后端和桌面客户端窗口！
echo 如需停止服务，直接关闭对应终端窗口或按 Ctrl+C 即可。
timeout /t 3 /nobreak >nul
