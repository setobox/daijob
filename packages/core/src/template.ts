import { type ResumeContent, type EntryRevision, kindLabels } from "./contracts.js";
const escape = (text: string) =>
  text.replace(
    /[&<>"']/gu,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
export function renderResume(content: ResumeContent, entries: EntryRevision[]) {
  const person = entries.find(
    (e) =>
      content.blocks.some((b) => b.visible && b.revisionId === e.id) && e.content.kind === "basic",
  );
  const sections = content.blocks
    .filter((b) => b.visible)
    .map((block) => {
      const entry = entries.find((e) => e.id === block.revisionId);
      if (!entry) throw new Error("缺少引用版本");
      const fields = Object.entries(entry.content.fields)
        .filter(([k, v]) => v.trim() && !(entry.id === person?.id && k === "姓名"))
        .map(([k, v]) => `${escape(k)}：${escape(v)}`)
        .join("　 ·　 ");
      return `<section class="${entry.content.kind}"><header>${entry.id === person?.id ? "" : `<div class="category">${kindLabels[entry.content.kind]}</div><h2>${escape(entry.content.title)}</h2>`}${fields ? `<div class="fields">${fields}</div>` : ""}</header>${block.expression
        .split(/\n\s*\n/u)
        .filter(Boolean)
        .map((p) => `<p>${escape(p)}</p>`)
        .join("")}</section>`;
    })
    .join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><title>${escape(content.title)}</title><style>
  @page{size:A4;margin:16mm 17mm 17mm}*{box-sizing:border-box}html{background:#e9ebe7}body{margin:0;color:#182b25;font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif;font-size:${content.fontSize}pt;line-height:${content.lineHeight};word-break:break-word}main{width:210mm;min-height:297mm;margin:20px auto;padding:16mm 17mm 17mm;background:white;box-shadow:0 2px 16px #0001}.resume-header{border-bottom:2px solid #244e40;padding-bottom:7mm;margin-bottom:7mm}h1{font-size:24pt;margin:0 0 2mm;line-height:1.4}.role{font-size:11pt;color:#506158}section{margin:0 0 6mm}section header{break-inside:avoid;break-after:avoid}h2{font-size:14pt;margin:1mm 0;line-height:1.5}.category{font-size:9pt;color:#557164;letter-spacing:1px}.fields{font-size:10pt;color:#57625c}p{white-space:pre-wrap;margin:2mm 0;orphans:3;widows:3}.basic h2{font-size:22pt}.basic .category{display:none}@media print{html{background:#fff}main{width:auto;min-height:0;margin:0;padding:0;box-shadow:none}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body><main><header class="resume-header"><h1>${escape(person?.content.fields["姓名"] || person?.content.title || content.title)}</h1>${content.targetRole ? `<div class="role">求职意向：${escape(content.targetRole)}</div>` : ""}</header>${sections}</main></body></html>`;
}
