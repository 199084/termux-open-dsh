# termux-open-dsh

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Termux | Linux | macOS](https://img.shields.io/badge/Platform-Termux%20%7C%20Linux%20%7C%20macOS-green.svg)](#)

> 非官方工具，与 DeepSeek 官方无关。用于在 Termux / Linux / macOS 本地快速启动 DeepSeek Harness (DSH) Web 服务。

一个零依赖的 POSIX sh 启动脚本：一条命令把 DSH Web 跑起来，并补齐进程管理（后台运行 / 停止 / 重启 / 状态 / 日志 / 健康检查等待 / 浏览器唤起 / 重复插件 id 检查 / OpenCode 免费模型插件确保）。

## 它解决什么问题

直接运行 `dsh web` 会遇到的已知问题：

1. **HMR 服务要求 `--expose-internals`**：裸跑 `dsh web` 会报错退出。
2. **Termux (musl) 下 node-pty 预编译二进制不兼容**（glibc 构建）：需要本地重编译后服务才稳定。
3. **插件配置重复会直接导致启动失败**：bundle 与手写 patch 里注册了相同的 loader entry id 时，DSH 抛 `duplicate loader entry id` 并退出。

本脚本在启动前自动检查第 3 项，发现重复条目会先备份原文件、再删除冗余项，且**只删手写 patch 中重复的 insert 条目，保留注释与同级配置键**。

## 功能架构

```mermaid
flowchart TD
    A["用户终端：deepseek-harness &lt;cmd&gt;"] --> B["命令入口<br/>start / stop / restart / status / logs / open / check / compat / opencode / help"]
    B --> C1["配置校验<br/>端口与超时数字校验、umask 077"]
    B --> C2["依赖探测与退化<br/>curl→wget→node、/proc→ps、setsid→nohup"]
    B --> C3["代理拉起<br/>DSH_LAUNCHER_PROXY（默认不启用）"]
    C1 --> D1["重复插件 id 检查<br/>dsh-check-duplicates.js（--fix 备份后修复）"]
    C2 --> D2["provider 角色兼容修复<br/>dsh-compat-fix.js（developer→system）"]
    D1 --> E["进程生命周期管理<br/>PID 文件、/proc 身份校验、停止超时升级 SIGKILL"]
    D2 --> D3["OpenCode 免费模型插件确保<br/>opencode2dsh 缺失自动安装"]
    D3 --> E
    E --> F["dsh web --expose-internals<br/>默认 127.0.0.1:3080，端口与地址真正透传"]
    F --> G1["健康检查轮询 0.1 s<br/>就绪即退出、崩溃立即报错"]
    F --> G2["浏览器唤起<br/>termux-open-url / xdg-open / open / am"]
```

可交互的矢量版本见 [docs/architecture.html](docs/architecture.html)，直接用浏览器打开即可。

## 核心能力与验证状态

| 能力 | 说明 | 验证状态 |
|---|---|---|
| 启动 / 停止 / 重启 / 状态 / 日志 | 后台进程管理、0.1 s 轮询健康检查、PID 身份校验、停止超时升级 SIGKILL | ✅ Linux (glibc) 自动化实测 |
| 端口 / 地址透传 | `--host` / `--port` 真正传给 `dsh web`（旧版只改轮询地址，是 bug） | ✅ 自动化实测 |
| 就绪即退出 / 失败即退出 | 服务器起来立刻返回；进程启动即崩溃时不再空等满 60 秒 | ✅ 自动化实测 |
| 浏览器唤起 | Termux 用 `termux-open-url`，Linux 用 `xdg-open`，macOS 用 `open`，Android 兜底 `am` | ✅ Termux 实测；Linux / macOS 分支未逐一实测 |
| 自动防重复插件 id | 默认只检查；`--fix` 才修复。按缩进安全删除并保留注释，覆盖 profile 与全局 dsh 内置 bundle，备份最多保留 5 份 | ✅ 自动化实测（含反例） |
| OpenCode 免费模型插件确保 | 启动前发现 profile 缺 `opencode2dsh` 插件时自动安装；`opencode install/update/status` 手动管理并更新到最新版 | ✅ 自动化实测（fake dsh，23 项断言） |
| 兼容性退化 | 无 curl 退回 wget → node；无 /proc 退回 ps；无 setsid 退回 nohup；无 install 退回 cp + chmod | ✅ 部分实测 |
| 安全默认 | 默认只绑 127.0.0.1；日志与 pid 权限 077（日志含带 token 的 URL） | ✅ 实测 |

未在 Windows 验证（不支持）。

## 安装

```sh
# 方式一：克隆仓库
git clone https://github.com/199084/termux-open-dsh
cd termux-open-dsh && ./install.sh

# 方式二：单文件（无 git 环境）
curl -fsSL -o deepseek-harness https://raw.githubusercontent.com/199084/termux-open-dsh/main/deepseek-harness
chmod +x ./deepseek-harness

# 推荐同时获取防重复检查脚本
curl -fsSL -o dsh-check-duplicates.js https://raw.githubusercontent.com/199084/termux-open-dsh/main/dsh-check-duplicates.js
chmod +x dsh-check-duplicates.js
```

> 默认安装位置：Termux 下 `$PREFIX/bin`，其他环境 `~/.local/bin`。
> 可指定目录：`./install.sh /自定义/目录`。重复安装会跳过内容相同的文件。

## 用法

| 命令 | 说明 |
|---|---|
| `deepseek-harness` | 启动服务（未运行时）并打开浏览器 |
| `deepseek-harness start` | 仅启动服务（启动前自动检查重复插件 id） |
| `deepseek-harness stop` | 停止服务（`--force` 按进程名兜底匹配） |
| `deepseek-harness restart` | 重启服务（先等端口释放） |
| `deepseek-harness status` | 查看状态；运行中退出码 0，未运行退出码 1 |
| `deepseek-harness logs [N]` | 跟踪日志；给出 N 时只打印最近 N 行 |
| `deepseek-harness open` | 仅唤起浏览器 |
| `deepseek-harness check` | 仅检查重复插件 id（`--fix` 才修复） |
| `deepseek-harness compat` | 修复 provider 角色兼容（developer → system，幂等） |
| `deepseek-harness opencode` | 查看 opencode2dsh 免费模型插件状态（版本 / 是否安装） |
| `deepseek-harness opencode install` | 安装 opencode2dsh 插件（启动前也会自动确保） |
| `deepseek-harness opencode update` | 更新插件到 npm 最新版 |
| `deepseek-harness version` | 打印版本号 |
| `deepseek-harness help` | 显示帮助 |

## OpenCode 免费模型（opencode2dsh）

[opencode2dsh](https://github.com/FishBottle7/opencode2dsh)（npm 包 `@opencode2dsh/dsh-plugin`）是一个 DSH 原生 LLM 适配器插件：无 key、无注册、无额外进程，直接把 OpenCode Zen 的匿名免费模型以 `opencode2dsh` provider 接进 DSH 模型选择器（请求头与 OpenCode CLI 对齐，UA / session gate 策略由插件发版跟进）。

启动器集成方式：

- `deepseek-harness start`（及默认启动）时，若 profile 里缺失该插件会自动安装；已安装则不做任何操作。用 `DSH_LAUNCHER_OPENCODE2DSH=0` 可关闭这个预检。
- `deepseek-harness opencode` 查看插件状态与版本；`opencode install` 安装；`opencode update` 更新到 npm 最新版——上游免费层风控策略更新频繁（如 2026-10-13 起新增的 session gate），建议定期 `opencode update`，更新后 `restart` 生效。
- 模型在 DSH 模型选择器的 `opencode2dsh` 分组中选择；免费层为每 IP 配额，忙碌时会限流，可换用其他 `-free` 模型。

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DSH_LAUNCHER_HOST` | `127.0.0.1` | 监听地址；不支持 `0.0.0.0`（dsh 出于安全拒绝） |
| `DSH_LAUNCHER_PORT` | `3080` | 端口，会真正透传给 dsh |
| `DSH_LAUNCHER_TRUSTED_HOSTS` | 空 | 额外可信主机，空格或逗号分隔，转成 `--trusted-host` |
| `DSH_LAUNCHER_PROXY` | 空（不启用） | 启动前尝试拉起的代理命令，如 `zenproxy`；置空则禁用 |
| `DSH_WEB_LOG` | `~/.dsh/web.log` | 日志文件 |
| `DSH_PIDFILE` | `~/.dsh/web.pid` | 进程文件 |
| `DSH_WAIT_MAX` | `60` | 就绪等待秒数 |
| `DSH_POLL` | `0.1` | 轮询间隔秒；不支持小数睡眠时自动退化为 1 秒 |
| `DSH_STOP_WAIT` | `10` | 优雅停止等待秒数，超时后 SIGKILL |
| `DSH_CLI` | 自动检测 | dsh CLI 路径 |
| `DSH_CHECK` | 自动检测 | 重复 id 检查脚本路径 |
| `DSH_PROFILE_DIR` | `~/.dsh/profiles/web` | profile 目录 |
| `DSH_PROFILE_NAME` | 取 `DSH_PROFILE_DIR` 的目录名 | web profile 名称（启动与插件管理均用它） |
| `DSH_COMPAT_FIX` | 自动检测 | provider 兼容修复脚本路径 |
| `DSH_LAUNCHER_OPENCODE2DSH` | `1` | 启动前自动安装缺失的 opencode2dsh 插件；`0` 禁用 |
| `DSH_LAUNCHER_OPENCODE2DSH_PKG` | `@opencode2dsh/dsh-plugin` | 插件包名 |

## 安全说明

- 默认只绑定回环地址；`0.0.0.0` 会被 dsh 拒绝，脚本提前给出明确错误。
- 日志可能包含带访问 token 的 URL，因此脚本设置 `umask 077`，日志与 pid 文件仅属主可读。
- 停止前校验 PID 身份（`/proc/<pid>/cmdline`，无 /proc 时退回 `ps`），并存放启动时解析出的 CLI 路径作为身份提示，避免误杀无关进程。
- 删除重复条目遵循「只删更深的续行、遇同级或更浅立即停止」，不会吞掉用户注释或同级键；写入前有备份与二次校验。
- 若删除后整个 `insert:` 块会变空，脚本拒绝改写并提示手动处理——宁可不修，也不写坏配置。
- 脚本不使用 `eval`，开启 `set -f` 防止意外路径展开，对所有外部输入做了数字与字符集校验。

## 常见问题

**启动后报 `Failed to load native module: pty.node`？**

Termux 的 musl 与官方预编译的 glibc 二进制不兼容，在 DSH 安装目录下用本机工具链重编译一次：

```sh
cd /usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/node-pty
node-gyp rebuild
```

**启动报 `duplicate loader entry id: xxx`？**

通常是同一插件在 `package.json` 的 bundles 里和手写 `cordis.patch.yml` 里各注册了一次。`deepseek-harness start` 会自动修复；想先看结果可运行 `deepseek-harness check`（只报告），确认后 `deepseek-harness check --fix` 才落盘。每次修复都会留下 `cordis.patch.yml.bak-<时间戳>`，最多保留 5 份。

**接口报 `developer is not one of ['system', ...]`？**

部分中转端点会拒绝 `developer` 角色。运行 `deepseek-harness compat`，脚本会幂等地为每个 provider 钉上 `compat.supportsDeveloperRole: false`，让请求改用 `system` 角色。

**端口被占用？**

换端口：`DSH_LAUNCHER_PORT=8080 deepseek-harness start`。该变量会真正传给 `dsh web --port`。

**启动好像卡住了？**

进程会在启动即崩溃时提前失败，并自动打印日志尾部；也可随时用 `deepseek-harness logs 40` 查看。

## 开发与校验

本次改动以 78 项自动化断言验证（重复 id 检查 28 项、启动器端到端 50 项，均使用 fake dsh CLI，不接触真实服务），并对照真实 profile 做了只读冒烟。

opencode2dsh 集成部分（v2.1.0）另以 23 项自动化断言验证（同样使用 fake dsh CLI：插件缺失自动安装、已装跳过、`=0` 禁用开关、`install`/`update` 参数与 `@latest`、安装失败降级继续启动、profile 名推导等），并对真实 profile 做了只读 `opencode` 状态冒烟。

```sh
shellcheck deepseek-harness install.sh   # 若已安装 shellcheck
./install.sh /tmp/test-dir               # 安装到临时目录
```

## 维护说明

- 本项目由项目作者维护。
- 本 README 由 AI 助手根据项目代码与实测情况起草，作者已审阅并确认内容真实、无夸大描述。
- 如你发现描述与实际行为不符，欢迎通过 Issue 指出。

## 许可证

[MIT](./LICENSE)
