# TUI 阶段交付记录（已冻结）

2026-11-23 起，项目主界面改为本地 Web。

## 原 README

对话式个人职业资料与 Markdown 简历定制 TUI。

技术基线：TypeScript strict、React 19.3、Ink 8、pnpm、Vite+。

```sh
vp install
pnpm build
pnpm start
```

`daijob --help` 提供非交互帮助。归档记录与详细任务计划见 [docs/rebuild.md](docs/rebuild.md)。

当前已交付 P1.1～P1.20 的功能与 P1.21 的自动串联验收：全屏文字导航、本地资料与来源、简历式资料直接编辑、自动保存与撤销、文本／托管图片输入、首个真实 Provider、任务执行、资料计划审阅、统一确认、导入去重合并与待处理计划恢复。未配置模型也能维护资料和手动整理文字原文。实际操作见 [CLI 使用说明](apps/cli/README.md)，资料维护新验收见 [资料页重构验收](docs/p1-profile-resume-acceptance.md)，串联边界见 [第二里程碑验收](docs/p1-milestone-two-acceptance.md)。外部真实服务完整串联及宿主实机复验仍待完成，第二里程碑未标为完整通过。P2.1 已交付岗位列表、独立会话、文字／截图 JD 核对、修订和工作区隔离，见 [岗位工作区验收](docs/p2-job-workspaces.md)；P2.2 已交付要求分类、来源定位、交互核对与统一确认，见 [岗位要求验收](docs/p2-jd-requirements.md)。P2.3 已交付已确认资料的结构化过滤、全文索引及重建命令，见 [资料索引验收](docs/p2-profile-index.md)。P2.4 已交付按要求检索、命中理由、定性匹配、上下文预算与修订／图片来源定位，见 [按要求检索验收](docs/p2-requirement-retrieval.md)。P2.5 已交付四类结构化建议、来源约束、逐项审阅、讨论和候选保存，见 [建议审阅验收](docs/p2-job-suggestions.md)。P2.6 已交付补充事实追问、讨论、手动整理、明确资料确认、索引更新与原岗位建议恢复，见 [补充事实验收](docs/p2-job-followup.md)。P2.7～P2.11 已交付手动选材、排序与锁定、建议应用及撤销、最终正文统一确认、确定性 Markdown 预览与安全文件导出，见 [选材编排](docs/p2-resume-arrangement.md)、[建议应用](docs/p2-resume-suggestions.md)、[最终确认](docs/p2-resume-confirmation.md)、[Markdown 预览](docs/p2-resume-markdown.md)和[安全导出](docs/p2-resume-export.md)。 本轮全部提交后停止；P2.R 完整闭环、真实服务及宿主实机联验另行验收。
