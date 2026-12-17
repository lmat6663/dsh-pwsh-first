# dsh-pwsh-first

> 强制 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 智能体统一使用 PowerShell 7（`pwsh`），少走 `cmd.exe`、Windows PowerShell 5.1、bash 或 WSL 的弯路，减少命令失败重试带来的错误和 Token 浪费。

这是一个仅 Host 端的 DSH 插件包（bundle），在 **DSH Desktop 0.3.0-rc.3 + Windows + PowerShell 7.7.1** 上开发并实测通过。

## 特性

- **系统提示规范**：注册名为 `pwsh-first:rules` 的精简提示段落（约 150 Token），要求只用 `pwsh` 工具与原生 PowerShell 7 语法；优先 cmdlet 而非 `where.exe` / `findstr` / `grep` / `sed`；文件读写交给 `read` / `grep` / `glob`；合并相关读取并精简输出；用 `workdir` 代替 `cd`。
- **命令守卫**：`pwsh` 工具的命令若以 `cmd`、`cmd.exe`、`powershell.exe`（5.1）、`bash`、`sh`、`wsl` 等外部 shell 开头（含 `&` 调用运算符、前导空格、完整路径写法），在**执行前**直接拒绝，并返回改写提示，例如 `cmd /c dir` → `Get-ChildItem`。只检查命令开头，正文里出现这些词不会误伤。
- **工具守卫**：若其他插件注册了 `bash`、`sh`、`cmd`、`powershell`、`powershell_ise`、`shell`、`wsl` 等 shell 工具，同样拒绝调用并引导改用 `pwsh`。
- **启动自检**：激活时调用 `pwshPath` 指定的可执行文件核对主版本号是否 ≥ 7，仅写日志；若确认缺失或低于 7，则在规则段落追加警告，提醒模型报告错误而不是回退旧版 PowerShell。沙箱导致的探测失败（如 `EPERM`）不会误报。
- **零侵入**：不新增工具、不联网、不写存储；停用插件后上述提示与守卫立即撤销，`pwsh` 工具本身不受影响。

## 环境要求

| 项目 | 要求 |
|---|---|
| DSH | 由 `package.json` 的 `engines.dsh` 限定为 `^0.3.0-rc.3` |
| 操作系统 | Windows（守卫针对 Windows 常见外部 shell） |
| PowerShell | PowerShell 7，`pwsh` 位于 `PATH` 中（Microsoft Store 版或 MSI 版均可） |

## 安装

本包使用 `@local/dsh-pwsh-first` 作为包名，这是 DSH 本地 bundle 的常见做法。安装前请把仓库克隆或下载到本机任意目录。

**方式一：DSH 界面**

打开 DSH 的「插件」页面 → 添加本地插件 → 选择本仓库目录。

**方式二：让 DSH 智能体安装**

在对话中让智能体调用 `plugin_manager`：

```json
{ "action": "install_bundle", "target": "<本仓库绝对路径>" }
```

该操作需要 `danger-full-access` 或一次用户授权。安装成功后：

