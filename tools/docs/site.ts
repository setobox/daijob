import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const project = new URL("../../", import.meta.url);
export const root = fileURLToPath(project);

const pages = [
  ["index", "概览", "入门"],
  ["start", "开始使用", "入门"],
  ["facts", "管理经历", "管理与投递"],
  ["jobs", "对照岗位要求", "管理与投递"],
  ["resumes", "挑选项目与同步经历", "管理与投递"],
  ["models", "连接模型", "设置与维护"],
  ["privacy", "数据与备份", "设置与维护"],
  ["cli", "命令行与升级", "设置与维护"],
  ["faq", "常见问题", "设置与维护"],
  ["changelog", "更新记录", "设置与维护"],
] as const;
type Page = (typeof pages)[number];
type Section = { id: string; label: string };
type Article = { page: Page; content: string; sections: Section[] };

function read(path: string) {
  return readFileSync(new URL(path, project), "utf8").replaceAll("\r\n", "\n");
}

function render(page: Page) {
  const [id] = page;
  const markdown = read(id === "changelog" ? "CHANGELOG.md" : `docs/${id}.md`);
  const sections: Section[] = [];
  const engine = new Marked({
    renderer: {
      heading({ depth, tokens }) {
        const label = this.parser.parseInline(tokens);
        if (depth !== 2) return `<h${depth}>${label}</h${depth}>`;
        const slug = label
          .toLowerCase()
          .replace(/<[^>]+>/g, "")
          .replace(/[^\p{L}\p{N}]+/gu, "-")
          .replace(/-$/, "");
        if (!slug || sections.some((item) => item.id === slug))
          throw new Error(`重复或空白标题：${label}`);
        sections.push({ id: slug, label });
        return `<h2 id="${slug}"><a href="#${slug}">${label}</a></h2>`;
      },
    },
  });
  const content = engine
    .parse(markdown, { async: false })
    .replaceAll('href="../CHANGELOG.md"', 'href="changelog.html"')
    .replace(/href="([a-z-]+)\.md(?=#|")/g, 'href="$1.html')
    .replace(/<p>(<img [^>]+>)<\/p>/g, "<figure>$1</figure>")
    .replace(/<img src="([^"]+)"([^>]*)>/g, '<a href="$1"><img src="$1"$2></a>');
  return { page, content, sections };
}

function sidebar(current: string) {
  return pages
    .map(
      ([id, label, group], index) => `
    ${pages[index - 1]?.[2] !== group ? `<h3>${group}</h3>` : ""}
    <a href="${id}.html" ${id === current ? 'aria-current="page"' : ""}>${label}</a>`,
    )
    .join("");
}

function neighbour(page: Page | undefined, next: boolean) {
  return page
    ? `<a href="${page[0]}.html"><small>${next ? "下一篇" : "上一篇"}</small>${page[1]} ${next ? "→" : ""}</a>`
    : "<span></span>";
}

function layout(article: Article, version: string) {
  const { page, sections, content } = article;
  const [id, title, group] = page;
  const index = pages.indexOf(page);
  const toc = sections.map((item) => `<a href="#${item.id}">${item.label}</a>`).join("");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="version" content="${version}">
<title>${title} · Daijob</title>
<link rel="icon" href="daijob.svg">
<link rel="stylesheet" href="site.css">
<script src="theme.js"></script>
<script defer src="index.js"></script>
<script defer src="reader.js"></script>
</head>
<body>
<a href="#main" class="skip">跳至正文</a>
<header><div class="bar">
<a class="logo" href="index.html"><img src="daijob.svg" width="30" height="30" alt="">Daijob <span>使用手册</span></a>
<button id="search" aria-label="搜索文档"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><span>搜索文档</span><kbd>Ctrl K</kbd></button>
<a class="version" href="changelog.html">v${version}</a>
<button id="theme" aria-label="切换主题"><svg aria-hidden="true" viewBox="0 0 24 24"><path class="moon" d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/><g class="sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g></svg></button>
<a class="repo" href="https://github.com/setobox/daijob">GitHub ↗</a>
<button id="menu" aria-expanded="false" aria-controls="chapters">目录</button>
</div></header>
<div class="shell">
<nav id="chapters" aria-label="章节">${sidebar(id)}</nav>
<main id="main">
${id === "index" ? "" : `<div class="crumb">${group} <span>/</span> ${title}</div>`}
<article>${content}</article>
<footer>${neighbour(pages[index - 1], false)}${neighbour(pages[index + 1], true)}</footer>
</main>
<aside><strong>本页内容</strong>${toc}</aside>
</div>
<dialog aria-label="搜索文档">
<div class="search-bar"><input type="search" aria-label="搜索关键词" placeholder="搜索文档" autofocus autocomplete="off"><button id="close">关闭</button></div>
<div id="results" aria-live="polite"></div>
</dialog>
</body>
</html>`;
}

function searchEntries({ page: [id, title], content, sections }: Article) {
  return content.split(/<h2[^>]+>.*?<\/h2>/g).map((text, index) => {
    const section = sections[index - 1];
    return {
      label: section ? `${title} / ${section.label}` : title,
      href: `${id}.html` + (section ? "#" + section.id : ""),
      text: text
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    };
  });
}

export function makeSite(version: string) {
  const articles = pages.map(render);
  const files = new Map<string, string | Buffer>();
  for (const article of articles) files.set(`${article.page[0]}.html`, layout(article, version));
  files.set("daijob.svg", read("apps/web/public/daijob.svg"));
  for (const file of ["reader.js", "theme.js"]) files.set(file, read(`tools/docs/${file}`));
  files.set(
    "site.css",
    read("apps/web/src/styles/tokens.css").split("@theme")[0] +
      read("tools/docs/site.css") +
      read("tools/docs/controls.css"),
  );
  files.set("index.js", `const articles = ${JSON.stringify(articles.flatMap(searchEntries))};`);
  for (const article of articles) {
    for (const match of article.content.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = match[1];
      if (!target || target.startsWith("https://")) continue;
      const [path, anchor] = target.split("#");
      const ref = path || `${article.page[0]}.html`;
      if (anchor) {
        const linked = articles.find(({ page }) => `${page[0]}.html` === ref);
        if (!linked?.sections.some(({ id }) => id === decodeURIComponent(anchor)))
          throw new Error(`${article.page[0]} 中的章节链接无效：${target}`);
      }
      if (/^images\/[\w-]+\.svg$/.test(ref))
        files.set(ref, readFileSync(new URL(`docs/${ref}`, project)));
      if (!files.has(ref)) throw new Error(`${article.page[0]} 中的链接无效：${ref}`);
    }
  }
  return files;
}
