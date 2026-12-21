# 参与维护

## 报告问题

请先查看[常见问题](docs/faq.md)。在[问题反馈区](https://github.com/setobox/daijob/issues)说明期望行为、实际表现、最短复现步骤、操作系统、浏览器及「设置」显示的版本。涉及个人资料时，请用虚构内容重现。不要附带密钥、数据库、原始简历或未遮挡的截图。

## 本地开发

需要 Node.js 22.18 以上、Vite+ 和 Edge。工作区在根目录声明 pnpm 版本。先读[工程规范](docs/dev-standards.md)和[系统架构](docs/architecture.md)。

```sh
vp install --frozen-lockfile
vp run dev
```

开发入口会构建核心与本地服务，然后启动 API 和支持热更新的 Web 界面。使用终端输出的地址。通过 `DAIJOB_HOME` 指向独立目录，避免开发期间修改日常求职资料。

## 编辑手册

用户页面位于 `docs/`。手册与仓库共用 Markdown，更新记录只维护根目录的 [CHANGELOG.md](CHANGELOG.md)。新页面在 `tools/docs/site.ts` 的目录中登记。插图放在 `docs/images/`，用 SVG 示意操作和数据关系，不使用填充了人物、职位、单位的界面实拍。

```sh
vp run docs:dev
vp run docs:build
```

独立站入口为 `docs/dist/index.html`，可直接打开或将整份目录放到静态服务器。Web 构建同时输出相同内容到 `apps/web/dist/docs/`。站内文件使用相对链接，搜索在浏览器本地运行。

## 提交改动前

每次改动聚焦一个用户问题。描述影响范围、验证命令、数据迁移风险和恢复方法。涉及界面时附桌面与手机的浅色、深色截图。涉及用户可见行为时，在[更新记录](CHANGELOG.md)的「待发布」节写明变化。

```sh
vp check
vp run -r typecheck
vp run typecheck:tools
vp run -r build
vp test
vp run docs:build
vp run release:check
vp -C apps/web run --no-cache test:e2e
```

先构建再验证，命令行的 PDF 和手册检查需要完整安装包内容。版本与分发规则见[版本维护](docs/releases.md)。
