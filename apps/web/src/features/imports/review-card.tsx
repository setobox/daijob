import type { FactLibrary, ImportDecision, ImportSuggestion } from "@daijob/core/schema";
import { AlertTriangle, Check, GitMerge, Pencil, X } from "lucide-react";
import { useRef } from "react";
import { Badge } from "../../components/ui/badge.tsx";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Select } from "../../components/ui/select.tsx";
import { FactPeriod, FactPreview, titleParts } from "../facts/fact-preview.tsx";
import { ReviewDiff } from "./review-diff.tsx";

export function ReviewCard({
  suggestion,
  active,
  select,
  decision,
  onDecision,
  onReset,
  onEdit,
  library,
}: {
  suggestion: ImportSuggestion;
  active: boolean;
  select: () => void;
  decision?: ImportDecision | undefined;
  onDecision: (decision: ImportDecision) => void;
  onReset: () => void;
  onEdit: () => void;
  library: FactLibrary;
}) {
  const titleButton = useRef<HTMLButtonElement>(null);
  const { id, duplicates } = suggestion;
  const accepted = decision?.action === "accept" ? decision : undefined;
  const rejected = decision?.action === "reject";
  const merge = duplicates.find((item) => item.id === accepted?.mergeId);
  const draft = accepted?.draft ?? merge?.merged ?? suggestion.draft;
  const { title, detail } = titleParts(draft, library);
  const fullTitle = [title, detail].filter(Boolean).join(" · ");
  const matches = duplicates.map((item) => {
    const existing = titleParts(item.draft, library);
    return { ...item, title: [existing.title, existing.detail].filter(Boolean).join(" · ") };
  });

  function choose(action: "accept" | "reject", mergeId?: string) {
    select();
    onDecision(action === "reject" ? { id, action } : { id, action, ...(mergeId && { mergeId }) });
    titleButton.current?.focus({ preventScroll: true });
  }

  return (
    <article
      data-import-card={id}
      data-active={active}
      data-decision={decision?.action}
      onClick={select}
      className="import-card grid min-w-0 gap-3 rounded-panel border border-edge bg-panel p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <h3 className="min-w-0 self-center font-semibold">
          <button
            ref={titleButton}
            type="button"
            data-import-select
            onClick={select}
            aria-pressed={active}
            // The active card border already marks keyboard focus; a second ring on the title is noise.
            className="rounded-label text-left wrap-anywhere hover:text-brand-text focus-visible:outline-none"
          >
            {fullTitle}
          </button>
        </h3>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {accepted && <Badge tone="success">已接受</Badge>}
          {accepted?.draft && <Badge tone="brand">已修改</Badge>}
          {rejected && <Badge tone="neutral">已拒绝</Badge>}
          {!rejected && (
            <IconButton
              aria-label={`编辑 ${fullTitle}`}
              size="icon-sm"
              onClick={(event) => {
                event.stopPropagation();
                select();
                onEdit();
              }}
            >
              <Pencil aria-hidden className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
      <div className="text-sm">
        <FactPeriod draft={draft} terms={[]} />
        <FactPreview draft={draft} library={library} terms={[]} />
        {suggestion.candidateCount > 1 && (
          <p className="mt-1 text-xs text-muted">
            本批 {suggestion.candidateCount} 处同名内容已汇总
          </p>
        )}
      </div>
      {decision ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              select();
              onReset();
              titleButton.current?.focus({ preventScroll: true });
            }}
          >
            {rejected ? "恢复" : "撤回"}
          </Button>
        </div>
      ) : matches.length ? (
        <div className="grid gap-2 border-t border-edge pt-3">
          <p className="flex items-start gap-2 text-sm font-medium text-warning">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 wrap-anywhere">
              可能与已有{matches.map(({ title }) => `「${title}」`).join("、")}重复
            </span>
          </p>
          {matches.map((item) => (
            <details key={item.id} className="group rounded-label text-sm">
              <summary className="cursor-pointer text-brand-text">
                <span className="group-open:hidden">查看差异和合并结果</span>
                <span className="hidden group-open:inline">收起差异</span>
                {matches.length > 1 ? ` · ${item.title}` : ""}
              </summary>
              <ReviewDiff
                previous={item.draft}
                incoming={suggestion.draft}
                merged={item.merged}
                library={library}
              />
            </details>
          ))}
          <div className="import-card-actions flex flex-wrap items-center gap-2">
            {matches.length === 1 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => choose("accept", matches[0]?.id)}
              >
                <GitMerge aria-hidden className="size-3.5" /> 合并
              </Button>
            ) : (
              <div className="w-36 max-w-full shrink-0">
                <Select
                  aria-label="选择合并对象"
                  value=""
                  placeholder="合并到已有条目"
                  options={matches.map(({ id, title }) => ({ value: id, label: title }))}
                  onValueChange={(target) => choose("accept", target)}
                />
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => choose("accept")}>
              保留两条
            </Button>
            <Button variant="ghost" size="sm" onClick={() => choose("reject")}>
              <X aria-hidden className="size-3.5" /> 拒绝
            </Button>
          </div>
        </div>
      ) : (
        <div className="import-card-actions flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => choose("accept")}>
            <Check aria-hidden className="size-3.5" /> 接受
          </Button>
          <Button size="sm" variant="ghost" onClick={() => choose("reject")}>
            <X aria-hidden className="size-3.5" /> 拒绝
          </Button>
        </div>
      )}
    </article>
  );
}
