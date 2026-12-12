# termux-open-dsh

在 Termux / Linux / macOS 用一条命令启动 DeepSeek Harness Web。非官方工具。

```sh
dshweb
```

v3 把旧版 600 行 shell 管理脚本换成单个 Node 程序，只用内置模块。DSH 本来就需要 Node，不再额外依赖 curl、wget、pgrep、setsid 或 nohup。

## 安装

先安装适合当前 DSH 版本的 Node.js（当前 DSH 0.2.2 要求 Node ≥24.9）。

```sh
git clone https://github.com/199084/termux-open-dsh
cd termux-open-dsh
sh install.sh
```

默认更新 PATH 中已有的 `deepseek-harness`；否则安装到 Termux 的 `$PREFIX/bin`，其他环境安装到 `~/.local/bin`。可以用 `sh install.sh /目标/bin` 指定目录。

安装时同时复制辅助脚本，并让 `dshweb` 指向 `deepseek-harness`，避免两个命令运行不同版本。覆盖前的文件保存在目标目录的 `.dsh-launcher-backup/`。也可以用 `node ./deepseek-harness` 直接运行仓库中的版本。

## 启动更简单

默认启动只做四件事：确认当前实例 → 启动 DSH → 等待应用真正就绪 → 按需打开浏览器。

- **不在启动时安装或更新插件**，断网也能启动已安装的 DSH。
- **不在每次启动前扫描和修改配置**；检查、修复都有明确命令。
- **可选 Node 原生编译缓存**，用 `DSH_LAUNCHER_COMPILE_CACHE=1` 开启；当前 proot 实测收益不稳定，默认关闭。
- **进程内完成 HTTP 轮询与等待**，不再每 0.1 秒创建 curl、date、cat、tail 等子进程。
- **以 DSH 的应用就绪日志加 HTTP 响应确认成功**，不会把刚监听端口、HTTP 500 或其他网站当作启动完成。
- **加载时每 5 秒显示已用时间**；完整启动等待上限默认为 10 分钟，避免较慢的首次加载被 2 分钟超时打断。
- **并发启动合并为一个实例**；停止时校验 PID 与进程启动时间，避免 PID 复用误杀，并清理 v3 启动的进程组（Linux）。
- 浏览器使用日志中的认证 URL，终端提示不显示 token。日志与状态文件默认私有。

本次重构尚未证明 DSH 完整启动大幅加速；DSH 本身的模块加载仍占主要时间。启用编译缓存时首次填充也可能稍慢。具体测量和限制见 [docs/performance.md](docs/performance.md)。

## 命令

| 命令 | 作用 |
|---|---|
| `dshweb` | 启动并打开浏览器 |
| `dshweb start` | 仅后台启动；已运行时直接返回 |
| `dshweb stop` / `restart` | 停止 / 重启当前实例 |
| `dshweb status` | 检查进程与应用就绪状态；未就绪返回 1 |
| `dshweb logs [N]` | 跟踪日志，或打印最后 N 行 |
| `dshweb open` | 打开当前实例的认证地址 |
| `dshweb check [--fix]` | 检查重复插件 ID；`--fix` 备份后修复 |
| `dshweb compat` | 为旧 pi2dsh provider 添加角色兼容设置 |
| `dshweb opencode [status\|install\|update]` | 查看 / 安装 / 更新可选 OpenCode 插件 |
| `dshweb version` / `help` | 版本 / 帮助 |

`deepseek-harness` 和 `dshweb` 是同一个启动入口。旧版 PID 记录可被识别；v3 不再按模糊进程名批量停止其他实例。未由启动器管理的 `dsh web` 进程，需要先自行停止，再交给启动器管理。

## 配置

