# P2.3 已确认资料索引验收

日期：2026-10-11。基线 `87fa368`。本项交付资料索引、结构化过滤、全文检索及重建能力；提交后停止。资料页搜索界面属于 P1.29，按 JD 要求召回、上下文预算与命中理由属于 P2.4，本项不提前实现。

## 已交付行为

| 范围       | 行为                                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 收录边界   | 仅最新且 `active` 的已确认事实；基本信息、任职、项目、技能、教育、证书的正文与嵌套条目可检索                                              |
| 排除内容   | 草稿、未确认提案、提取候选、原始来源全文、聊天和 JD 不入索引；记录 ID、条目 ID、内部字段名不入索引                                        |
| 结构化过滤 | `types`、`skillLevels`、`employer` 可与全文查询组合；技能等级只取明确记录值，不从自评推测等级；公司名称统一大小写及全半角后精确比较       |
| 中文       | 中文字符序列按短语检索，支持无空格正文、连续片段、单字和中英文相邻；字段间加入边界，不跨字段拼造中文短语                                  |
| 短词       | `AI`、`JS`、`C` 等完整词可检索，不因最小词长被忽略；不把 `Mail` 当 `AI`、`JSON` 当 `JS`；连字符与下划线是词间分隔符                       |
| 技术名称   | 保留点号、加号、井号对技术名的区分；`C`／`C++`／`C#`、`Java`／`JavaScript`、`SQL`／`SQLite` 不互相扩展                                    |
| 同步       | 手动保存、自动保存、归档、恢复／撤销、导入确认和 AI 统一确认经事实写入入口同步索引；索引失败回滚事实及来源，后续确认记录失败也回滚索引    |
| 返回值     | 返回原始 `ConfirmedFact`，保留事实修订、来源修订、技能自评与团队归属；别名仅影响召回，不升级事实或生成能力结论                            |
| 重建       | `ProfileStore.rebuildProfileIndex()` 或 `daijob --rebuild-index` 从当前事实重建；不修改原始业务数据；缺失索引或索引算法版本变化时启动重建 |

对应 A02、A13 的索引范围；不据此把完整资料管理、来源交互或岗位匹配场景标为通过。

## 查询契约

```typescript
store.searchFacts({
  query: "JS 开发",
  types: ["project", "employment"],
  limit: 20,
  offset: 0,
});
// { items: ConfirmedFact[], total: number, limit: number, offset: number }

store.searchFacts({ types: ["skill"], skillLevels: ["proficient"] });
store.searchFacts({ employer: "某公司" });
store.rebuildProfileIndex(); // 返回当前未归档的已确认资料条数
```

查询最长 500 字符，单页 1～100 条、偏移 0～10000；默认 20 条。空查询只做结构化过滤，纯标点或 emoji 查询无结果。多个查询词按 AND 组合；中文通常要求连续片段，识别出的技术别名可独立扩展后与其余词组合。用户输入中的 `OR`、`NOT`、引号、星号等不作为 FTS／SQL 指令执行。无结果正常返回空数组和总数 0，非法参数或读取错误明确抛错。

结果在同一只读事务内统计并读取，按 FTS 相关性排序，相同相关性按稳定事实 ID 排序；不暴露能力评分。重建前后内容相同则结果顺序相同。未确认编辑草稿不会替换仍有效的上一版已确认事实。

明确别名组：

- JavaScript／JS、TypeScript／TS。
- Node.js／NodeJS、Vue／Vue.js／VueJS、React／React.js／ReactJS。
- PostgreSQL／Postgres、Kubernetes／K8s、.NET／dotnet。
- AI／人工智能、ML／机器学习、NLP／自然语言处理。

未引入模糊匹配、简繁转换、词典语义分词或技术版本推断；例如 Vue 版本号不会自动互换。

## 存储与兼容

SQLite schema 9→10，在原有数据校验后以事务建立 `profile_search_documents`、FTS5 表 `profile_search_fts` 和索引版本表 `profile_search_meta`。旧版本 1～9 沿既有迁移链升级；失败时回滚，旧程序拒绝新版 schema。旧事实、历史修订、来源和会话不重写。

文本规范化与查询编译放在 `features/profile-search/search.ts`，SQLite 派生存储放在同一功能目录的 `sqlite-index.ts`。FTS 使用内置 `unicode61`，输入预先按中文字符与完整技术词编码成无歧义 token，避免默认标点处理合并 C／C++／C#。只对确认正文建立索引，别名词保存在独立列；没有增加依赖、外部服务、向量数据库或模型调用。

`ProfileStore` 的事实追加入口同时更新索引，因此所有既有资料写入路径沿用原事务。查询读取原始事实并复核索引修订；索引只是可丢弃的派生数据，显式重建仅替换该功能的表。归档退出候选检索，但历史事实与来源继续可读取。

## 验证

- `vp install` 完成，依赖版本不变。
- 新增 28 项专项用例，覆盖别名双向召回、中文短词及补充平面汉字、混合文字、六类正文、过滤、历史与草稿边界、归档／恢复、跨连接更新、单项及批量回滚、AI 提交与回执回滚、重建、分页、迁移失败回滚以及查询注入与参数校验。
- `vp test`：30 个文件、457 项全部通过。
- `vp check --fix`、`vp run typecheck`、`vp run build` 已通过。
- 构建产物在隔离目录验证 `--rebuild-index` 两种参数顺序，清空全文索引后恢复 JS 别名检索，并核对事实、来源、会话、岗位、草稿及 Provider 表均未改变；帮助、版本和普通非 TTY 启动未创建数据库，重复维护参数被拒绝。

CLI 冒烟脚本及隔离数据留在忽略目录 `.artifacts/p2-3-index`。本项没有 TUI 页面或样式变更，未新增截图验收；既有终端测试随全量回归运行。没有使用个人数据目录，也没有调用外部 Provider 或启动开发服务。P1 记录中的宿主实机与外部服务待验边界保持不变。

重现命令：

```powershell
vp install
vp check
vp test
vp run typecheck
vp run build
node apps/cli/dist/index.mjs --help
node apps/cli/dist/index.mjs --rebuild-index --data-dir ./test-data
git diff --check
```

仅运行本项：`vp test apps/cli/src/features/profile-search/search.test.ts`。
