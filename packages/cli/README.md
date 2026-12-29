# creditia（CLI）

`creditia` 是面向人和 agent 的完整命令行入口（需要 Node 22.18+）：归因分析交给独立的 Rust 核心 `creditia-core`，档案、终端名片与图形导出在这里完成。

请在 Git 仓库中运行 `creditia analyze` 和 `creditia fetch`。命令拼写错误或当前目录缺少所需仓库时，CLI 在下载核心前退出。已有档案可以用 `creditia fetch --credits FILE` 在仓库外展示。

## 开发期安装

```bash
cargo build --release -p creditia-cli    # 产出 target/release/creditia-core
npm ci --prefix packages/render          # 渲染器依赖（字体等）
npm ci --prefix packages/cli
alias creditia='node ~/projects/creditia/packages/cli/bin/creditia.mjs'
```

可用 `CREDITIA_CORE` 指定已安装的本地核心路径。

构建 npm 包前，先在仓库根目录运行 `npm ci --prefix packages/render` 和 `npm ci --prefix packages/cli`。CLI 构建会从渲染器的锁定依赖复制 Noto Sans SC、Noto Serif SC 和 Shippori Mincho B1 所需的完整字体文件与许可证，随 npm 包一起提供。安装后可离线渲染。

## 命令

```
creditia discover                     本机有 agent 活动的项目
creditia agents --json                78 个入口及历史读取状态、skill 安装命令
creditia agents --agent openclaw --json  单个入口
creditia run --agent pi -- pi         给子进程明确工具身份，保留原参数和输入输出
creditia stamp --agent pi             下一次提交声明（需要已安装提交 hook）
creditia capture --agent <ID> -- <ACP 命令>  在 ACP 客户端中采集后续成功编辑
creditia init                         写 .creditia/config.json（你的提交身份、口径、路径、隐私）
creditia analyze --github             分析，写 .creditia/credits.json（--level strict|standard|loose）
creditia paths | link <路径> | unlink  一个项目的多处路径
creditia whoami                       当前在哪个 agent 里（给自己盖章用）
creditia doc                          写 CREDITS.md（只改标记区间）
creditia export --list                全部作品、版式、风格、格式、画幅
creditia export --piece roll --style cinema --variant scroll --format html --out credits.html
creditia export --piece tier --style ink --format png --size og --out og.png
creditia export --piece tier --style cyber --format gif --out tier.gif
creditia board --style glass --out credits.html     全部作品一页，可交互
creditia vibe --credits credits.json --out replay.html   八页项目回顾，可离线打开
creditia vibe --credits credits.json --out persona.png   单张 1080 × 1440 画像卡
creditia vibe --credits credits.json --out posters/      三张分享海报，各含 PNG 和 SVG
creditia pack --credits credits.json --out pack.html     四张纪念卡与七枚透明贴纸（支持离线拆卡与单张揭下）
creditia fetch                        终端名片
```

查询与分析命令支持 `--json`。`run`、`capture` 透传子进程输入输出及退出码，`--` 后的参数原样交给子进程。`run` 的工具身份和 `stamp` 是声明，不把它们算成逐行编辑证据；未知模型不填。原生历史、官方导入与协议采集的边界见仓库的 `AGENT_SUPPORT.md` 和 `ADAPTERS.md`。

其他贡献者默认写 git 名字，`--no-names` 这次不写，配置里 `display.hideNames: true` 一直不写；`--by contributor` 按贡献者看。