| 环境变量 | 默认值 / 说明 |
|---|---|
| `DSH_HOME` | `~/.dsh`，统一 DSH 数据、profile、日志和缓存目录 |
| `DSH_LAUNCHER_HOST` | `127.0.0.1`；可设具体网卡地址，不接受 `0.0.0.0` / `::` |
| `DSH_LAUNCHER_PORT` | `3080`，实际传给 DSH |
| `DSH_CLI` | 自动查找 `dsh`，也可指定 CLI 文件 |
| `DSH_PROFILE_NAME` | `web` |
| `DSH_PROFILE_DIR` | `$DSH_HOME/profiles/$DSH_PROFILE_NAME`；自定义路径必须与 DSH 实际解析路径一致 |
| `DSH_PIDFILE` | `$DSH_HOME/web.pid`；多实例需要分别设置 |
| `DSH_WEB_LOG` | `$DSH_HOME/web.log`；多实例需要分别设置 |
| `DSH_WAIT_MAX` | `600` 秒，真实经过时间；加载中每 5 秒显示已用时间；超时保留进程和记录，可再次 `start` 等待 |
| `DSH_POLL` | 默认前 1 秒每 0.1 秒，之后每 0.5 秒；设置后始终使用指定间隔 |
| `DSH_STOP_WAIT` | `10` 秒，随后对已验证的进程升级为 SIGKILL |
| `DSH_LAUNCHER_COMPILE_CACHE` | 默认关闭；`1` 启用（随附退出时缓存落盘辅助脚本） |
| `NODE_COMPILE_CACHE` | 用户已设置时优先使用；启用缓存而未指定目录时使用 `$DSH_HOME/cache/node-compile` |
| `NODE_DISABLE_COMPILE_CACHE` | 尊重 Node 的缓存禁用设置 |
| `DSH_LAUNCHER_PRECHECK` | 默认关闭；`1` 启动前执行重复检查修复和角色兼容修复 |
| `DSH_LAUNCHER_OPENCODE2DSH` | 默认关闭；`1` 恢复旧版缺失插件自动安装行为，会联网 |
| `DSH_LAUNCHER_OPENCODE2DSH_PKG` | `@opencode2dsh/dsh-plugin` |
| `DSH_LAUNCHER_PROXY` | 默认空；设置代理命令后调用其 `start`，最长等待 15 秒 |
| `DSH_LAUNCHER_TRUSTED_HOSTS` | 额外可信主机，逗号或空格分隔 |
| `DSH_LAUNCHER_DIR` | 辅助脚本目录，默认与启动器同目录 |
| `DSH_CHECK` / `DSH_COMPAT_FIX` | 辅助脚本路径覆盖 |

例：

```sh
# 独立端口和数据目录
DSH_HOME="$HOME/.dsh-test" DSH_LAUNCHER_PORT=3081 dshweb start

# 设备上可自行比较编译缓存收益
DSH_LAUNCHER_COMPILE_CACHE=1 dshweb start
```

## 维护和排错

**启动失败**：`dshweb logs 40`。启动进程提前退出时立即报告；不删除仍在初始化的超时进程。

**重复插件**：先运行 `dshweb check`；确认结果再 `dshweb check --fix`。检查器支持 bundle 的多个 patch 层，区分顶层插入项与预设内部的插件 ID。它是保守的文本检查器，不执行 YAML `!!js` 表达式，也不代替 DSH 的完整配置校验。

**旧 provider 拒绝 developer 角色**：`dshweb compat`。此命令针对旧 pi2dsh 格式，不需要对每次启动都执行。

**旧客户端补丁**：仓库保留 `dsh-client-speedup.js` 和 `dsh-combo-cache.js` 供旧版 DSH 维护，默认启动不应用它们。DSH 0.2.2 的客户端已经改为按需生成，旧 combo 缓存补丁会拒绝修改这种新实现。

**Termux 原生与 proot**：原生 Termux 使用 Android bionic；Alpine proot 使用 musl。遇到原生模块问题时，应按实际 Node 平台重建，不能直接套用 glibc 二进制。

**多实例**：除端口以外，还需要独立的数据目录或独立 PID/日志文件。同一个 PID 文件对应一个实例。

## 验证

```sh
node --check deepseek-harness
python3 -m unittest discover -s tests -p 'test_*.py' -v

# 隔离真实 DSH 性能对比，不使用用户的 profile / 密钥 / MCP
# 旧版本可以通过 git show 77e994b:deepseek-harness > /tmp/dsh-v2 获得
python3 tests/benchmark.py --baseline /tmp/dsh-v2 --runs 3
```

集成测试使用独立临时数据目录和假 DSH 服务，覆盖启动/重启/停止、崩溃、超时、并发、PID 复用、端口占用、认证、子进程清理、插件安装开关、缓存与安装布局。真实测试细节和局限见性能报告。

[MIT License](LICENSE)
