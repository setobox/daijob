# DAIJOB

对话式个人职业资料与 Markdown 简历定制 TUI。

技术基线：TypeScript strict、React 19.3、Ink 8、pnpm、Vite+。

```sh
vp install
pnpm build
pnpm start
```

`daijob --help` 提供非交互帮助。归档记录与详细任务计划见 [docs/rebuild.md](docs/rebuild.md)。

当前已交付 P1.1～P1.11：全屏文字导航、真实本地资料与来源、紧凑表单、文本片段输入、明确标注的模拟对话及通用交互面板。尚未接入真实模型。实际键位见 [CLI 使用说明](apps/cli/README.md)，验证范围见 [第一里程碑记录](docs/p1-milestone-one.md)。
