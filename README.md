<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/brand/intro-dark.svg">
    <img src="apps/web/public/brand/intro-light.svg" width="960" alt="履历复杂维护多份简历太麻烦？大丈夫～（だいじょうぶ） DAIJOB">
  </picture>
</p>

# daijob

本地运行的个人资料库与多岗位简历工作台。

界面提供浅色、深色和跟随系统主题，侧栏“关于”可查看项目缘起和技术鸣谢。界面开发请先阅读 [UI 规范与问题记录](docs/ui-guidelines.md)。

**整理完整经历 → 分块维护历史 → 组合岗位简历 → 比较并确认关联更新 → 导出 PDF。**

每段经历只需维护一份。前端、全栈、H5、小程序等简历可以选择不同内容，保留各自表达；来源修改后，明确显示哪些简历需要更新。

## 开始使用

需要 Node.js 22.18+、pnpm 和项目使用的 Vite+。推荐 Node.js 24 LTS。

```sh
vp install
pnpm pdf:setup
pnpm build
pnpm start
```

`pnpm start` 监听 `http://127.0.0.1:4317` 并打开浏览器。关闭终端可停止服务。PDF 首次使用需要下载 Playwright Chromium；Linux 还需要 Chromium 的系统依赖和中文字体，例如 Noto Sans CJK。

开发模式：

```sh
pnpm dev
```

开发页面为 `http://127.0.0.1:5177`，API 为 `4317`。入口检查端口占用，构建共享包后启动前端、服务端及源码监视。前端保存后热更新，服务端构建变化后自动重启。

## 使用流程

1. **资料库**：导入 MD、UTF-8 TXT、文本型 PDF、DOCX，或新建资料。导入先产生待确认草稿，检查重复内容后新建、合并或跳过。可以选择 AI 拆分独立经历，结果仍需确认。
2. **维护资料**：编辑自动保存草稿；“保存版本”才创建正式版本。历史支持任意两版比较，恢复会创建新版本；归档后保留原引用。
3. **简历**：为岗位创建方案，从资料库选材，调整顺序、显隐和岗位表达。“仅修改当前岗位表达”不会改变来源。简历保存时记录完整引用关系。
4. **关联更新**：来源变化后出现更新提示。比较事实变化、当前表达和确认后的表达，可逐项或批量确认。定制过的表达需要手动复核，批量操作遇到并发冲突整批回滚。
5. **预览与导出**：先保存简历，再预览和导出中文 A4 PDF。导出固定资料、简历、模板版本和实际文件，可以备注公司／岗位。历史下载不会重新生成。
6. **助手**：在设置中配置生成模型，选择最新资料、简历引用与 JD，或历史 PDF 快照作为范围。回答显示来源片段；选择改写目标后，AI 可以提出正文修改建议，确认后才写入正式资料。

资料编辑、历史查看、简历组合和 PDF 导出均可在没有模型配置时使用。

## 模型与 Jev

设置中支持 OpenAI 兼容的生成接口。填写服务商的接口地址、模型名称和凭据；本地无鉴权模型可留空凭据。保存后前端只收到地址、模型名和凭据是否存在，不能读取已保存的密钥。

Embedding 单独配置、默认关闭。开启后在后台索引已确认资料。关键词检索使用 SQLite FTS5 与中文分词；关键词和向量结果以 RRF 融合，最多召回 20 个候选、选取 8 个片段。向量未就绪或服务不可用时退回关键词，并显示实际模式。JD 始终标注为岗位要求。

**Jev 默认关闭且完全可选。** 配置凭据但不开启时不会调用，也不会显示简历评分入口。开启后使用 [TypeSafe 官方 API](https://docs.typesafe.ai/api)，默认模型 `jev-latest`：

- 在基础召回后按四级相关性重排；失败时保留基础检索并提示。
- 主动评估事实支撑、表达清晰度、成果具体度及逐项 JD 覆盖。保存实际模型、规则版本、输入引用和概率信息；内容变化后标记过期。
- 评分失败可以重试，不产生替代分数。文字建议来自生成模型；“资料未提供证据”不等于“用户没有能力”。

AI 请求仅在启用相应功能时发送至你配置的服务。资料库本身保存在本机。

## 数据与备份

默认目录是用户主目录下的 `.daijob`：

```text
.daijob/
  workspace.sqlite       # 资料、草稿、版本、引用、提案、会话、设置与任务
  workspace.sqlite-wal   # SQLite 运行期间可能存在
  attachments/           # 原始导入文件
  exports/               # 不可变 PDF 文件
```

在设置页下载 `.json.gz` 完整备份。备份包括版本、草稿、会话、附件及 PDF，**不包括模型凭据**。恢复会校验文件并创建独立目录，当前工作区不被覆盖。停止服务，将数据目录指向恢复结果后重启，重新配置模型凭据。

Windows PowerShell 示例：

```powershell
$env:DAIJOB_DATA_DIR = 'D:\MyData\daijob-restored-实际目录名'
pnpm start
```

也可在服务完全停止后复制整个数据目录。在线备份限 100 MiB；更大的工作区请使用完整目录备份。

| 环境变量          | 默认值      | 用途                              |
| ----------------- | ----------- | --------------------------------- |
| `DAIJOB_DATA_DIR` | `~/.daijob` | 独立数据目录                      |
| `DAIJOB_PORT`     | `4317`      | 生产服务端口；开发代理固定为 4317 |
| `DAIJOB_NO_OPEN`  | 未设置      | 设为 `1` 时不自动打开浏览器       |

只监听本机，校验 Host 与 Origin。不要把此服务通过代理暴露到公网。

## 工程结构

```text
apps/web       Vue 3 / Router / UnoCSS / VueUse，无 SSR
apps/server    Fastify、文件解析、模型适配、Jev、PDF、任务与备份
packages/core  Zod 契约、资料、简历、提案、版本、RAG 与 Agent 编排
packages/model 复用的生成模型流式调用适配
tools          开发与端到端测试入口
```

领域服务通过 `WorkspaceStore`、`Generator`、`Embedder`、`Reranker`、`TaskRunner` 接口访问外部能力。SQLite 适配位于 core 的 `store.ts`，由 server 创建和管理；不可变记录由数据库触发器保护，写入采用事务和版本比较。

保留 pnpm、Vite+、Vitest 工具链。Vue 使用 `vue-tsc` 和包内 TypeScript 5.9，避免当前 vue-tsc 与根工作区 TypeScript 7 的不兼容。

不保留旧 CLI/TUI，不实现旧数据迁移或兼容存储。普通简历文件导入属于新产品功能。

## 验证

```sh
vp check
vp run -r typecheck
vp run -r test
vp run -r build
pnpm test:e2e
```

测试使用临时数据目录。浏览器测试使用可控模型边界，实际生成接口另外做脱敏验证；它们不应混为真实服务验收。实施状态和验收记录见 [改造记录](docs/implementation-plan.md)。

目前不包含云同步、账号体系、桌面安装包、OCR、外部知识库、自动投递或模板市场。
