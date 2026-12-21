# 版本维护

工作区采用统一的三段版本号。根目录和四个包的 `package.json` 保持一致。命令行、服务健康响应、设置页和使用手册从包清单获取版本。[更新记录](../CHANGELOG.md)是版本说明的唯一来源。

## 准备版本

1. 将面向用户的变化集中写在更新记录首个二级标题 `## 待发布` 下。每条说明以 `- ` 起行，描述用户能做的事或要采取的操作。涉及数据结构时注明备份、迁移和回退条件。
2. 修复选择 `patch`，兼容功能选择 `minor`，不兼容变更选择 `major`。在仓库根目录运行对应命令。
3. 检查各包清单、安装说明与更新记录。命令将待发布标题替换为版本号和 UTC 日期，保留原始条目。没有真实变更、清单不一致或记录顺序错误时会停止。

```sh
vp run release:prepare patch
```

## 验证与分发

按[贡献指南](../CONTRIBUTING.md)完成全部验证。执行 `vp run release:check` 前需重新构建应用和独立手册。以下命令在本机制作命令行安装包。

```sh
vp -C apps/cli pm pack --pack-destination ../../dist
```

安装包保存在仓库根目录的 `dist/` 中。首次安装与升级方法见[命令行与升级](cli.md)。

## 发布到 GitHub

将版本改动合入 `main`，确认本地 HEAD 指向已通过检查的版本提交。在仓库根目录运行以下命令，从根目录的 `package.json` 读取版本号。

```sh
tag="v$(node -p "require('./package.json').version")"
git tag -a "$tag" -m "Daijob $tag"
git push origin "refs/tags/$tag"
```

推送标签后，「Verify」核对标签、包版本、更新记录和内置手册。全部检查通过后，工作流会打包命令行程序，提取本版更新记录并计算 SHA-256。只有发布任务能写入仓库。它校验安装包，创建 [GitHub Release](https://github.com/setobox/daijob/releases)，再下载附件与原文件逐字节比对。

已发布的版本不会被覆盖。若上传失败，先检查对应版本的附件和运行日志，再重跑失败的任务。修正已发布的内容时，请递增版本号，保留原标签。此流程不向 npm 发布。

## 发布手册

[在线文档](https://setobox.github.io/daijob/)由 GitHub Pages 托管。仓库的 Pages 发布源为 GitHub Actions。推送手册正文、更新记录、站点资源或构建配置到 `main` 时，「Publish handbook」会自动构建并发布 `docs/dist/`。如需重新部署，在 Actions 里选择该工作流，使用 `main` 手动运行。静态页面不包含工作台、数据库和用户配置。
