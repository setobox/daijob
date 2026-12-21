import type { WebResume } from "@daijob/core/schema";
import { cn } from "../lib/class-name.ts";

export const sectionOrder: { type: WebResume["items"][number]["type"]; title: string }[] = [
  { type: "skill", title: "专业技能" },
  { type: "employment", title: "工作经历" },
  { type: "project", title: "项目经历" },
  { type: "education", title: "教育经历" },
  { type: "certificate", title: "资格证书" },
];

/**
 * 中文 A4 简历预览。
 * 固定纯白打印纸面与打印墨色，不受深色主题影响；预览态提供柔和的 A4 第一页底部参考线。
 */
export function ModernCnResume({ resume }: { resume: WebResume }) {
  const selected = resume.items.filter((item) => item.selected);
  const personal = selected.filter((item) => item.type === "personal");
  const nameItem = personal.find((item) => item.field === "name");
  const summaryItem = personal.find((item) => item.field === "summary");
  const contacts = personal.filter((item) => item.field !== "name" && item.field !== "summary");
  const isCompact = resume.density === "compact";

  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-[794px] min-h-[1123px] rounded-control border border-edge bg-white text-[#1c2026] tabular-nums wrap-anywhere",
        isCompact
          ? "px-9 py-7 text-[12.5px] leading-[1.48]"
          : "px-11 py-10 text-[13.5px] leading-[1.6]",
      )}
    >
      {/* 仅在预览中标出第一页的参考高度 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[1123px] flex items-center gap-2 px-4"
      >
        <div className="h-px flex-1 border-t border-dashed border-[#176fbd]/45" />
        <span className="rounded bg-[#e9f2fc] px-1.5 py-0.5 text-[length:calc(12px/var(--paper-scale,1))] font-medium text-[#176fbd]">
          A4 第 1 页参考线
        </span>
        <div className="h-px flex-1 border-t border-dashed border-[#176fbd]/45" />
      </div>

      <header
        className={cn(
          "border-b-[1.5px] border-[#176fbd]",
          isCompact ? "mb-2.5 pb-2" : "mb-3.5 pb-3",
        )}
      >
        <h1
          className={cn(
            "font-bold tracking-wide text-[#111827]",
            isCompact ? "text-[21px]" : "text-[24px]",
          )}
        >
          {nameItem?.text.trim() || resume.title}
        </h1>
        {contacts.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-[#4b5563]">
            {contacts.map((c) => (
              <span key={c.id}>
                {c.heading}：{c.text}
              </span>
            ))}
          </div>
        )}
        {summaryItem?.text.trim() && (
          <p className="mt-2 whitespace-pre-wrap text-[#374151]">{summaryItem.text}</p>
        )}
      </header>

      {selected.length === 0 ? (
        <p className="py-16 text-center text-sm text-[#6b7280]">
          {resume.items.length
            ? "勾选经历后，这里会显示简历正文。"
            : "添加并同步经历后，这里会显示简历正文。"}
        </p>
      ) : (
        sectionOrder.map(({ type, title }) => {
          const group = selected.filter((item) => item.type === type);
          if (group.length === 0) return null;
          return (
            <section key={type} className={isCompact ? "mt-2.5" : "mt-3.5"}>
              <h2
                className={cn(
                  "border-b border-[#e5e7eb] pb-0.5 font-bold tracking-wider text-[#176fbd]",
                  isCompact ? "mb-1.5 text-[13.5px]" : "mb-2 text-[14.5px]",
                )}
              >
                {title}
              </h2>
              {group.map((item) => {
                if (type === "skill") {
                  return (
                    <div key={item.id} className="mb-1">
                      <strong className="font-semibold text-[#111827]">{item.heading}：</strong>
                      <span>{item.text}</span>
                    </div>
                  );
                }
                const lines = item.text
                  .split(/\r?\n/)
                  .map((line) => line.replace(/^[-•·]\s*/, "").trim())
                  .filter(Boolean);
                return (
                  <article key={item.id} className={isCompact ? "mb-2" : "mb-2.5"}>
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <strong className="font-semibold text-[#111827]">{item.heading}</strong>
                        {item.subheading && (
                          <span className="text-[0.94em] text-[#4b5563]">{item.subheading}</span>
                        )}
                      </div>
                      {item.period && (
                        <span className="shrink-0 text-[0.9em] text-[#6b7280]">{item.period}</span>
                      )}
                    </div>
                    {lines.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {lines.map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </section>
          );
        })
      )}
    </div>
  );
}
