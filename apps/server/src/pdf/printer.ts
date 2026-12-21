import type { WebResume } from "@daijob/core";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 打印版独立生成 HTML。调整排版时同步核对 ModernCnResume 的预览。
 */
export function renderResumePrintHtml(resume: WebResume): string {
  const selected = resume.items.filter((item) => item.selected);
  const personal = selected.filter((item) => item.type === "personal");
  const nameItem = personal.find((item) => item.field === "name");
  const summaryItem = personal.find((item) => item.field === "summary");
  const contacts = personal.filter((item) => item.field !== "name" && item.field !== "summary");

  const sections: { type: WebResume["items"][number]["type"]; title: string }[] = [
    { type: "skill", title: "专业技能" },
    { type: "employment", title: "工作经历" },
    { type: "project", title: "项目经历" },
    { type: "education", title: "教育经历" },
    { type: "certificate", title: "资格证书" },
  ];

  const isCompact = resume.density === "compact";

  const bodySections = sections
    .map(({ type, title }) => {
      const group = selected.filter((item) => item.type === type);
      if (group.length === 0) return "";
      const itemsHtml = group
        .map((item) => {
          if (type === "skill") {
            return `<div class="skill-row"><strong>${escapeHtml(item.heading)}：</strong><span>${escapeHtml(item.text)}</span></div>`;
          }
          const lines = item.text
            .split(/\r?\n/)
            .map((line) => line.replace(/^[-•·]\s*/, "").trim())
            .filter(Boolean);
          return `
            <article class="entry">
              <div class="entry-head">
                <div class="entry-title">
                  <strong>${escapeHtml(item.heading)}</strong>
                  ${item.subheading ? `<span class="entry-sub">${escapeHtml(item.subheading)}</span>` : ""}
                </div>
                ${item.period ? `<span class="entry-period">${escapeHtml(item.period)}</span>` : ""}
              </div>
              ${
                lines.length > 0
                  ? `<ul class="entry-list">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`
                  : ""
              }
            </article>
          `;
        })
        .join("");

      return `
        <section class="section">
          <h2>${title}</h2>
          ${itemsHtml}
        </section>
      `;
    })
    .join("");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(resume.title)}</title>
  <style>
    @page { size: A4; margin: ${isCompact ? "11mm 13mm" : "15mm 16mm"}; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1c2026;
      font-family: "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", system-ui, sans-serif;
      font-size: ${isCompact ? "12.5px" : "13.5px"};
      line-height: ${isCompact ? "1.48" : "1.6"};
      font-variant-numeric: tabular-nums;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      border-bottom: 1.5px solid #176fbd;
      padding-bottom: ${isCompact ? "8px" : "12px"};
      margin-bottom: ${isCompact ? "10px" : "14px"};
    }
    .header h1 {
      margin: 0;
      font-size: ${isCompact ? "21px" : "24px"};
      font-weight: 700;
      letter-spacing: 0.02em;
      color: #111827;
    }
    .contacts {
      margin-top: 6px;
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      font-size: ${isCompact ? "11.5px" : "12px"};
      color: #4b5563;
    }
    .summary {
      margin: 8px 0 0;
      color: #374151;
    }
    .section {
      margin-top: ${isCompact ? "10px" : "14px"};
    }
    .section h2 {
      margin: 0 0 ${isCompact ? "6px" : "8px"};
      padding-bottom: 3px;
      border-bottom: 1px solid #e5e7eb;
      font-size: ${isCompact ? "13.5px" : "14.5px"};
      font-weight: 700;
      color: #176fbd;
      letter-spacing: 0.03em;
    }
    .entry {
      margin-bottom: ${isCompact ? "7px" : "10px"};
      break-inside: avoid;
    }
    .entry-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
    }
    .entry-title {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 8px;
    }
    .entry-sub {
      color: #4b5563;
      font-size: 0.94em;
    }
    .entry-period {
      color: #6b7280;
      font-size: 0.9em;
      white-space: nowrap;
    }
    .entry-list {
      margin: 4px 0 0;
      padding-left: 16px;
    }
    .entry-list li {
      margin-bottom: ${isCompact ? "2px" : "3px"};
    }
    .skill-row {
      margin-bottom: 4px;
    }
  </style>
</head>
<body>
  <header class="header">
    <h1>${escapeHtml(nameItem?.text.trim() || resume.title)}</h1>
    ${
      contacts.length > 0
        ? `<div class="contacts">${contacts.map((c) => `<span>${escapeHtml(c.heading)}：${escapeHtml(c.text)}</span>`).join("")}</div>`
        : ""
    }
    ${summaryItem?.text.trim() ? `<p class="summary">${escapeHtml(summaryItem.text)}</p>` : ""}
  </header>
  ${bodySections}
</body>
</html>`;
}

/**
 * 调用本机已安装的 Edge 或 Chrome 无头打印 A4 PDF（不下载额外浏览器体积）。
 */
export async function printResumePdf(resume: WebResume): Promise<Uint8Array> {
  const { chromium } = await import("playwright-core");
  const channels = ["msedge", "chrome"] as const;
  let browser = null;

  for (const channel of channels) {
    try {
      browser = await chromium.launch({ channel, headless: true });
      break;
    } catch {
      // 尝试下一个本机浏览器通道
    }
  }

  if (!browser) {
    throw new Error("PDF_UNAVAILABLE");
  }

  try {
    const page = await browser.newPage();
    await page.setContent(renderResumePrintHtml(resume), { waitUntil: "networkidle" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
    });
    return new Uint8Array(pdf);
  } finally {
    await browser.close();
  }
}
