# Codex Powertools for Windows

Windows 桌面版 Codex 的本机用量插件。输入栏显示 **Token 用量、缓存命中率、输出速度**。悬停或点击任一数字可查看会话统计，沿曲线移动可读出单次请求的速度和缓存命中率。展开「更多统计」可看输入、输出、推理、工具调用与模型分布。有可用子任务记录时另列合计。

侧栏的 Powertools 可按日期、来源和模型筛选，提供热力图、模型分布、请求、错误和偏好设置。打开原生用量菜单时插件面板让位。此项目独立维护，与上游及客户端厂商无隶属关系。

## 构建与测试

使用 Windows x64、PowerShell 7.2 以上、Node.js 24 以上、.NET Framework 4.8、WebView2 Runtime 和 Visual Studio Build Tools 的桌面 C++ 工作负载。Windows SDK 需含 C++/WinRT 头文件。安装插件还需要已安装的 Windows Store 版 Codex 及其配套 CLI。

```powershell
./build.ps1
./test.ps1
./install.ps1 -StageOnly
```

首次构建下载三个固定版本的公开依赖，逐个校验大小和 SHA-256，再提取所需文件。已有下载缓存时可用 `./build.ps1 -Offline -OutputDirectory build-check`。每次构建使用空输出目录。测试通过临时合成记录和隐藏窗体验证实际生成的程序。测试输出保留在构建目录。

## 安装与使用

首次安装在 PowerShell 中执行 `./install.ps1`。脚本把编译结果放到当前用户的本地程序目录，注册本地插件市场和插件。已存在同名安装时脚本退出，保留现有文件。单独运行 `-StageOnly` 只在构建目录准备演练文件，不注册、不启动。脚本不需要管理员权限。

正常打开客户端并进入会话即可使用。插件在本地 MCP 初始化时挂载到桌面窗口。已有会话未重新加载插件时，可正常退出后再打开客户端。入口依赖客户端的可访问性树和插件加载时机。若标题不唯一、输入区空间不足或客户端布局变化，插件可能暂时隐藏。有完整统计记录后再看对应对话。脚本不改桌面快捷方式，不写开机启动项。

统计按客户端本机记录计算，缓存已含在输入内，推理已含在输出内。缓存命中率按累计缓存读取量除以累计输入量。输入栏速度取最近最多八个可计时请求的输出量除以总耗时，含首字等待。包含估算时显示 ≈。详情曲线取最近最多十四次可计时请求。API 参考费用按固定版本的社区价格表估算，不能当作实际账单。缺少模型或价格时可能不显示。

## 停用

可在客户端的插件管理中停用或移除 `codex-token-meter@codex-meter-local`。关闭客户端后插件界面也会退出。立即关闭本次加载的用量条可以运行以下命令。停用前重新初始化插件仍可再次加载。

```powershell
& "$env:LOCALAPPDATA\Programs\CodexTokenMeter\plugins\codex-token-meter-power\CodexMeterBar.exe" --stop
```

更多说明见 [数据与隐私](PRIVACY.md) 和 [第三方许可](THIRD-PARTY.md)。
