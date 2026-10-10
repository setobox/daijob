# TUI 重建记录

## P0 本地归档

- 原 main：`c8ee556ee25f9362edb157455c9816f656d7b69e`，保持不变。
- 归档分支：`codex/archive-before-tui-20261010`。
- 原暂存区：`662e76391d8d4b7a488b4e2a844edea065cd26c7`。
- 暂存区 tree：`0681207b5d1933bede3f72cecb422fd70d2e9b62`，已与第一次提交核验一致。
- Web 工作区与设计参考：`9c2064be038cca155f6891581d97be1999c893aa`。
- 重建分支：`codex/tui-rebuild`；未推送。
- 旧目录（含忽略构建文件）保存在本机 `.artifacts/legacy-before-tui`，不进入提交。个人 `.daijob` 未改动。

恢复源码时，在独立目录用 `git worktree add --detach <目录> <上述提交>` 查看对应快照，不覆盖当前工作区。

## 阶段

P0：归档、清理、可安装 CLI 骨架。P1：终端输入与导航。P2：确定性 Markdown 最小闭环。P3：导入、Provider、评估与备份。P4：可选 JEV 与验收。
