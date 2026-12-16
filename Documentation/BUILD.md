# 从源码构建 Windows 版

安装用户直接使用 [Release](https://github.com/yixicu/CAgE-Map/releases/latest) 中的 EXE。以下步骤供维护者使用。在仓库根目录执行 PowerShell 7 命令。

## 目录和依赖

- `Main program/Trilium` 是锁定到 [6e61dc2](https://github.com/TriliumNext/Trilium/commit/6e61dc200e51fe4d4f3128902e90c7299af47628) 的 Git 子模块。普通 GitHub 源码 ZIP 不含子模块内容。
- `Main program/Knowledge` 对应 Trilium 内部的 23 个新增 TypeScript 文件。`Prepare.ps1` 检查上游版本后复制它们，不会覆盖内容不同的文件。维护时将变更保留在 `Knowledge` 目录。
- `Main program/Web` 包含界面、图库服务、CLI 和 MCP。`Desktop` 使用 Rust、Tao、Wry、WebView2。`Packaging` 提供打包、WPF 安装器、GitHub 更新器和签名工具。
- 使用 Windows x64、PowerShell 7、MSVC x64 开发环境、Windows SDK、.NET Framework 4.8、Rust stable MSVC、Node.js 24.x x64 和 pnpm 12.28.0。运行时实测 Node 24.21.0。上游开发工具的版本要求见子模块。开发版通过 PATH 定位 Node，也可以在本机的 `Dependencies/node.path` 单独写入 node.exe 的绝对路径。个人配置禁止提交。

## 准备工作区

从 Git 签出的仓库开始。以下命令会获取锁定的上游及依赖，已有依赖的离线环境可跳过对应获取步骤。

```powershell
git submodule update --init -- 'Main program/Trilium'
& '.\Main program\Prepare.ps1'
pnpm --dir '.\Main program\Trilium' install --frozen-lockfile --ignore-scripts
cargo fetch --locked --manifest-path '.\Main program\Desktop\Cargo.toml' --target x86_64-pc-windows-msvc
```

准备好本机 Cargo 缓存后，在可用 `cargo.exe`、`rc.exe` 和 `link.exe` 的 x64 开发终端运行下列命令。构建脚本按锁文件离线编译，将中间产物放在 `Dependencies`。调试程序在 `Main program`，默认使用独立示例库。

```powershell
pwsh -NoProfile -File '.\Main program\Desktop\Build.ps1'
pwsh -NoProfile -File '.\Main program\Packaging\Build.ps1' -Local
```

`-Local` 输出本地自测安装器到 `Dependencies/Distribution`，不需要发行私钥。发行版软件的验证公钥固定在 `Packaging/release-key.xml`。正式构建由持有已配对私钥的维护者运行，不带 `-Local`。将账号令牌、签名私钥或个人图库放进源码会泄露信息。

安装版将界面代码合并成一个入口模块，按需加载 Markdown、KaTeX 和审阅差异组件。调试版保留分模块源码。安装版使用版本号校验浏览器里的静态资源，更新发布必须递增版本号。会话、正文和 API 响应禁用 HTTP 缓存。

可用以下命令在仓库根目录单独检查布局、几何、公式与大图交互逻辑，命令只依赖本机 Node。

```powershell
node --test "Test Scripts/*.test.mjs"
node "Test Scripts/geometry.mjs"
```

## 发行验证

本地新包可以先做一次跨版本测试。将上一个已签名版本的安装包、校验文件和清单放在 `Installer`，完成上面的 `-Local` 构建后运行 `pwsh -NoProfile -File '.\Test Scripts\installer.ps1' -LocalUpgrade`。测试会在独立临时目录安装旧版、建立两张图并写入待审提案，随后升级到本地新包，复查数据，验证自定义存储位置、重启、迁回默认目录和卸载保留数据。

发布前退出实装版。以下测试针对 `Installer` 中同一版本的发行 EXE、SHA-256 文件和已签名清单，使用单独的临时图库。测试包含签名异常、错误版本、下载长度、重定向凭据隔离、文件替换回退、SQLite、CLI、MCP、保留数据、升级后的重启和真实窗口操作。

```powershell
pwsh -NoProfile -File '.\Test Scripts\installer.ps1'
pwsh -NoProfile -File '.\Test Scripts\setup-ui.ps1'
pwsh -NoProfile -File '.\Test Scripts\setup-ui.ps1' -Bundled
```

正式 GitHub Release 以 `vX.Y.Z` 命名。先在草稿中上传 `CAgE-Map-X.Y.Z-windows-x64-setup.exe`、同名加 `.sha256` 和 `CAgE-Map-windows-x64.json`，核对后再发布为最新稳定版。
