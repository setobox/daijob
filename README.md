# Daijob

Daijob 用来在本机整理工作经历、项目和技能。平时把经历记在「事实库」里，投不同岗位时，再根据各自的岗位描述（JD）挑项目。你可以自己选，也可以让 AI 推荐项目并说明理由。

比如，同一个项目写进了三份简历，后来你补上了项目上线后的数据。在事实库改一次，到「简历」页点「同步经历」就能对照修改前后的内容。如果其中一份已经投出，只勾选另外两份就行。单独改写或锁定过的段落会保留原样。

[在线文档](https://setobox.github.io/daijob/) · [开始使用](https://setobox.github.io/daijob/start.html) · [更新记录](https://setobox.github.io/daijob/changelog.html)

![在事实库补充项目内容后，从三份简历中勾选两份同步](docs/images/career.svg)

## 运行

需要 [Node.js](https://nodejs.org/) 22.18 或更高版本。从源码运行还需要 [Vite+](https://viteplus.dev/guide/)。

从 [GitHub Releases](https://github.com/setobox/daijob/releases) 下载 `daijob-0.2.0.tgz`，在下载目录执行以下命令。首次安装需要联网下载依赖，之后直接运行 `daijob`。

```sh
npm install --global ./daijob-0.2.0.tgz
daijob
```

从源码运行时，在仓库根目录执行以下命令。下次启动只需最后一行。

```sh
vp install
vp run -r build
node apps/cli/dist/index.mjs
```

工作台会在浏览器里打开，默认地址为 `http://127.0.0.1:4318`。按 `Ctrl+C` 停止服务。端口和数据目录可通过[启动参数](docs/cli.md)修改。

## 从已有资料开始

- **手头有旧简历**　[导入文件或粘贴文字](docs/facts.md)，核对后保存。也可以直接新建一条项目经历。
- **已经有目标岗位**　[粘贴 JD](docs/jobs.md)，逐项查看哪些经历符合要求。各份简历可以选不同的项目，调整顺序和措辞。
- **项目有了新进展**　修改记录后，[选择要同步的简历](docs/resumes.md)。已经归档的经历会保留在原有简历里。下载过的 PDF 和 Markdown 需要重新导出。

## 数据存在哪儿

默认数据目录为 `~/.daijob`。换电脑或升级前，请先[备份数据和附件](docs/privacy.md)。资料录入、岗位拆解、同步和导出都能离线完成。导出 PDF 需要本机安装 Edge 或 Chrome。

连接模型后，拆解岗位会发送 JD。「AI 定制」会发送岗位名称和要求，以及未锁定的工作经历、项目和技能，**包括未勾选的条目**。旧简历识别单独配置，启用后会发送原文或图片。详见[模型设置和发送范围](docs/models.md)。

## 参与开发

[贡献指南](CONTRIBUTING.md) · [系统架构](docs/architecture.md) · [编码规范](docs/dev-standards.md) · [界面规范](docs/design-system.md) · [版本维护](docs/releases.md) · [产品计划](docs/roadmap.md)

遇到问题可以查阅[常见问题](docs/faq.md)，或在 [GitHub Issues](https://github.com/setobox/daijob/issues) 反馈。
