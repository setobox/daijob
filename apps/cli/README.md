# daijob

Daijob 把工作经历、项目和技能保存在本机。投不同岗位时，可以自己选项目，或让 AI 根据岗位描述推荐。修改经历后，可以选择要更新的简历。需要 Node.js 22.18 或更新版本。导出 PDF 还需要本机安装 Microsoft Edge 或 Google Chrome。

```sh
daijob
```

默认打开 `http://127.0.0.1:4318`，按 `Ctrl+C` 停止。工作台的「设置」里可以重看引导，查阅离线手册与更新记录。

## 启动与维护

```sh
daijob --help
daijob --version
daijob --port 4320 --no-open
daijob --data-dir ./career
daijob --rebuild-index --data-dir ./career
```

程序按 `--data-dir`、`DAIJOB_HOME`、`DAIJOB_DATA_DIR`、`~/.daijob` 的顺序选择数据目录。备份前请停止服务。调用模型时，相关内容会发送至所选服务商。

[在线文档](https://setobox.github.io/daijob/) · [源码与安装](https://github.com/setobox/daijob) · [数据与备份](https://setobox.github.io/daijob/privacy.html) · [更新记录](https://setobox.github.io/daijob/changelog.html)
