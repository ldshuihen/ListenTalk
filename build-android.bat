@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title ListenTalk 一键打包安卓 APK (ARM64)
cd /d "%~dp0"

echo ========================================================
echo   ListenTalk 安卓 ARM64 正式签名 APK 一键打包器
echo ========================================================
echo.

set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
set "NDK_HOME=%ANDROID_HOME%\ndk\26.3.11579264"
set "JAVA_HOME=D:\Program Files\Android\Android Studio\jbr"

if not exist "%NDK_HOME%\toolchains\llvm\prebuilt\windows-x86_64\bin\aarch64-linux-android24-clang.cmd" (
    echo [错误] 未找到 Android NDK: %NDK_HOME%
    pause
    exit /b 1
)

set "NDK_BIN=%NDK_HOME%\toolchains\llvm\prebuilt\windows-x86_64\bin"
set "CC_aarch64_linux_android=%NDK_BIN%\aarch64-linux-android24-clang.cmd"
set "AR_aarch64_linux_android=%NDK_BIN%\llvm-ar.exe"
set "CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER=%NDK_BIN%\aarch64-linux-android24-clang.cmd"
set "PATH=%JAVA_HOME%\bin;%NDK_BIN%;%PATH%"

echo [1/3] 切换 Cargo.toml 为 Android 动态库模式 (cdylib + staticlib)...
powershell -NoProfile -Command "(Get-Content 'apps\client\src-tauri\Cargo.toml' -Raw) -replace 'crate-type = \[\"rlib\"\]', 'crate-type = [\"staticlib\", \"cdylib\", \"rlib\"]' | Set-Content 'apps\client\src-tauri\Cargo.toml' -NoNewline"

echo [2/3] 正在编译前端 + Rust ARM64 并打包签名 APK...
call pnpm --filter @listentalk/client tauri android build --apk --target aarch64
set "BUILD_RC=%ERRORLEVEL%"

echo [3/3] 恢复桌面端 Cargo.toml 兼容配置 (rlib)...
powershell -NoProfile -Command "(Get-Content 'apps\client\src-tauri\Cargo.toml' -Raw) -replace 'crate-type = \[\"staticlib\", \"cdylib\", \"rlib\"\]', 'crate-type = [\"rlib\"]' | Set-Content 'apps\client\src-tauri\Cargo.toml' -NoNewline"

if not "%BUILD_RC%"=="0" (
    echo.
    echo [失败] 安卓打包失败，退出码: %BUILD_RC%
    pause
    exit /b %BUILD_RC%
)

set "APK_SRC=apps\client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
if not exist "dist-android" mkdir "dist-android"
copy /Y "%APK_SRC%" "dist-android\ListenTalk-v0.1.0-arm64-signed.apk" >nul

echo.
echo ========================================================
echo   打包成功！可直接传到手机安装：
echo   %CD%\dist-android\ListenTalk-v0.1.0-arm64-signed.apk
echo ========================================================
pause
