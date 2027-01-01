# 第三方许可

- [Agy Powertools 2.20.30](https://github.com/WhiteBr1ck/agy-powertools/releases/tag/v2.20.30) 的会话详情、曲线、输入框流光、WebGL 着色器、SVG 回退、设置和快捷概览、语言包、任务进度、额度光环、设备快照、表格与文档解析、日历、连接适配、部分样式与统计公式来自 WhiteBr1ck 及贡献者的 MIT 许可实现。保留 LICENSE.powertools.txt。构建脚本只从校验过的公开包中提取所需组件，适配了 Windows 焦点判断和显示缩放。
- [Codex Powertools 0.6.1](https://github.com/citizenll/codex-powertools/releases/tag/v0.6.1) 提供管理页、基础样式、React 运行时和价格估算代码。保留 citizenll 的 MIT 许可。适配器改用本地消息通道和内嵌数据源，修改了本地化、布局、筛选和设置功能。
- [Codex Desktop Usage Monitor for Windows 3.7.2](https://github.com/JiaYang-BUAA/Codex-Desktop-Usage-Monitor-Windows/releases/tag/v3.7.2) 的部分用量计算逻辑按 MIT 许可改编。保留 LICENSE.upstream.txt。
- [Microsoft WebView2 SDK 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) 按微软条款提供。构建时使用 .NET Core 接口程序集与 Windows x64 加载器。

第三方文本位于源码的 plugin/licenses 及 plugin 下的许可证文件。构建时随包附带。React、React DOM、Scheduler、字体、图标与微软组件分别适用所附条款。版本和下载摘要固定在 build.ps1 中。

AGY 发布包中随附的日期选择器、日期处理、DOCX 排版与压缩组件通知在构建时写入 plugin/licenses/agy。二进制发行需一并保留。

2.1 版另行接入同一份 AGY 发布包的侧栏动画样式、提示词快捷键、标题规则、翻译保护、SSH 地址识别、多主题存取、动效时钟和气泡调色公式。Windows 界面范围和触发方式经过适配。应用本地只读核对 AGY 发行包，未打包用户的 AGY 安装目录。

## 可选离线翻译

采用 [Argos 公开包索引](https://github.com/argosopentech/argospm-index) 中 1.9 版英语到中文和中文到英语模型。两份模型随附的 README 均列出 Jörg Tiedemann 与 Santhosh Thottingal 的 OPUS-MT 工作及 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 原始许可。安装时保留原作者说明及元数据。构建提取现成的量化模型、配置及分词器，不再训练或改动权重。推理使用系统中已有的 [CTranslate2](https://github.com/OpenNMT/CTranslate2) 与 [SentencePiece](https://github.com/google/sentencepiece)，本源码包不分发这些运行库或模型文件。
