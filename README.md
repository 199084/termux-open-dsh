# deepseek-harness

> 非官方工具，与 DeepSeek 官方无关。用于在 Termux / Linux 本地快速启动 DeepSeek Harness (DSH) Web 服务。

这是一个零依赖的启动脚本，用一条命令把 DSH Web 服务跑起来，并补齐进程管理（后台运行 / 停止 / 重启 / 状态 / 日志 / 健康检查等待）。

## 它解决什么问题

直接运行 `dsh web` 会遇到的已知问题：

1. **HMR 服务要求 `--expose-internals`**：裸跑 `dsh web` 会报错退出。
2. **Termux (musl) 下 node-pty 预编译二进制不兼容**（glibc 构建）：需要本地重编译后服务才稳定。
3. **插件配置重复会直接导致启动失败**：bundle 与手写 patch 里注册了相同的 loader entry id 时，DSH 抛 `duplicate loader entry id` 并退出。

本脚本在启动前自动检查第 3 项，发现重复条目会先备份原文件再自动移除冗余项，避免手动排查。

## 能力与验证状态

| 能力 | 说明 | 验证状态 |
|---|---|---|
| 启动 / 停止 / 重启 / 状态 / 日志 | 后台进程管理、健康检查轮询等待、PID 身份校验 | ✅ 已在 Termux (aarch64, musl) 实测 |
| 浏览器唤起 | Termux 用 `termux-open-url`，Linux 用 `xdg-open` | ✅ Termux 实测；Linux 逻辑兼容，未实测 |
| 自动防重复插件 id | 启动前比对 bundle 与手写 patch，自动备份并修复 | ✅ 已在 Linux (glibc) 实测 |
| 端口 / 地址 / 日志路径 / 等待时长配置 | 全部通过环境变量覆盖 | ✅ 逻辑验证 |

未在 macOS 验证；当前不支持 Windows。

## 安装

```sh
# 方式一：克隆仓库
git clone https://github.com/199084/termux-open-dsh
cd deepseek-harness && ./install.sh

# 方式二：单文件（无 git 环境）
curl -fsSL -o deepseek-harness https://raw.githubusercontent.com/199084/termux-open-dsh/main/deepseek-harness
chmod +x ./deepseek-harness
# 推荐同时获取防重复检查脚本：
curl -fsSL -o dsh-check-duplicates.js https://raw.githubusercontent.com/199084/termux-open-dsh/main/dsh-check-duplicates.js
chmod +x dsh-check-duplicates.js
```

> 默认安装位置：Termux 下 `${PREFIX}/bin`，其他环境 `~/.local/bin`。
> 可指定目录：`./install.sh /自定义/目录`。

## 用法

| 命令 | 说明 |
|---|---|
| `deepseek-harness` | 启动服务（未运行时）并打开浏览器 |
| `deepseek-harness start` | 仅启动服务（启动前自动检查重复插件 id） |
| `deepseek-harness stop` | 停止服务（`--force` 按进程名兜底匹配） |
| `deepseek-harness restart` | 重启服务 |
| `deepseek-harness status` | 查看状态 |
| `deepseek-harness logs` / `logs N` | 跟踪日志 / 打印最近 N 行 |
| `deepseek-harness open` | 仅唤起浏览器 |
| `deepseek-harness check` | 手动检查重复插件 id（`--fix` 自动修复） |
| `deepseek-harness help` | 帮助 |

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DSH_LAUNCHER_HOST` | `127.0.0.1` | 监听地址 |
| `DSH_LAUNCHER_PORT` | `3080` | 端口 |
| `DSH_WEB_LOG` | `~/.dsh/web.log` | 日志文件 |
| `DSH_PIDFILE` | `~/.dsh/web.pid` | 进程文件 |
| `DSH_WAIT_MAX` | `60` | 就绪等待秒数 |
| `DSH_CLI` | 自动检测 | dsh CLI 路径（如 `DSH_CLI=/data/data/com.termux/files/usr/bin/dsh`） |

## 常见问题

**启动后报 `Failed to load native module: pty.node`？**
A: Termux 的 musl 与官方预编译的 glibc 二进制不兼容，在 DSH 安装目录下用本机工具链重编译一次：

```sh
cd /usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/node-pty
node-gyp rebuild
```

**启动报 `duplicate loader entry id: xxx`？**
A: 通常是同一插件在 `package.json` 的 bundles 里和手写 `cordis.patch.yml` 里各注册了一次。`deepseek-harness start` 会自动处理；也可手动运行 `deepseek-harness check --fix` 查看修复过程。

**端口被占用？**
A: 换端口：`DSH_LAUNCHER_PORT=8080 deepseek-harness start`。

## 开发与校验

```sh
shellcheck deepseek-harness install.sh
./install.sh /tmp/test-dir
```

## 维护说明

- 本项目由项目作者维护。
- 本 README 由 AI 助手根据项目代码与实测情况起草，作者已审阅并确认内容真实、无夸大描述。
- 如你发现描述与实际行为不符，欢迎通过 Issue 指出。

## License

[MIT](./LICENSE)