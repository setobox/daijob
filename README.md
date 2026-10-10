# DAIJOB

对话式个人职业资料与 Markdown 简历定制 TUI。

技术基线：TypeScript strict、React 19.3、Ink 8、pnpm、Vite+。

```sh
vp install
pnpm build
pnpm start
```

`daijob --help` 提供非交互帮助。归档记录与详细任务计划见 [docs/rebuild.md](docs/rebuild.md)。

当前已交付 P1.1～P1.20：全屏文字导航、本地资料与来源、紧凑表单、文本／托管图片输入、首个真实 Provider、任务执行、资料计划审阅、统一确认、导入去重合并与待处理计划恢复。未配置模型也能维护资料和手动整理文字原文。实际操作见 [CLI 使用说明](apps/cli/README.md)，最新验证范围见 [导入与恢复记录](docs/p1-import-recovery.md)；第二里程碑完整验收与岗位／简历业务按后续任务交付。
