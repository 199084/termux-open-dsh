# deepseek-harness

> 非官方工具, 与 DeepSeek 官方无关。仅为个人在 Termux / Linux 本地快速启动 [DeepSeek Harness](https://www.deepseek.com/harness) (DSH) 而写。

在手机上(或本地服务器)用 **一条命令** 把 DSH Web 服务跑起来的零依赖启动器。针对 Termux 环境做了专门适配, 同时兼容普通 Linux。

## 为什么需要它

DSH 的 `dsh web` 直接跑会踩到两个坑, 手动处理很烦:

1. **HMR 服务要求 `--expose-internals`** —— 裸跑 `dsh web` 直接报错退出；
2. **Termux (musl) 下 node-pty 预编译二进制不兼容** (glibc 构建), 需要本地重编译 —— 解决后服务才稳定。

本工具把这些坑全部包住, 并补齐了进程管理 (后台运行 / 停止 / 重启 / 状态 / 日志 / 健康检查等待)。

## 特性

- **零依赖**: 纯 POSIX sh, 只需 `curl` + `node`(本来就需要)
- **Termux 一等公民**: 自动用 `termux-open-url` 唤起浏览器
- **自动排坑**: 启动时自带 `node --expose-internals`
- **健康检查等待**: 启动后轮询直到 HTTP 就绪, 超时给出日志尾部
- **自动防重复插件**: 启动前自动检查 bundle 与手写 patch 的 loader entry id, 发现重复自动备份并修复, 避免 `duplicate loader entry id` 报错
- **安全停止**: 默认只杀 PIDFILE 里经过 `/proc` 身份校验的进程, 不误杀
- **可配置**: 端口 / 地址 / 日志 / PID 文件 / 等待时长全部可用环境变量覆盖
- **多平台**: Termux (Android) / Linux (musl, glibc) 均可运行

## 安装

```sh
# 方式一: 克隆仓库
git clone https://github.com/199084/termux-open-dsh
cd deepseek-harness && ./install.sh

# 方式二: 单文件 (无 git 环境)
curl -fsSL -o deepseek-harness https://raw.githubusercontent.com/199084/termux-open-dsh/main/deepseek-harness
chmod +x deepseek-harness && ./deepseek-harness
```

> 默认安装位置: Termux 下 `${PREFIX}/bin`, 其他环境 `~/.local/bin`。
> 也可以 `./install.sh /自定义/目录`。

## 用法

| 命令 | 说明 |
|---|---|
| `deepseek-harness` | 启动服务(若未运行)并打开浏览器 |
| `deepseek-harness start` | 仅启动服务 |
| `deepseek-harness stop` | 停止服务 |
| `deepseek-harness restart` | 重启服务 |
| `deepseek-harness status` | 查看状态 |
| `deepseek-harness logs` | 跟踪日志 |
| `deepseek-harness logs 20` | 仅打印最近 20 行 |
| `deepseek-harness open` | 仅唤起浏览器 |
| `deepseek-harness check` | 手动检查重复插件 id (start 前会自动执行) |
| `deepseek-harness help` | 帮助 |

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DSH_LAUNCHER_HOST` | `127.0.0.1` | 监听地址 |
| `DSH_LAUNCHER_PORT` | `3080` | 端口 |
| `DSH_WEB_LOG` | `~/.dsh/web.log` | 日志文件 |
| `DSH_PIDFILE` | `~/.dsh/web.pid` | 进程文件 |
| `DSH_WAIT_MAX` | `60` | 就绪等待秒数 |
| `DSH_CLI` | 自动检测 | dsh CLI 路径(如 `DSH_CLI=/data/data/com.termux/files/usr/bin/dsh`) |

## 支持矩阵

| 环境 | 启动/停止 | 浏览器唤起 | 验证程度 |
|---|---|---|---|
| Termux (aarch64, musl) | ✅ | ✅ `termux-open-url` | ✅ 实测 |
| Linux (glibc) | ✅ | ✅ `xdg-open` | ⚠️ 逻辑兼容, 未实测 |
| macOS | ✅ | ✅ `open` 未内置, 需自行打开 | ❌ 未验证 |

## 常见问题

**Q: 启动后 `Failed to load native module: pty.node`?**
A: Termux 的 musl 与官方预编译的 glibc 二进制不兼容。在 DSH 安装目录下用本机工具链重编译一次即可:

```sh
cd /usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/node-pty
node-gyp rebuild
```

**Q: 端口被占用, 服务起不来?**
A: 换端口:`DSH_LAUNCHER_PORT=8080 deepseek-harness start`。也可以先 `stop` 再 `start`, 或检查 `logs`。

**Q: `stop` 提示"未在运行"但服务还在?**
A: 可能是其他方式启动的进程。确认后可用 `deepseek-harness stop --force` 按进程名兜底清理。

## 开发

```sh
shellcheck deepseek-harness install.sh   # 静态检查
./install.sh /tmp/test-dir                  # 试安装
```

## License

[MIT](./LICENSE)