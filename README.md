# termux-open-dsh

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Termux & Linux](https://img.shields.io/badge/Platform-Termux%20%7C%20Linux-green.svg)](#)

专为 **Termux (Android)** 与 **Linux** 本地环境打造的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 零依赖启动器与后台守护工具。一条命令即可完成后台运行、健康检查等待、安全优雅停机以及移动端浏览器自动唤起。

> **免责声明**：本项目为非官方社区工具，与 DeepSeek 官方无关。

---

## 解决的痛点

在 Termux 或无桌面 Linux 环境中直接运行 `dsh web` 时，通常会遇到以下问题：

1. **Node.js 内部参数要求**：DSH 的 HMR 服务强依赖 `--expose-internals` 启动参数，直接执行 `dsh web` 会导致进程报错退出。
2. **移动端终端守护缺失**：在手机端退出 Termux 前台后进程容易中断，缺乏开箱即用的后台守护、PID 校验与平滑停机机制。
3. **插件配置冲突（Duplicate Loader Entry ID）**：当已安装的 Bundle 插件与手写 `cordis.patch.yml` 出现同名 ID 时，DSH 启动阶段会直接崩溃抛错。
4. **C 扩展库跨架构编译兼容**：Termux (musl / bionic libc) 默认拉取的 `node-pty` 二进制为 glibc 架构，导致终端相关功能异常。

---

## 核心特性

- **零外部依赖**：纯 POSIX Shell 编写，仅依赖系统内置的 `curl` 与 `grep`，轻量无负担。
- **自动注入运行参数**：自动嗅探 Node.js 路径，透传 `--expose-internals`，确保 Web 服务正常启动。
- **插件冲突自愈**：内置 `dsh-check-duplicates.js`，启动前自动比对已声明插件与手写 Patch，自动备份并清除冗余 ID，防止启动崩溃。
- **智能浏览器唤起**：在 Termux 下自动调用 `termux-open-url`，在 Linux 桌面环境自动回退至 `xdg-open`。
- **安全进程管理**：支持严格的 `/proc` PID 校验与跨信号优雅停机（`SIGTERM` → 超时升级 `SIGKILL`），杜绝误杀其他进程。

---

## 验证环境

| 测试平台 | 架构 / C 库 | 验证状态 |
| :--- | :--- | :--- |
| **Android (Termux)** | aarch64 / bionic | ✅ 实测通过（后台守护、进程校验、浏览器唤起） |
| **Linux (Ubuntu / Debian)** | x86_64, aarch64 / glibc | ✅ 实测通过（插件去重自愈、服务生命周期） |
| **macOS / Windows** | - | ⚠️ 暂未做针对性适配 |

---

## 快速开始

### 1. 安装与部署

```bash
# 克隆仓库
git clone https://github.com/199084/termux-open-dsh.git
cd termux-open-dsh

# 赋予执行权限并安装到系统路径
chmod +x deepseek-harness install.sh
./install.sh
```

### 2. 基础命令

```bash
# 启动 DSH Web 服务并在就绪后自动打开浏览器
deepseek-harness start

# 前台运行（查看实时输出）
deepseek-harness run

# 查看当前运行状态与 PID
deepseek-harness status

# 停止后台服务
deepseek-harness stop

# 重启服务
deepseek-harness restart

# 查看服务实时日志
deepseek-harness logs -f
```

---

## 环境变量配置

支持通过环境变量自定义服务参数（可在 `~/.bashrc` 或 `~/.zshrc` 中导出）：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `DSH_LAUNCHER_HOST` | `127.0.0.1` | Web 服务监听地址 |
| `DSH_LAUNCHER_PORT` | `3080` | Web 服务端口号 |
| `DSH_WEB_LOG` | `$HOME/.dsh/web.log` | 日志文件存储路径 |
| `DSH_PIDFILE` | `$HOME/.dsh/web.pid` | PID 锁文件路径 |
| `DSH_WAIT_MAX` | `60` | 启动健康检查最大等待时间（秒） |
| `DSH_CLI` | 自动探测 | 自定义 `dsh` CLI 脚本路径 |

---

## 常见问题排查

### Termux 下 `node-pty` 启动报错
如果日志中提示 `node-pty.node` 相关的动态链接错误，请在 Termux 中执行本地重编译：
```bash
pkg install build-essential python nodejs
cd ~/.dsh/profiles/web/node_modules/node-pty
npm run install --build-from-source
```

---

## 开源协议

本项目基于 [MIT 协议](LICENSE) 开源。
