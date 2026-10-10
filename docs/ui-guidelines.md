# 界面规范与问题记录

适用于 `apps/web` 的新增页面、组件和修改。界面使用 Vue、UnoCSS 与 shadcn-vue / Reka UI，提交前检查本文。

## 文案和信息结构

- 页面标题直接使用功能名称。禁止励志口号、无操作意义的副标题和装饰英文，例如“把每一段经历，变成下一次机会”“YOUR STORY”“LOCAL FIRST”。
- 保留必要的状态、错误、操作后果和数据来源说明。专有名称、代码、模型 ID、API 与 JD 等技术名称可以保留。
- 导航只显示图标与名称；新建记录不显示只有一个选项的页签。
- 关于页只展示真实的依赖、许可证、版本与链接。参考图片只用于布局，不得复制其技术栈或法律声明。
- 用户明确要求的品牌文案例外：关于页标题下方可展示「履历复杂维护多份简历太麻烦？大丈夫～」、日语注音和 `DAIJOB` 字样。仅用于此品牌区域，采用紧凑排版、可复制文字及浅深主题下可读的粉蓝点缀，不扩展到业务页面。

## 组件与图标

- 优先使用现有公共组件。下拉用 `AppSelect`，长列表检索用 `AppCombobox`，标签用 `TagInput`，弹窗用 `AppDialog`，复选用 `AppCheckbox`。不得在业务页面重新加入用户可见的原生 select。
- `components/ui` 中的 Select、Combobox、Tags Input 来自 shadcn-vue 官方 new-york registry，保留 MIT LICENSE；样式改为语义类与 CSS 变量，交互继续使用 Reka UI。更新上游组件时必须保留严格可选属性边界适配。
- 图标优先 Lucide，通过 `@iconify/json` 和 UnoCSS presetIcons 在构建时提取。不得使用 Unicode 符号模拟按钮图标，不在运行时下载图标集。
- 图标与文字间距至少 8px。下拉箭头独立占位，距离右边缘至少 12px；长文字不得压住箭头或选中标记。
- 纯图标按钮必须有中文可访问名称；状态按钮提供 aria-pressed。移动端隐藏文字时仍须保留可访问名称。
- 标签支持中文输入法、回车、分隔符粘贴、去空白、去重和删除，单个最多 80 字符、总计最多 40 个。有效的待输入标签在离开输入框和保存前提交。
- 弹层须支持键盘选择、Escape、焦点约束与恢复；内部下拉不得被弹窗裁切。

## 主题与密度

- 同时维护浅深主题，默认跟随系统，偏好仅存在浏览器。启动前应用主题，弹出到 body 的浮层也必须继承主题。
- 暖白 / 中性深灰底色，卡片用低对比度表面分层、轻阴影与内高光。粉蓝仅作局部点缀，禁止强霓虹和厚重玻璃效果。
- 渐变只做一次粉 → 淡紫 → 浅蓝的平滑过渡，主要用于选中细线、图标等小面积高光。横向元素用横向渐变，竖向细线用竖向渐变；不得把多段循环色标压缩进按钮，形成斜条纹或彩虹带。
- 主按钮、选中导航、消息气泡保持干净底色，以轻微色调和边框表达状态，不整块填充明亮渐变。文字始终使用对应主题的正文色；纯图标状态按钮与复选框保持足够对比度。
- 参考图需要同时参考颜色的使用位置、面积与过渡方式，不能只提取色值。调色后实际检查小按钮、导航与大片面板，确认没有重复色带。
- 卡片圆角 20–24px，输入和按钮 10–12px。桌面侧栏约 192px，页面留白 24px，区域间距 12–16px。
- 标题约 24px，正文 14px，次要文本不得小于 12px。普通控件高 36–40px；移动端点击目标至少 44px，复选框由整行标签提供点击范围。
- 低对比度用于表面分层，不用于牺牲正文可读性。正文对比度至少 4.5:1，焦点和必要控件边界至少 3:1。
- 颜色必须来自主题变量，不追加覆盖式样式补丁。PDF 模板独立保持白底打印效果。
- 适配减少动态效果偏好；本次头像为静态原创插画，不添加装饰动画。

## 已发现的问题与防止复发

| 问题                             | 修正与检查                                           |
| -------------------------------- | ---------------------------------------------------- |
| 宣传句和装饰英文占据大量页面空间 | 功能标题；浏览器检查已移除文案                       |
| 新建资料显示无意义的“内容”页签   | 只有已有记录才出现历史和引用页签                     |
| 标签只是一串分隔文本             | 真正的 Tags Input；检查输入法、粘贴、删除与保存      |
| 下拉箭头贴边、文字拥挤           | 公共组件固定箭头宽度、内边距和间距；长选项与手机检查 |
| 原生下拉与其他组件风格不同       | 统一 shadcn-vue 组件；检查全部页面和弹窗             |
| 夜间主题遗漏输入、弹层等局部白底 | 全局语义变量；浅深主题截图矩阵                       |
| 多段渐变挤进小按钮，形成刺眼条纹 | 单次粉蓝过渡；仅局部高光，实看按钮与导航截图         |
| 隐藏手机导航文字后失去按钮名称   | aria-label 保留；移动导航自动化测试                  |

## 验收

- 使用隔离数据运行 Playwright，保留资料历史、关联更新、PDF 不可变性和助手提案确认回归。
- 检查资料库、简历、助手、设置、关于页，以及资料编辑、导入和下拉浮层。
- 在 1440×900、1280×800、390×844 下检查浅深主题；截图必须实际打开检查，不能只依靠构建通过。
- 通过 `vp check`、`vp run -r typecheck`、`vp run -r test`、`vp run -r build`、`pnpm test:e2e`。
- 启动预览前检查已有服务；不得使用真实用户资料作为测试种子。

## 品牌资源

README 顶部使用 `apps/web/public/brand/intro-light.svg` 与 `intro-dark.svg`，通过 `<picture>` 跟随阅读器主题。资源保留可编辑文字、日语注音和完整替代文本；关于页使用 HTML 文字与 `<ruby>`，品牌文字颜色来自主题变量。

少女头像由内置 imagegen 生成，原文件与 32 / 128 / 180 / 512 像素交付资源保存在 `apps/web/public/brand`。缩小资源只做等比采样，保持透明通道。功能按钮继续使用 Lucide。

生成提示：原创二次元少女头像，温和表情，粉色到浅蓝色渐变短发，奶油白翻领上衣；清晰简洁的二维轮廓与克制柔和阴影；居中头肩构图，适合小图标辨识；透明背景，无文字、水印、背景场景或其他人物。

实际提交给内置 imagegen 的提示（透明背景参数开启）：

```text
Use case: logo-brand. Create one original anime girl avatar for daijob, a warm and simple personal resume workspace. A friendly young adult woman, head and shoulders portrait, gently smiling, soft pink hair blending into powder blue at the tips, simple rounded bob hairstyle, clear expressive eyes, modest cream collared top. Clean polished 2D anime illustration with restrained soft shading and a strong readable silhouette, not photorealistic or 3D. Centered square composition, face large enough to remain recognizable as a 32px app icon, ample safe margin around the hair, full head visible. Pastel pink and blue palette, warm skin, subtle highlights, no strong neon. Genuine transparent background. No text, letters, watermark, frame, background scene, props, or additional characters. Deliver a single finished avatar, not a sheet or mockup.
```
