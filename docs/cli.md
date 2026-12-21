# 命令行与升级

## 使用安装包

需要 Node.js 22.18 或更高版本。从 [GitHub Releases](https://github.com/setobox/daijob/releases) 下载 `daijob-0.2.0.tgz`，在下载目录执行以下命令。首次安装需要联网获取依赖。安装后可以在任意目录运行 `daijob`。

```sh
npm install --global ./daijob-0.2.0.tgz
daijob --version
daijob
```

升级前先停止服务并[备份工作区](privacy.md)，用新版安装包重新执行安装命令，核对版本后再启动。

## 从源码运行

按[开始使用](start.md)构建后，在仓库根目录执行下面的命令。已安装命令行包的用户可以把 `node apps/cli/dist/index.mjs` 换成 `daijob`。

```sh
node apps/cli/dist/index.mjs --help
node apps/cli/dist/index.mjs --version
node apps/cli/dist/index.mjs --port 4320 --no-open
```

## 启动参数

| 参数                  | 行为                                                             |
| --------------------- | ---------------------------------------------------------------- |
| `--port 4320`         | 指定服务端口。传入 0 自动分配可用端口。                          |
| `--no-open`           | 启动服务时不自动打开浏览器。请手动打开终端显示的地址。           |
| `--data-dir ./career` | 选择单独的数据目录。相对路径基于当前终端的工作目录。             |
| `--rebuild-index`     | 重建已确认且未归档资料的检索索引，然后退出。可搭配数据目录参数。 |
| `--version`           | 输出当前程序版本。                                               |
| `--help`              | 查看参数说明。                                                   |

## 升级源码安装

先阅读[更新记录](../CHANGELOG.md)，停掉服务并[备份工作区](privacy.md)。取得新版源码后，在新的源码目录运行以下命令。

```sh
vp install --frozen-lockfile
vp run -r build
node apps/cli/dist/index.mjs --version
node apps/cli/dist/index.mjs
```

如果使用自定义数据目录，请传入原来的绝对路径。遇到兼容问题时，保留当前目录，在独立目录中用升级前的备份和旧程序核对数据。
