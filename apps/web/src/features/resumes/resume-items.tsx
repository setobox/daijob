import type { ResumeItem } from "@daijob/core/schema";
import { ArrowDown, ArrowUp, Lock, Unlock } from "lucide-react";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { cn } from "../../lib/class-name.ts";
import { sectionOrder } from "../../resume-templates/modern-cn.tsx";

const typeLabels: Record<ResumeItem["type"], string> = {
  personal: "基本信息",
  skill: "专业技能",
  employment: "工作经历",
  project: "项目经历",
  education: "教育经历",
  certificate: "资格证书",
};

export function ResumeItems({
  items,
  patchItems,
}: {
  items: ResumeItem[];
  patchItems: (next: ResumeItem[]) => void;
}) {
  // 按版面分组展示，只交换同一分区的两个条目，保留其他分区的顺序。
  const orderedItems = ["personal", ...sectionOrder.map((section) => section.type)].flatMap(
    (type) => items.filter((item) => item.type === type),
  );
  function moveItem(item: ResumeItem, neighbor?: ResumeItem) {
    if (!neighbor || item.type !== neighbor.type || item.locked || neighbor.locked) return;
    patchItems(
      items.map((entry) => (entry === item ? neighbor : entry === neighbor ? item : entry)),
    );
  }

  return (
    <div className="divide-y divide-edge">
      {orderedItems.map((item, index) => {
        const prev = orderedItems[index - 1];
        const nextItem = orderedItems[index + 1];
        const isModified = item.text !== item.originalText;
        return (
          <div key={item.id} className="grid min-w-0 grid-cols-1 gap-2 py-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
                <Checkbox
                  checked={item.selected}
                  disabled={item.locked}
                  onCheckedChange={(checked) => {
                    const next = items.map((entry) =>
                      entry.id === item.id ? { ...entry, selected: checked === true } : entry,
                    );
                    patchItems(next);
                  }}
                />
                <span className="shrink-0 text-xs text-muted">{typeLabels[item.type]}</span>
                <span className="wrap-anywhere">{item.heading}</span>
              </label>

              <div className="flex shrink-0 items-center gap-0.5">
                {item.type !== "personal" && (
                  <>
                    <button
                      type="button"
                      aria-label="上移"
                      disabled={prev?.type !== item.type || prev.locked || item.locked}
                      onClick={() => moveItem(item, prev)}
                      className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-35"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="下移"
                      disabled={nextItem?.type !== item.type || nextItem.locked || item.locked}
                      onClick={() => moveItem(item, nextItem)}
                      className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-35"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label={item.locked ? "解锁条目" : "锁定条目"}
                  title={
                    item.locked
                      ? "已锁定，AI 定制时不发送，同步时不覆盖"
                      : "锁定后，AI 定制时不发送，同步时不覆盖"
                  }
                  onClick={() => {
                    const next = items.map((entry) =>
                      entry.id === item.id ? { ...entry, locked: !entry.locked } : entry,
                    );
                    patchItems(next);
                  }}
                  className={cn(
                    "grid size-7 place-items-center rounded-label transition-colors hover:bg-subtle",
                    item.locked ? "text-brand-text" : "text-muted hover:text-ink",
                  )}
                >
                  {item.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                </button>
              </div>
            </div>

            {item.selected && (
              <Textarea
                aria-label={`编辑 ${item.heading}`}
                className={
                  item.type === "personal" || item.type === "skill" ? "min-h-9" : "min-h-16"
                }
                rows={item.type === "personal" || item.type === "skill" ? 1 : 3}
                disabled={item.locked}
                value={item.text}
                onChange={(event) => {
                  const value = event.target.value;
                  const next = items.map((entry) =>
                    entry.id === item.id ? { ...entry, text: value } : entry,
                  );
                  patchItems(next);
                }}
              />
            )}

            {(isModified || item.diffReason) && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs wrap-anywhere">
                <span className="text-success">
                  {item.diffReason ?? "只改了这份简历，事实库原文不变"}
                </span>
                {isModified && !item.locked && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = items.map((entry) =>
                        entry.id === item.id
                          ? { ...entry, text: entry.originalText, diffReason: undefined }
                          : entry,
                      );
                      patchItems(next);
                    }}
                    className="font-medium text-brand-text hover:underline"
                  >
                    恢复事实库原文
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
