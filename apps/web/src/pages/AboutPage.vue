<script setup lang="ts">
const version = __APP_VERSION__;
const repository = "https://github.com/setobox/daijob";
const groups = [
  {
    title: "开源",
    rows: [
      { name: "源码仓库", detail: "setobox/daijob", url: repository, action: "打开" },
      {
        name: "使用说明",
        detail: "安装、资料维护、简历导出与备份",
        url: `${repository}#readme`,
        action: "查看",
      },
      {
        name: "问题反馈",
        detail: "报告问题或提出建议",
        url: `${repository}/issues`,
        action: "打开",
      },
    ],
  },
  {
    title: "鸣谢 · 前端",
    rows: [
      { name: "Vue / Vue Router", detail: "界面与路由 · MIT", url: "https://vuejs.org/" },
      { name: "VueUse", detail: "组合式工具与主题偏好 · MIT", url: "https://vueuse.org/" },
      {
        name: "shadcn-vue / Reka UI",
        detail: "界面组件与无障碍交互 · MIT",
        url: "https://www.shadcn-vue.com/",
      },
      { name: "UnoCSS", detail: "样式与按需图标 · MIT", url: "https://unocss.dev/" },
      { name: "Lucide", detail: "界面图标 · ISC", url: "https://lucide.dev/" },
      {
        name: "Iconify",
        detail: "图标数据工具 · MIT；Lucide 图标遵循 ISC",
        url: "https://iconify.design/",
      },
    ],
  },
  {
    title: "鸣谢 · 服务端",
    rows: [
      { name: "Fastify", detail: "本地 HTTP 服务 · MIT", url: "https://fastify.dev/" },
      {
        name: "better-sqlite3",
        detail: "SQLite 数据访问 · MIT",
        url: "https://github.com/WiseLibs/better-sqlite3",
      },
      { name: "Zod", detail: "数据契约校验 · MIT", url: "https://zod.dev/" },
      { name: "AI SDK", detail: "模型调用 · Apache-2.0", url: "https://ai-sdk.dev/" },
      {
        name: "Mammoth",
        detail: "DOCX 解析 · BSD-2-Clause",
        url: "https://github.com/mwilliamson/mammoth.js",
      },
      { name: "unpdf", detail: "PDF 文本解析 · MIT", url: "https://github.com/unjs/unpdf" },
      {
        name: "Playwright",
        detail: "PDF 生成与浏览器测试 · Apache-2.0",
        url: "https://playwright.dev/",
      },
    ],
  },
  {
    title: "鸣谢 · 开发工具",
    rows: [
      {
        name: "Vite+",
        detail: "构建、检查与 Vitest 测试工作流 · MIT",
        url: "https://viteplus.dev/",
      },
      {
        name: "TypeScript",
        detail: "类型检查 · Apache-2.0",
        url: "https://www.typescriptlang.org/",
      },
    ],
  },
];
</script>
<template>
  <div class="page about-page">
    <header class="page-heading">
      <h1>关于 daijob</h1>
      <span class="kind-tag">开发中 · {{ version }}</span>
    </header>
    <section class="about-brand" aria-label="daijob 品牌介绍">
      <p class="about-brand-tagline">
        <span>履历复杂维护多份简历太麻烦？</span>
        <span class="about-brand-answer"
          ><ruby lang="ja"
            >大丈夫<rp>（</rp><rt>だい<span class="brand-blue">じょうぶ</span></rt
            ><rp>）</rp></ruby
          >～</span
        >
      </p>
      <p class="about-brand-name" aria-label="DAIJOB">
        <span>D</span><span class="brand-pink">AI</span><span class="brand-blue">JOB</span>
      </p>
    </section>
    <section class="about-intro">
      <img
        class="about-avatar"
        src="/brand/avatar-512.png"
        width="144"
        height="144"
        alt="daijob 的粉蓝发色少女头像"
      />
      <div>
        <h2>daijob</h2>
        <p>本地个人资料库与多岗位简历工作台。</p>
        <p>完整维护个人资料，按岗位组织不同简历，通过版本和引用追踪更新。</p>
        <p class="hint">资料保存在本机；启用 AI 功能后，相关资料会发送至你配置的模型服务。</p>
      </div>
    </section>
    <section class="about-section">
      <h2>名字的由来</h2>
      <p class="about-description">
        daijob 的名字来自日语「大丈夫」（だいじょうぶ，daijōbu），意思是「没问题」。取其读音，再融入
        job，作为这个求职资料工具的名字。
      </p>
    </section>
    <section class="about-section">
      <h2>项目缘起</h2>
      <p class="about-description">
        在使用
        <a href="https://github.com/JOYCEQL/magic-resume" target="_blank" rel="noopener noreferrer"
          >magic-resume</a
        >
        制作简历时，前端、全栈、H5、小程序等岗位需要不同的表达。复制出多份文档后，修改一段经历，很容易漏掉其他版本。
      </p>
      <p class="about-description">
        daijob
        因此把完整资料与岗位表达分开管理：每段经历独立维护、保留历史；简历引用具体版本，资料更新后再比较并确认同步。
      </p>
    </section>
    <section v-for="group in groups" :key="group.title" class="about-section">
      <h2>{{ group.title }}</h2>
      <div v-for="row in group.rows" :key="row.name" class="about-row">
        <div>
          <strong>{{ row.name }}</strong>
          <p>{{ row.detail }}</p>
        </div>
        <a
          class="button secondary"
          :href="row.url"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="`${'action' in row ? row.action : '主页'}：${row.name}`"
          >{{ "action" in row ? row.action : "主页"
          }}<span class="icon i-lucide-external-link" aria-hidden="true"
        /></a>
      </div>
    </section>
  </div>
</template>