- 配置档 `package.json` 的 `dependencies` 增加 `"@local/dsh-pwsh-first": "link:<本仓库路径>"`；
- `dsh.profile.bundles` 末尾加入 `@local/dsh-pwsh-first`；
- 配置档 `cordis.patch.yml` 中出现 `pwsh-first` 行（见[配置](#配置)），`application` 为 `applied` 即已实时生效。

> 想发布到你自己的 npm 作用域或改名时，请同步修改 `package.json` 的 `name` 与 `cordis.patch.yml` 中 `name`。

## 验证

安装后在对话中让智能体执行下面几类 `pwsh` 调用（本仓库的 [selftest.mjs](selftest.mjs) 也覆盖了同样的判定逻辑）：

| 调用 | 预期 |
|---|---|
| `$PSVersionTable.PSVersion.ToString()` | ✅ 执行，返回 `7.7.1` 这类 7.x 版本号 |
| `Get-ChildItem -File \| Select-Object -ExpandProperty Name` | ✅ 正常执行 |
| `Write-Output 'notes about cmd /c are just text'` | ✅ 正常执行（正文提及不误伤） |
| `cmd /c echo hi`、`cmd.exe /c ver` | 🛑 被守卫拒绝并提示改写 |
| `powershell.exe -NoProfile -Command 1`、`& powershell.exe ...`、带完整路径的 `...\powershell.exe` | 🛑 被守卫拒绝 |
| `bash -c ...`、`sh -c ...`、`wsl ...` | 🛑 被守卫拒绝 |

被拒绝时工具返回形如：

```text
pwsh-first: pwsh commands must not begin with cmd.exe, powershell.exe (Windows PowerShell 5.1), bash, sh, or wsl. Rewrite the command in native PowerShell 7 syntax and call the pwsh tool again (for example, `cmd /c dir` becomes `Get-ChildItem`).
```

## 配置

在配置档 `cordis.patch.yml` 的 `pwsh-first` 行修改 `config`（修改后重载或重启 DSH 生效；如启用 HMR 则自动生效）：

```yaml
- id: pwsh-first
  name: '@local/dsh-pwsh-first'
  config:
    guide: true
    blockForeignShellTools: true
    blockForeignShellCommands: true
    checkRuntime: true
    pwshPath: pwsh
    extraText: ''
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `guide` | `true` | 是否注入系统提示规范段落 |
| `guideText` | 内置文案（见 `index.js` 的 `GUIDE_TEXT`） | 自定义规范全文，替换内置段落 |
| `extraText` | `''` | 追加在内置规范之后的补充规则 |
| `blockForeignShellTools` | `true` | 是否拒绝其他 shell 工具 |
| `foreignShellTools` | `['bash','sh','cmd','powershell','powershell_ise','shell','wsl']` | 自定义要拒绝的工具名数组（大小写不敏感） |
| `blockForeignShellCommands` | `true` | 是否拒绝以外部 shell 开头的 `pwsh` 命令 |
| `checkRuntime` | `true` | 激活时是否核验 `pwshPath` 的版本（仅日志与告警） |
| `pwshPath` | `pwsh` | 自检所用的 PowerShell 7 可执行文件名或路径 |

关闭插件：在 DSH「插件」页禁用对应行，或从配置档移除该 bundle。

## 工作原理

`index.js` 导出标准的 Cordis 插件入口：

- `export const inject = ['tools', 'systemPrompt']` 声明依赖；
- `ctx.systemPrompt.section({ name: 'pwsh-first:rules', order: 500, text, interpolate: false })` 注入规范段落；
- `ctx.tools.guard((exec) => decide(exec, cfg))` 注册单调守卫：`bash` 等工具名直接拒绝；`pwsh` 工具的命令经 `FOREIGN_SHELL_HEAD` 正则检查首词；
- 所有注册都包在 `ctx.effect(...)` 中，插件卸载/禁用时自动撤销。

## 已知限制

- 命令守卫只看命令的**开头**（允许前导空白、`&` 调用运算符与 `.exe` 路径）；写在管道、分号之后的外部 shell（如 `Get-Date; cmd /c dir`）或经 `Invoke-Expression` 拼接的调用不会被拦截，这类情况依靠系统提示规范约束。
- 引号内含空格的带路径可执行文件（如 `& "C:\Program Files\...\bash.exe"`）不会被首词正则识别，同样由提示规范约束。
- 规范段落每次请求约增加 150 Token；收益来自更少的失败重试，对极短任务可能不划算，可按需通过 `guide: false` 关闭提示仅保留守卫。
- `pwsh` 工具实际用哪个执行器由 DSH 的 `pwsh-sandbox` 行决定；本插件只做规范、守卫与自检，不替换执行器。

## 开发与测试

需要 Node.js 20+（在 Node 24 上验证）。

```powershell
node --check index.js   # 语法检查
node selftest.mjs       # 逻辑自测，或 npm test
```

[selftest.mjs](selftest.mjs) 覆盖：允许的正常命令、以外部 shell 开头的各种写法（CMake 风格大小写、前导空格、`&` 调用、完整路径）、外部 shell 工具名、各配置开关，以及运行时 `probePwsh` 探测。

仓库文件：

| 文件 | 说明 |
|---|---|
| `index.js` | Host 插件实现 |
| `cordis.patch.yml` | bundle 插入的 `pwsh-first` 行与默认配置 |
| `package.json` | 包清单、`dsh.bundle.patch`、`engines.dsh` |
| `locale/*.json` | 插件管理器的中英文标题与描述 |
| `icon.svg` | 原创 `>_` 终端提示符图标 |
| `selftest.mjs` | 自测脚本 |

## English

`dsh-pwsh-first` is a Host-only plugin bundle for DeepSeek Harness on Windows. It keeps every agent on the built-in `pwsh` tool (PowerShell 7) with:

- a compact system-prompt section (~150 tokens) prescribing native PowerShell 7 syntax;
- a monotonic tool guard that rejects `pwsh` commands whose first word is a foreign-shell wrapper (`cmd`, `powershell.exe`, `bash`, `sh`, `wsl`, ...), plus other shell tools if any plugin registers them;
- an activation-time PowerShell 7 version probe (logged only).

No extra tools, network access, or storage are used. Install the directory as a DSH bundle (`plugin_manager` `install_bundle`, or the Plugins page). Tested with DSH Desktop 0.3.0-rc.3 and PowerShell 7.7.1. MIT licensed.
