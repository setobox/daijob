# daijob

daijob 是一个本地优先、CLI-first 的个人求职 Agent。MVP 围绕已确认的个人信息和具体 JD，持续完成岗位理解、招聘沟通、定向简历、60 秒自我介绍、普通面试准备和 Markdown 导出。

首版只提供 CLI/TUI，不包含 Web、桌面端、模拟面试、职位搜索、自动投递、职位跟踪、匹配分数或云同步。

## 环境要求

- Node.js 22.18 或更高版本
- pnpm 11.24
- 项目使用 Vite+（`vp`）执行检查、测试和构建

安装并构建：

```bash
vp install
vp run -r build
```

配置一个 OpenAI 兼容模型服务。使用官方 OpenAI 接口时：

```powershell
$env:DAIJOB_MODEL = "模型 ID"
$env:DAIJOB_API_KEY = "API Key"
```

使用本地或其他兼容服务时：

```powershell
$env:DAIJOB_MODEL = "模型 ID"
$env:DAIJOB_BASE_URL = "http://localhost:11434/v1"
```

启动 TUI：

```bash
node packages/cli/dist/index.mjs
```

## 首次运行

`daijob` 会检查用户全局目录 `~/.daijob` 和当前目录 `.daijob`：

- 只有一处存在时自动使用该目录。
- 两处都存在时显示选择页。
- 两处都不存在时要求选择全局或当前目录，确认后才创建目录。
- 非交互终端无法选择时只打印候选路径，不创建数据目录。

Shell 子命令无法显示全屏选择页；在两处都存在或都不存在时使用当前目录 `.daijob`。需要明确选择时，请先在目标目录运行交互式 `daijob`。

数据以明文保存在本地。发送模型请求时，当前任务相关的 Profile、JD、简历和会话历史会发送给用户配置的模型服务。

## 推荐 MVP 使用路径

1. 执行 `/add <简历路径>`，检查模型整理出的个人信息并确认。
2. 执行 `/job <JD 文本或文件>`，或直接输入“看下这个 JD，怎么发起沟通。JD：……”。
3. 在同一会话继续询问 HR 回复、简历适配、自我介绍或面试准备。
4. 完成型结果出现保存确认时选择“保存”，或执行 `/export` 多选当前会话内容。
5. 退出并重新启动后，从会话列表继续；手动编辑 Profile Markdown 后执行 `/refresh`。

自然语言示例：

```text
看下这个 JD，怎么发起沟通。JD：……
JD：…… HR：你好，请问最近有考虑新的工作机会么？我该怎么回复？
适配这家 JD，简历该怎么改？
生成修改后的简历 md。
围绕这个简历和 JD，生成一分钟的自我介绍。
整理这家岗位的面试准备重点，不要模拟面试。
将当前会话内容保存。
```

## 命令

Shell 子命令和 TUI 内斜杠命令复用相同的 Tool Registry。

| 命令                                               | 用途                                     |
| -------------------------------------------------- | ---------------------------------------- |
| `add [简历路径]` / `/add`                          | 导入并确认个人信息                       |
| `refresh [Profile ID]` / `/refresh`                | 重新读取手动修改后的 Profile Markdown    |
| `job [JD 文件或文本]` / `/job`                     | 创建 Job 会话并保存 JD                   |
| `list` / `/list`                                   | 返回并刷新会话列表                       |
| `resume generate\|edit` / `/resume generate\|edit` | 生成或修改版本化 Markdown 简历           |
| `agent [标题]` / `/agent`                          | 沿用或选择 Profile 后创建通用 Agent 会话 |
| `export [文件名]` / `/export`                      | 多选并导出当前会话内容                   |
| `help` / `/help`                                   | 显示命令、当前 Profile/Job 和快捷键      |
| `delete [会话 ID]` / `/delete`                     | 确认后删除会话；导出文件保留             |

在输入框键入斜杠命令前缀后按 `Tab` 可补全唯一匹配项或查看候选命令。

## TUI 键盘操作

- `↑` / `↓`：移动页面中的选择。
- `Enter` / `→`：确认、进入或发送。
- `←`：返回或取消；输入框聚焦时移动光标。
- `Space`：在多选页勾选或取消。
- `PageUp` / `PageDown`：滚动长对话。
- 两秒内按两次 `Esc`：返回上一级。
- 两秒内按两次 `Ctrl+C`：退出。
- 对同一会话两秒内按两次 `Ctrl+X`：删除会话。

TUI 支持中文与 Emoji 光标、多行粘贴、窄终端、流式输出和待处理交互恢复。工具运行期间不会接受重复提交；退出会取消未完成请求，但不会回滚已经完成的工具结果。

## 支持的文件与输出

Profile 导入支持：

- UTF-8 Markdown（`.md`）
- UTF-8 文本（`.txt`）
- 文本型 PDF（`.pdf`）
- DOCX（`.docx`）

扫描 PDF/OCR、旧 `.doc` 和网络文件不在 MVP 范围内。解析失败时会保留原文件并给出恢复建议。

数据目录结构：

```text
.daijob/
├── manifest.json
├── profiles/<profile-id>/
│   ├── profile.json
│   └── 姓名-岗位(n).md
├── jobs/<job-id>/
│   ├── job.json
│   └── jd.md
├── sessions/<session-id>.json
├── resumes/*.md
└── exports/*.md
```

所有生成文件使用独占、版本化创建，不覆盖已有文件。自动工具不能写入当前 `.daijob` 之外；删除工具不向模型开放。MVP 只支持单进程写入同一个数据目录。

## 真实性与 Tool Calling 边界

- Agent 只能使用已注册且明确向模型暴露的工具，不能执行任意 Shell 或任意文件操作。
- JD 要求不等于用户具备该能力；模型只能改写和组织 Profile 中存在的事实。
- 缺少 Profile、JD 或必要经历时会询问或给出 `/add`、`/job` 等恢复路径。
- 同一 `toolCallId` 的审批恢复或重试不会重复创建 Profile、Job、Session 或文件。
- 模型不支持 Tool Calling 时不会模拟执行，而是提示对应斜杠命令。

## 开发与验证

```bash
vp check
vp run -r test
vp run -r build
```

实现阶段与验收门禁见 [IMPLEMENTATION_ROADMAP.md](./IMPLEMENTATION_ROADMAP.md)，发布前操作见 [MVP 手工验收清单](./MVP_ACCEPTANCE_CHECKLIST.md)。产品范围以项目 PRD 为准。
