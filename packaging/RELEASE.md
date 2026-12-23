# Creditia 发布

桌面以 GPUI 安装包交付。macOS 的 Apple 芯片与 Intel 各有 DMG 和 ZIP，Windows x64 提供 NSIS 与 ZIP，Linux x64 提供 DEB 和 tar.gz。CLI 使用同版的独立分析核心，另支持 Linux ARM64。

## 桌面候选

在开发 PR 上添加 `gpui-candidate` 标签，或手动运行 GPUI 候选工作流。每个平台构建安装包并验证启动、打开已有项目、作品、导出和重启。主平台验证项目切换、取消与重试、设置、导出恢复及高 DPI 动画。性能工作流测量 GPUI 启动、滚动、漫游和后台空闲时的进程资源。完整作品目录和性能矩阵可按需运行。

将实际查看的代表作品和使用流程记入评审记录。依据 [GPUI 发布步骤](gpui/RELEASE.md) 选择同一源码的原生、核心、性能结果和评审，生成带有安装包、验收结论和 SHA256SUMS 的候选 Release。记录发布标签及实际测试的源码 SHA 到 `packaging/desktop-channel.json`。每个平台都从这一次构建取文件。

## 正式版本

1. 检查 Rust、渲染器和 CLI 版本及锁文件同步，运行 `node packaging/release.mjs check --tag vX.Y.Z`。确认已公开对应 GPUI 候选并更新 desktop-channel，且仓库已配置用于发布 npm 的 `NPM_TOKEN` Secret。
2. 创建匹配版本的 `vX.Y.Z` 标签。release 工作流在五种目标上构建并验收独立核心 `creditia-core-<target>`，把通过桌面验收的原始安装包复制进正式 Release，生成 `SHA256SUMS` 与 Homebrew cask，随后发布正式 GitHub Release。
3. GitHub Release 发布完成后，`publish-npm` 作业会再次运行 `node packaging/release.mjs check`、测试并构建 `packages/cli`、在仓库外对 npm tarball 做冒烟测试，并自动发布同版本的 `creditia` npm 包（带 provenance）。官网通过已有的发布资产显示下载；Homebrew cask 继续单独更新。

## 回退

退出当前应用，保留项目目录中的 `.creditia`、证据库、偏好和旧安装包。可以从 Releases 下载前一版安装包并核对校验和。安装后检查项目数量与最近一次分析。具体系统操作见[安装说明](gpui/INSTALL.md)。
