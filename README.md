# Daijob

本地优先的个人求职副驾——职业事实放在本机，每个岗位几分钟内拿到一份有依据、能直接投的简历。

## 它能做什么

- 在本机整理和维护职业资料，并保留资料来源。
- 为每个岗位保存 JD（文字或截图），拆解出必需项、加分项和职责。
- 根据已确认的职业事实，为岗位定制有依据的简历。（开发中）
- 预览并导出可投递的 PDF 与 Markdown 简历。（开发中）
- 通过可配置的 AI 服务协助分析岗位和调整表达；由你核对后再应用。（开发中）

## 隐私

职业资料和岗位数据保存在本机。API Key 不出本机，不发送遥测。

## 开始使用

环境要求：Node.js ≥ 22.18、pnpm。

```sh
vp install
pnpm build
pnpm start
```

当前可用入口为 CLI；运行 `daijob --help` 查看帮助。主界面将迁移到本地 Web，相关功能开发中。

## 开发

在仓库根目录构建本地服务，然后分别在两个终端启动 API 和 Web：

```sh
pnpm --filter @daijob/server... build
pnpm --filter @daijob/web dev:api
pnpm --filter @daijob/web dev
```

打开终端显示的 Web 地址。开发服务器默认将 `/api` 转发到 `http://127.0.0.1:4318`，也可在 Web 开发服务器的启动环境中用 `DAIJOB_API_URL` 指定地址。

构建本地服务后，可运行 `pnpm --filter @daijob/web test:e2e`。测试使用系统 Edge 和临时 `DAIJOB_HOME`，截图写入 `test-results/screens/w0.3/`。

- [开发规范](docs/dev-standards.md)
- [Web 路线图](docs/web-roadmap.md)
- [TUI 阶段交付记录（已冻结）](docs/history.md)
