<div align="center">
  <h1>ChatGPT Codex PowerTools for Windows</h1>
  <p><strong>Windows 版 Codex 桌面端本地增强插件 · Local Enhancement Plugin for ChatGPT &amp; Codex Desktop</strong></p>
  <p>Real-time Token Usage · Prompt Cache Hit Rate · Output Speed (tok/s) · Weekly Quota Ring · Session Beam &amp; Sidebar Monitor · Full-Text Search · File Preview · Offline Translation · Multi-Device Sync</p>
  <p>v2.1.1 | MIT License | Windows x64 | Release &amp; Source | Local-First</p>
  <p>
    <a href="#for-ai-agents">AI Agent 安装</a> ·
    <a href="#english-overview">English Overview</a> ·
    <a href="#主要功能">主要功能</a> ·
    <a href="#安装与验证">安装与验证</a> ·
    <a href="#输入栏与会话详情">输入栏与详情</a> ·
    <a href="#侧栏与周期统计">侧栏与统计</a> ·
    <a href="#数据与可选服务">数据与隐私</a> ·
    <a href="PRIVACY.md">PRIVACY</a> ·
    <a href="THIRD-PARTY.md">THIRD-PARTY</a>
  </p>
</div>

[![CI](https://github.com/echoes666/chatgpt-codex-powertools/actions/workflows/ci.yml/badge.svg)](https://github.com/echoes666/chatgpt-codex-powertools/actions/workflows/ci.yml)
[![HOL Plugin Scanner](https://github.com/echoes666/chatgpt-codex-powertools/actions/workflows/hol-plugin-scanner.yml/badge.svg)](https://github.com/echoes666/chatgpt-codex-powertools/actions/workflows/hol-plugin-scanner.yml)
[![Latest Release](https://img.shields.io/github/v/release/echoes666/chatgpt-codex-powertools?label=Latest%20Release)](https://github.com/echoes666/chatgpt-codex-powertools/releases/latest)
[![License MIT](https://img.shields.io/badge/license-MIT-157A67)](LICENSE)
[![Windows x64](https://img.shields.io/badge/Windows-x64-1769aa)](#build-from-source)

[GitHub Pages](https://echoes666.github.io/chatgpt-codex-powertools/) · [Security](https://github.com/echoes666/chatgpt-codex-powertools/blob/main/SECURITY.md) · [Privacy](PRIVACY.md) · [llms.txt](https://github.com/echoes666/chatgpt-codex-powertools/blob/main/llms.txt)

PowerTools 是适用于 **Windows 版 Codex 桌面端**（ChatGPT Desktop / Codex App）的独立开源社区增强插件，沿用客户端现有的 ChatGPT 登录。在输入栏实时查看当前会话的 Token 用量、缓存命中率与输出速度，在侧栏查看周额度周期、用量热力图、会话运行状态与全文检索。本项目与 OpenAI 无隶属关系。

> **Local-first &amp; transparent:** 用量与额度默认仅读取本机已有记录，不上传聊天正文、不转发登录令牌、不自动切换账号、不修改全局权限。启用多设备统计、外部服务或备份前，请先阅读 [数据与隐私](PRIVACY.md)。

| 想查看 | 在哪里看 |
| --- | --- |
| 当前会话的 Token 用量、缓存命中率和输出速度 | 看输入栏的两排三列数字。悬停或点击任一列可查看单次请求曲线和模型分布。 |
| 还剩多少额度、何时重置 | 点击空白输入框查看右上角的剩余百分比。侧栏「Powertools → 额度」显示重置时间和历史曲线。 |
| 本次周周期用了多少 | 打开侧栏「Powertools → 概览」。首次从最近的周额度重置时刻开始统计，之后恢复上次筛选。 |
| 哪些会话仍在工作或等待确认 | 查看原生侧栏的会话流光，或右键「Powertools」打开会话监控。 |
| 之前在哪轮对话中提到过某个词 | 在插件面板内按 `Ctrl+F` 或 `Ctrl+K` 搜索提问、公开阶段和回复。 |

---

## Comparison Matrix

| Feature | PowerTools inside Codex | Standalone tray-only tracker |
| --- | --- | --- |
| Live Token / Cache / tok/s | Beside the composer | Separate tray or window |
| WebGL session beam | On visible sidebar rows, with SVG fallback | Outside the sidebar |
| Full-text search and local file preview | Integrated reader and preview panel | Depends on the app |
| Offline EN ↔ ZH | Optional source build with language packs | Depends on the app |
| No `app.asar` patching | Yes, uses Windows accessibility and overlays | Possible without patching |
| Zero telemetry | Yes, optional network features are user-initiated | Check the provider’s policy |
| SHA-256-verified Windows installer | Yes, for packaged releases | Depends on distribution |

The comparison describes where the UI runs. External tools vary in features and privacy practices.

## Quick Install (Prebuilt Release — Recommended)

Windows x64 · Microsoft Store Codex desktop app and CLI · Node.js 24+ on PATH · .NET Framework 4.8 · WebView2 Runtime. Windows PowerShell 5.1 works without Visual Studio Build Tools or PowerShell 7.

Option A uses the [bootstrap script](https://github.com/echoes666/chatgpt-codex-powertools/blob/main/scripts/quick-install.ps1) from the current main branch. It downloads the latest [release](https://github.com/echoes666/chatgpt-codex-powertools/releases/latest), checks the ZIP against its SHA256SUMS.txt before extraction, then runs the bundled installer. The checksum detects corruption. Both files come from the same publisher. For independent build provenance verification use `gh attestation verify <zip> --repo echoes666/chatgpt-codex-powertools` with the downloaded archive.

预编译包可在 Windows 自带的 PowerShell 5.1 中安装。若尚无包含 ZIP 和校验文件的发布版，或需要中英离线翻译，请用下方[源码构建](#build-from-source)。已有安装目录不会被覆盖。

### Option A · Windows PowerShell

The first two lines save the script for review. The remaining commands stage the release, then install it. The execution policy option applies only to each child process.

```powershell
$installer = Join-Path $env:TEMP 'chatgpt-codex-powertools-quick-install.ps1'
Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/echoes666/chatgpt-codex-powertools/main/scripts/quick-install.ps1' -OutFile $installer -ErrorAction Stop
powershell -NoProfile -ExecutionPolicy Bypass -File $installer -StageOnly
if ($LASTEXITCODE) { throw 'Staging failed' }
powershell -NoProfile -ExecutionPolicy Bypass -File $installer
```

### Option B · GitHub CLI for automation

This path uses one release download and no script from main. The ZIP contains the installer and its build files at the same level, so both commands use `-BuildDirectory .`. For a dry run, omit the second install command.

```powershell
$dir = Join-Path $env:TEMP ('powertools-release-' + [guid]::NewGuid().ToString('N'))
gh release download --repo echoes666/chatgpt-codex-powertools --pattern 'chatgpt-codex-powertools-*-win-x64.zip' --pattern 'SHA256SUMS.txt' --dir $dir
if ($LASTEXITCODE) { throw 'Download failed' }
$zips = @(Get-ChildItem -LiteralPath $dir -Filter '*.zip' -File)
if ($zips.Count -ne 1) { throw 'Expected one ZIP' }
$zip = $zips[0]
$sum = @(Get-Content -LiteralPath "$dir/SHA256SUMS.txt" -ErrorAction Stop)
$hash = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256 -ErrorAction Stop).Hash
if ($sum.Count -ne 1 -or $sum[0] -cne ($hash.ToLowerInvariant() + '  ' + $zip.Name)) { throw 'Checksum mismatch' }
Expand-Archive -LiteralPath $zip.FullName -DestinationPath "$dir/package" -ErrorAction Stop
Push-Location -LiteralPath "$dir/package" -ErrorAction Stop
try {
    ./install.ps1 -BuildDirectory . -StageOnly
    ./install.ps1 -BuildDirectory .
} finally { Pop-Location }
```

### For AI Agents

From a checkout, these commands allow a separate staging check and installation. The saved script also accepts `-Version <tag>`, `-Repo <owner/repository>`, or a local pair `-LocalZip <zip> -LocalChecksums <file>`. Only a trusted repository or archive is appropriate because the installer executes code from it.

```powershell
./scripts/quick-install.ps1 -StageOnly
```

Expected: `Staging verified. No plugin registration or UI launch.` Temporary staging files are removed. A checksum error stops installation.

```powershell
./scripts/quick-install.ps1 -NoAttach
codex plugin list -m codex-meter-local --json
```

Expected: `Registered and verified codex-token-meter@codex-meter-local <version>.` The matching entry in `installed` has `enabled` and `installed` set to true. `-NoAttach` skips immediate attachment. If the CLI is outside PATH, use its full executable path for CLI commands and `-CodexExecutable` for installation. `-InstallRoot` requires a new directory and cannot be combined with `-StageOnly`.

Uninstall and check registration from the CLI:

```powershell
codex plugin remove codex-token-meter@codex-meter-local --json
codex plugin list -m codex-meter-local --json
```

The plugin should no longer be installed. The marketplace and installation directory remain. If unused, the marketplace can be unregistered with `codex plugin marketplace remove codex-meter-local`.

### Package layout

The [manifest](plugin/.codex-plugin/plugin.json) describes the assembled plugin. `scripts/icon.ps1` generates `assets/logo.png` during the build. Installation writes the local `.mcp.json` and replaces the release’s `node-runtime.txt` placeholder with the resolved Node executable. The marketplace’s relative path resolves inside the installation directory. A source checkout alone is incomplete.

---

## English Overview

**ChatGPT Codex PowerTools for Windows** is an independent, MIT-licensed, local-first enhancement plugin for the **OpenAI Codex desktop app on Windows** (Microsoft Store edition). It reuses your existing ChatGPT sign-in and adds power-user observability, search, navigation, and productivity tools without telemetry or cloud lock-in.

### Key Features

- **Composer Token Meter (Token / Cache / tok/s):** Two-row, three-column live strip next to the composer showing cumulative token usage, prompt cache hit rate, and rolling output speed (tokens per second over the last 8 timed requests). Hover or click for per-request charts, model breakdown, reasoning/tool counts, and subagent summaries.
- **Quota Ring &amp; Weekly Cycle Tracker:** Focus an empty composer to see remaining quota percentage and cycle label without cluttering active typing. Dedicated **Quota** and **Overview** pages show reset timers, usage heatmaps, model/project breakdowns, reference cost estimates, and Pro Max weekly-only handling.
- **Working Beam &amp; Sidebar Session Monitor:** Native WebGL shader beam (with SVG fallback) follows the ChatGPT light/dark theme and accent color, highlighting active, waiting-for-input, and approval-pending conversations across the sidebar and monitor panel.
- **Full-Text Session Search &amp; Reading Tools:** Search prompts and replies (`Ctrl+F` / `Ctrl+K`), browse turn-by-turn, copy/edit drafts without mutating native history, branch sessions, rename threads, view recent tool activity summaries, and export Markdown.
- **Local File Preview &amp; Draft Helpers:** Preview `.xlsx`, `.csv`, `.tsv`, `.docx`, static `.html`, `.md`, and plain text locally with quote-to-draft support; optional draft suggestions (`Tab`), local prompt polish (`Alt+Shift+E`), and long-paste-to-`.txt` attachment conversion.
- **Optional Offline Translation (EN ↔ ZH):** CPU-local bidirectional translation via Argos OPUS-MT (`CTranslate2` + `SentencePiece`) with glossary support, bilingual progress display, and strictly opt-in automatic renaming of eligible new threads. Never falls back to cloud APIs.
- **Optional Multi-Device Stats &amp; Backup:** Manually export/import redacted usage snapshots (no message bodies, session IDs, project names, or local paths) via shared folders, OpenSSH SFTP, or previewed WebDAV backups.
- **Safe by Design:** Read-only local SQLite/log indexing, isolated WebView2 InPrivate UI with external requests blocked, DPAPI encryption for saved preferences/filters/credentials, pinned &amp; SHA-256-verified dependencies during build, and explicit opt-in for any network action or read-only subtask.

### What It Does NOT Do

- Does **not** collect telemetry, phone home, or upload conversations.
- Does **not** expose or forward your ChatGPT/Codex auth tokens to custom endpoints.
- Does **not** auto-switch accounts, auto-approve permissions, or modify global Codex permissions.
- Does **not** silently fall back to cloud LLMs when offline translation models are missing.
- Keeps generated binaries out of the source tree. The build verifies pinned third-party downloads.

---

## 主要功能

- **实时输入栏统计**：在输入框旁显示 Token 用量、缓存命中率与输出速度（tok/s），悬停/点击展开单次请求曲线、模型分布与子任务汇总。
- **周额度环与周期统计**：提供「概览」「请求事件」「错误事件」「额度」「价格」「设置」六个页面，支持「本次周期 / 近 7 天 / 本周 / 自定义日期」、热力图、项目打码与参考费用估算（16 种币种汇率可选）。
- **原生侧栏流光与会话监控**：基于 WebGL（SVG 回退）默认跟随 ChatGPT 明暗与强调色，标出工作中、等待输入与等待审批的可见会话。
- **全文检索与会话阅读**：支持按轮浏览、搜索历史对话、编辑副本、分支、改名与导出 Markdown（默认不含原始命令、参数或工具输出）。
- **本地文件预览与草稿增强**：支持 XLSX、CSV、TSV、DOCX、静态 HTML、Markdown 与纯文本预览并「引用到草稿」；支持长文本转临时附件与草稿快捷键整理。
- **可选中英离线翻译**：通过 Argos OPUS-MT（CTranslate2 + SentencePiece）在本机 CPU 完成中英互译与可选新会话自动译名，缺包时不回退云端。
- **可选多设备汇总与备份**：支持脱敏统计快照导入导出、共享目录、Windows OpenSSH SFTP 以及提交前可预览的 WebDAV 备份。
- **主题与外观定制**：支持 6 组设置分类、字体/字重、紧凑排版、阅读器气泡、动画帧率上限与受限本地自定义 CSS。

---

## 安装与验证

### Build from Source

Source builds require 64-bit PowerShell 7.2+, Visual Studio C++ Build Tools and the Windows SDK with C++/WinRT in addition to the runtime requirements.

### 环境要求

- Windows x64，Microsoft Store 版 Codex 桌面端及其配套 CLI。
- 64 位 PowerShell 7.2 或更高版本、Node.js 24 或更高版本、.NET Framework 4.8 和 WebView2 Runtime。
- Visual Studio Build Tools 的桌面 C++ 工作负载，以及包含 C++/WinRT 头文件的 Windows SDK。

### 从源码构建

下载并解压源码，或克隆本仓库：

```powershell
git clone https://github.com/echoes666/chatgpt-codex-powertools.git
cd chatgpt-codex-powertools
```

在包含 `build.ps1` 的目录打开 PowerShell 7，依次执行以下命令。每一步成功后再继续。

```powershell
./build.ps1
./test.ps1
./install.ps1 -StageOnly
```

1. 构建脚本下载固定版本的公开依赖，核对文件大小和 SHA-256，再提取所需文件。默认输出到 `build`，目录非空时会停止。
2. 测试脚本使用合成数据，结果保存在构建目录。通过后显示 `Tests passed.`。
3. 安装演练检查待安装的文件。看到 `Staging verified.` 表示演练通过，此时尚未注册插件或启动界面。

已有完整依赖缓存时，可用 `./build.ps1 -Offline -OutputDirectory build-check` 构建到新的空目录。使用自定义构建目录时，测试和安装命令都需加上对应的 `-BuildDirectory build-check`。指定缓存目录可用 `-Downloads`。

如需中英离线翻译，请先准备 Python 3.11 或更高版本、CTranslate2 和 SentencePiece，将第一步改为 `./build.ps1 -WithOfflineLanguage`。构建时会获取并校验两个方向的 Argos OPUS 模型。语言包单独安装，翻译在本机使用 CPU。

### 首次安装

```powershell
./install.ps1
```

安装脚本在当前用户的本机程序目录中安装文件，注册本地插件市场和插件，并核对启用状态及版本。若只想检查安装内容，请停在上一步的 `-StageOnly`。`-NoAttach` 仍会注册插件。看到 `Registered and verified` 后，正常打开 Codex 并进入会话即可。安装目标已存在时，脚本会退出并保留原文件。脚本不改变桌面快捷方式或添加开机启动项。

**检查是否加载。** 进入有用量记录的会话，查看侧栏是否出现「Powertools」，再悬停输入栏中的任一列。插件在本地 MCP 初始化时自动加载，无需专用快捷方式。若当前窗口尚未加载，可正常退出并重新打开 Codex。

若侧栏能打开但输入栏没有数字，先检查输入框是否有足够空间、会话是否已有可读记录。标题不能唯一匹配或客户端布局改变时，插件也可能隐藏部分内容。

---

## 输入栏与会话详情

用量条按**两排三列**显示，只有文字和数字。上排为 Token、缓存、tok/s，下排为当前会话的对应数值。窗口变窄时会缩短数字，优先给输入区和原生按钮留空间。

| 指标 | 计算方式 |
| --- | --- |
| Token 用量 | 累计输入与输出之和。缓存读取已计入输入，推理已计入输出。 |
| 缓存命中率 | 累计缓存读取量除以累计输入量。 |
| 输出速度 | 最近最多 8 个可计时请求的输出量除以这些请求的总耗时，含等待首字的时间。 |

悬停或点击任一列打开同一份详情。沿曲线移动可查看最近最多 14 个可计时请求。展开「更多统计」可查看输入、缓存读取、输出、推理、工具调用和模型分布。可读取子任务记录时另列汇总。统计页是否采用估算样本可在「计入估算速度」中调整。

### 空白输入框与额度

开启「输入框额度光环」后，点击空白输入框或用键盘把焦点移入编辑区。额度记录有效、空间足够且无遮挡时，右上角显示周期和剩余百分比。仅悬停鼠标不会显示数字。

- 焦点移出后收起数字。输入框仍然空白且空闲时，边缘光环可以保留。
- 生成回复时，符合上述条件的百分比可与工作流光同时显示。输入文字或添加附件后隐藏额度提示。原生控件和浮层优先显示。
- 首页和紧凑单行输入框可能没有空间容纳三列用量条。右上方空间不足时只保留能安全显示的空闲光环，仍可到侧栏查看统计。

在「设置 → 动效与侧栏」中可分别调整额度光环、工作流光和动画帧率。光环支持「语义彩色」和「静谧单色」，周期与详情中的额度指示器分开设置。工作流光默认每 2.8 秒环绕一圈，可调整速度和粗细。帧率默认跟随屏幕，也可设置上限。WebGL 不可用时使用 SVG。

---

## 侧栏与周期统计

点击「Powertools」打开面板。顶部有「概览」「请求事件」「错误事件」「额度」「价格」「设置」六个页面，右侧提供全文搜索、会话概览和全部工具。

### 时间与额度

- **本次周期**从最近一次有效的 Codex 周额度重置时刻开始，按本地时区显示。「近 7 天」和「本周」是独立选项。缺少周重置记录时，概览会提示等待新记录。
- **重新打开面板**会恢复上次的时间范围、自定义日期、来源、设备和模型筛选。需要恢复默认值时，在「设置 → 常规与外观 → 记住概览筛选」点击「重置为本次周期」。
- **额度页**显示本机已有的订阅信息、可用额度、重置时间和周期统计。插件识别到 Pro Max 时只使用周限额。周记录缺失或过期时等待更新，不使用短周期数据替代。其他方案同时提供两个有效周期时可手动选择，光环的自动模式取剩余比例较低的一项。未提供的周期不显示占位卡片。
- **消耗历史**可通过额度卡片上的曲线按钮展开，同一周期至少需要两条观测记录。

「价格」页的费用按参考价格折算，价格无法确认时可能留空。实际收费以客户端和服务商账单为准。

概览可查看用量热力图、模型和项目分布。本机默认显示项目短名，同名项目用序号区分。可在「设置 → 账号与网络」开启「项目名称打码」。项目短名不写入设备快照，「当前对话」只统计本机。

### 会话状态与流光

原生侧栏会标出能确认正在工作的可见会话，包括未选中的会话。等待输入或审批时，默认配色保持不变，外层光晕减弱。点击和审批仍由 Codex 处理。

输入框、原生侧栏和会话监控的流光默认**跟随 ChatGPT**。原生侧栏随客户端切换明暗，并沿用可识别的强调色。会话监控随面板切换明暗。缺少可用强调色或面板与客户端明暗不一致时，深色背景用银白渐变，浅色背景用石墨灰渐变。更改面板主题不会改变客户端或系统主题。

在「设置 → 动效与侧栏 → 流光与动效」中可调整以下选项。

- 「侧栏运行中会话流光」默认开启，同时控制原生列表和会话监控。关闭后可保留输入框流光。「界面动效」和「启用 Powertools」也能暂停侧栏动画。
- 「运行中样式」默认是扫光，也可选内侧或外侧脉冲。侧栏速度默认 100%，可调至 25%～200%，与输入框速度分开。
- 「侧栏流光配色」可选择跟随输入栏、原版渐变、主题强调色、极光、霓虹、炫彩或额度状态。输入框流光按额度配色时，缺少有效记录会跟随主题。

原生列表只在 Codex 位于前台时显示流光。会话行被裁切、正在改名、状态不明确或位置记录过期时，插件会跳过该行。滚动、失焦或菜单遮挡可能使流光暂时隐藏。重新确认位置和状态后恢复。

悬停底栏的 Skydive 按钮或打开原生周额度卡片时，插件会给提示让位并保留当前页面。暂时无法确定浮层边界时，面板可能短暂隐藏。移开鼠标或收起浮层后恢复。点击原生侧栏会话行会退出面板。

### 设置分类

| 入口 | 可调整的内容 |
| --- | --- |
| 常规与外观 | 语言、字体、字重、紧凑排版、阅读器气泡和主题。可选用受限的自定义 CSS，插件只在相关面板打开时检查文件变化。 |
| 动效与侧栏 | 会话分组、未读完成提醒、概览停靠和流光。会话概览可显示工作树与分支提示。 |
| 统计与增强 | 用量来源、计数单位、参考币种和事件范围。上下文圆环和详情额度指示器可单独开启，不改变输入栏的三列内容。 |
| 账号与网络 | 项目名称打码、多设备统计和自定义服务连接。登录和订阅由 Codex 管理。 |
| 系统与维护 | 预读、自动刷新、设置导入导出及备份。版本检查需手动发起（当前查询上游依赖 `agy-powertools` 与 `codex-powertools` 的公开版本），不会自动安装。 |
| 高级功能 | 离线翻译、自动译名、草稿建议、增强快捷键和只读子任务。 |

---

## 会话、草稿与文件

- **检索与阅读**支持按轮查看、复制、编辑副本、分支和改名。编辑副本不会改写原生消息。命令检索默认关闭。点击回复用时可展开最近四项工具活动。导出 Markdown 时，可先预览再复制或另存。
- **草稿**可通过右键点击用量条打开。在插件草稿里按 `Tab` 接受已启用的建议。开启本地增强后，默认按 `Alt+Shift+E` 整理文本。快捷键可修改，仅在插件区域生效。开启长文本转附件后，超过阈值的纯文本可转为临时附件。阈值可选 1K 至 8K 个字符，选择「另存并复制附件」后可在客户端粘贴。
- **文件预览**支持 XLSX、CSV、TSV、DOCX、静态 HTML、Markdown 和纯文本。选中文字或表格单元格后点「引用到草稿」，打开独立草稿并保留原稿。DOCX 预览按主题调整文字和表格底色，保留标题层级和表格结构，选区显示蓝底白字。如需核对原始配色，可用「打开方式」查看原文件。
- **离线翻译**在安装可选语言包后可用。「设置 → 高级功能 → 离线翻译与自动译名」提供中英互译和术语表。阅读器可用双语显示公开进展和本轮公开计划。缺少语言包时不会自动转用云端。

新会话自动译名默认关闭。确认开启后，仅处理同一授权范围内、开启后新建且不超过 24 小时的对话。对话需在前台稳定可见、至少完成一轮且当前空闲。插件面板或原生浮层遮挡时会跳过。已归档、手动命名、已是目标语言或不适合翻译的标题也会跳过。提交前会再次核对标题、当前会话和授权。改名由 Codex 执行，结果可能随客户端同步。

---

## 数据与可选服务

**多设备统计。** 可在可信共享目录手动发布本机统计，再到另一台设备刷新。也可手动导入导出脱敏快照，或用 Windows OpenSSH 的 SFTP 功能收发。远端主机需已受信任，并具备可用的密钥登录和目录权限。设备不会自动互传。

快照不含消息正文和原始会话标识，但时间和用量仍可能反映使用习惯。远端数据需显式启用并导入后才参与合并。每台设备使用最新快照，跨设备缺少共同标识的重复请求可能保留多份。

**连接与备份。** 保存连接不会测试网络。验证连接、获取模型、调用外部模型、WebDAV 备份、汇率更新和版本检查均需单独发起。WebDAV 备份提交前可预览内容。插件不会把 Codex 的登录令牌交给自定义连接。

「读取系统代理地址」只在点击时读取 Windows 当前用户已启用的静态代理，不扫描端口或更改系统网络设置。可为独立连接配置 HTTP、HTTPS 或 SOCKS5 代理。修改连接的默认模型不会替换 Codex 默认模型。

**只读子任务。** 手动选择项目并确认提交后，任务会沿用客户端的 ChatGPT 登录和默认模型，并消耗用量。插件会检查官方提供方、所选目录及只读且禁用工具联网的执行环境。遇到需要交互授权的操作会停止，不自动批准或修改全局权限。模型请求仍会发送给服务提供方。

「上下文目标（实验性）」只在插件新建项目会话时提出请求，实际窗口由客户端和模型决定。已有会话及全局配置保持不变。

---

## 停用与移除

- 在「设置 → 常规与外观」关闭「启用 Powertools」可暂停显示。侧栏入口仍可用，可从同一处重新开启。
- 如需只关闭本次界面，在已安装插件的目录中执行 `.\CodexMeterBar.exe --stop`。插件仍启用时，后续初始化可能再次加载。
- 要停用或移除插件，请在 Codex 的插件管理中找到 `codex-token-meter@codex-meter-local` 并选择相应操作。

---

## 致谢与许可

项目采用 [MIT License](LICENSE)。上游组件与依赖许可（包括 `WhiteBr1ck/agy-powertools`、`citizenll/codex-powertools`、`JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows`、Microsoft WebView2 SDK 与 Argos OPUS-MT）详见 [第三方许可](THIRD-PARTY.md)。

完整数据流与安全说明见 [数据与隐私](PRIVACY.md)。
