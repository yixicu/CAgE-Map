# CAgE Map

Built from Trilium and Ontosphere. 

本地知识图谱。可以用 Markdown 和 LaTeX 记录定义、推导与适用条件，按关系和观测尺度探索节点之间的联系。人工和本机 agent 共用同一座图库，agent 的修改进入人工审核队列。Automatically detect possible connections.

## 安装

从 [GitHub Releases](https://github.com/yixicu/CAgE-Map/releases/latest) 下载结尾为 `windows-x64-setup.exe` 的安装包。私有仓库需要使用有读取权限的 GitHub 账号。只有编译程序时才需要源码。

1. 选择可写的本地空目录。默认安装到安装包旁的 `CAgE Map` 文件夹。
2. 安装器检测现有的 Microsoft Edge WebView2。可用自带的 Node.js，或复用已安装的 Node.js 24.19 及以上的 24.x x64。后者省去解包运行时。移动外部 Node 后可再次运行安装器修复。
3. 点 `Install`，再点 `Open CAgE Map`。首次打开是独立空图库。之后直接运行目录中的 `CAgE Map.exe`。关闭窗口后服务退出。

安装界面使用 .NET Framework 4.8 和 WPF。程序不添加系统服务或开机任务。安装包没有 Windows Authenticode 签名。可对照 Release 中的 `.sha256` 文件核验下载内容。

## 使用

- 在左侧下拉框创建或切换图谱。`New` 创建节点，右键节点、连线或画布可打开对应操作。用 `Ctrl+K` 搜索当前图。
- 主领域决定节点前景色和目录归属。副领域以同形图层向左上方展开，最多显示六层。悬停可查看完整领域名。类型决定图形。
- 使用平面、球面或多层视图，比较显式联系、共同基础和共同应用。`Potential links` 是待核查的结构线索，不构成证明。
- 从 `Import` 导入整图包、已关闭的 CAgE Map 数据库或文本。分享单张图时使用 `Export → Full graph package`。
- [CLI 与 MCP](Documentation/AGENT.md) 可查询当前图或提交待审草稿。使用前先确认 `workspace` 的图谱 ID。

## 升级与数据

`Settings → Updates → Check for updates` 打开更新窗口。可用 `Open on GitHub` 在已登录的浏览器中下载新版，关闭程序后选择原安装目录。也可输入仅对本仓库有 Contents 读取权限的细粒度 GitHub 令牌，在窗口内检查并升级。令牌仅用于本次窗口内的 API 请求。程序会核对发布标签、清单签名、安装包大小和 SHA-256。

| 安装目录内的位置 | 内容 |
| --- | --- |
| `CAgE Map.exe`、`App\` | 可升级程序文件 |
| `Libraries\personal\` | 图谱、修订、审核、导出及多图目录 |
| `Runtime\Desktop\` | WebView 配置、偏好、缓存及服务日志 |

备份前先关闭窗口，复制整个 `Libraries\personal`。需要保留界面偏好时同时备份 `Runtime\Desktop\WebView`。重新运行安装器可修复或移除程序。移除操作保留图库和设置。不要分享已安装目录中的个人数据、运行凭据或缓存。

## 源码和许可

[源码构建与测试](Documentation/BUILD.md) · [项目许可证](LICENSE) · [Trilium 许可文本](THIRD_PARTY/Trilium-AGPL.txt)

仓库保留原始 MIT 许可证。Trilium 及其他第三方组件有各自的许可条款。Windows 发行包在 `App` 中提供 `Trilium-AGPL.txt`、`Node-LICENSE.txt` 与 `THIRD-PARTY.txt`。
