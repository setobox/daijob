import {
  REQUIREMENT_CATEGORY_LABELS,
  JobRequirementCategorySchema,
  type JobEvidenceReport,
  type JobRequirementCategory,
  type WebJobRequirement,
  type WebJobView,
} from "@daijob/core/schema";
import { CheckCircle2, CircleAlert, HelpCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Disclosure } from "../../components/ui/disclosure.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { showError, showSuccess } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { cn } from "../../lib/class-name.ts";
import { useJobMutations } from "./jobs-api.ts";

const categories: JobRequirementCategory[] = [
  "required",
  "preferred",
  "responsibility",
  "constraint",
];

const levelMeta = {
  supported: {
    label: "有项目实证",
    icon: CheckCircle2,
    badge: "bg-success-soft text-success",
  },
  "self-rated": {
    label: "仅有自评",
    icon: CircleAlert,
    badge: "bg-warning-soft text-warning",
  },
  gap: {
    label: "缺口待补",
    icon: HelpCircle,
    badge: "bg-subtle text-muted",
  },
} as const;

export function JobEvidencePanel({
  job,
  evidence,
}: {
  job: WebJobView;
  evidence: JobEvidenceReport | undefined;
}) {
  const { parseJd, saveRequirements, followupFact } = useJobMutations();
  const [newReqText, setNewReqText] = useState("");
  const [newReqCat, setNewReqCat] = useState<JobRequirementCategory>("required");
  const [followupId, setFollowupId] = useState<string | null>(null);
  const [factTitle, setFactTitle] = useState("");
  const [factDesc, setFactDesc] = useState("");
  const [factKind, setFactKind] = useState<"project" | "skill">("project");

  async function handleParse() {
    try {
      const res = await parseJd.mutateAsync(job.id);
      showSuccess(
        res.usedAi
          ? `已用 AI 拆解出 ${res.job.requirements.length} 条岗位要求`
          : `已按规则拆解出 ${res.job.requirements.length} 条岗位要求`,
      );
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "拆解 JD 失败");
    }
  }

  async function handleAddRequirement(event: React.FormEvent) {
    event.preventDefault();
    const text = newReqText.trim();
    if (!text) return;
    const next: WebJobRequirement[] = [
      ...job.requirements,
      { id: crypto.randomUUID(), category: newReqCat, basis: "explicit", text },
    ];
    await saveRequirements.mutateAsync({ id: job.id, requirements: next });
    setNewReqText("");
  }

  async function handleRemoveRequirement(reqId: string) {
    const next = job.requirements.filter((item) => item.id !== reqId);
    await saveRequirements.mutateAsync({ id: job.id, requirements: next });
  }

  async function handleCycleCategory(req: WebJobRequirement) {
    const nextIndex = (categories.indexOf(req.category) + 1) % categories.length;
    const nextCategory = categories[nextIndex] ?? "required";
    const next = job.requirements.map((item) =>
      item.id === req.id ? { ...item, category: nextCategory } : item,
    );
    await saveRequirements.mutateAsync({ id: job.id, requirements: next });
  }

  async function handleSaveFollowup(event: React.FormEvent) {
    event.preventDefault();
    if (!factTitle.trim() || !factDesc.trim()) return;
    try {
      await followupFact.mutateAsync({
        id: job.id,
        title: factTitle.trim(),
        description: factDesc.trim(),
        kind: factKind,
      });
      setFactTitle("");
      setFactDesc("");
      setFollowupId(null);
      showSuccess("已确认写入事实库并刷新证据对照");
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "保存失败");
    }
  }

  const rows =
    evidence?.rows ??
    job.requirements.map((requirement) => ({
      requirement,
      level: "gap" as const,
      hits: [],
    }));

  return (
    <div className="grid gap-4">
      {/* 概览条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-edge bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-medium text-ink">共 {job.requirements.length} 条要求</span>
          {evidence && (
            <>
              <span className="rounded-label bg-success-soft px-2 py-0.5 font-medium text-success">
                有项目实证 {evidence.summary.supported}
              </span>
              <span className="rounded-label bg-warning-soft px-2 py-0.5 font-medium text-warning">
                仅有自评 {evidence.summary.selfRated}
              </span>
              <span className="rounded-label bg-subtle px-2 py-0.5 font-medium text-muted">
                缺口待补 {evidence.summary.gap}
              </span>
            </>
          )}
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!job.jdText.trim()}
          loading={parseJd.isPending}
          onClick={() => void handleParse()}
        >
          <Sparkles className="size-3.5" />
          {job.requirements.length > 0 ? "重新拆解 JD" : "拆解 JD 要求"}
        </Button>
      </div>

      {/* 要求 × 我的证据 列表 */}
      {rows.length === 0 ? (
        <div className="rounded-panel border border-edge bg-subtle/40 px-4 py-8 text-center text-sm text-muted">
          {job.jdText.trim()
            ? "点「拆解 JD 要求」，对照事实库查找相关经历。"
            : "先在「JD 原文与备注」中粘贴岗位描述，再拆解要求。"}
        </div>
      ) : (
        <div className="grid gap-2.5">
          {rows.map(({ requirement, level, hits }) => {
            const meta = levelMeta[level];
            const Icon = meta.icon;
            const isOpen = followupId === requirement.id;
            return (
              <div
                key={requirement.id}
                className="rounded-panel border border-edge bg-panel p-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        title="点击切换要求分类"
                        onClick={() => void handleCycleCategory(requirement)}
                        className="rounded-label bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted transition-colors hover:text-ink"
                      >
                        {REQUIREMENT_CATEGORY_LABELS[requirement.category]}
                      </button>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-label px-2 py-0.5 text-[11px] font-medium",
                          meta.badge,
                        )}
                      >
                        <Icon className="size-3" />
                        {meta.label}
                      </span>
                      {requirement.basis === "inferred" && (
                        <span className="rounded-label border border-edge px-1.5 py-0.5 text-[11px] text-muted">
                          模型推断
                        </span>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-ink">{requirement.text}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {level !== "supported" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setFollowupId(isOpen ? null : requirement.id)}
                      >
                        补充经历
                      </Button>
                    )}
                    <button
                      type="button"
                      aria-label="删除要求"
                      onClick={() => void handleRemoveRequirement(requirement.id)}
                      className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-danger"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                {hits.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-edge/70 pt-2.5">
                    {hits.map((hit) => (
                      <span
                        key={hit.factId}
                        title={hit.summary}
                        className="inline-flex items-center gap-1.5 rounded-control bg-subtle px-2.5 py-1 text-xs text-ink"
                      >
                        <span className="font-medium">{hit.title}</span>
                        <span className="text-muted">· {hit.reason}</span>
                      </span>
                    ))}
                  </div>
                )}

                <Disclosure open={isOpen}>
                  <form
                    onSubmit={(event) => void handleSaveFollowup(event)}
                    className="mt-3 grid gap-2.5 rounded-control border border-edge bg-subtle/60 p-3"
                  >
                    <p className="text-xs font-medium text-ink">补充经历，确认后写入事实库</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setFactKind("project")}
                        className={cn(
                          "rounded-label px-2.5 py-1 text-xs font-medium",
                          factKind === "project" ? "bg-panel text-ink" : "text-muted",
                        )}
                      >
                        项目实战
                      </button>
                      <button
                        type="button"
                        onClick={() => setFactKind("skill")}
                        className={cn(
                          "rounded-label px-2.5 py-1 text-xs font-medium",
                          factKind === "skill" ? "bg-panel text-ink" : "text-muted",
                        )}
                      >
                        技能补充
                      </button>
                    </div>
                    <Input
                      placeholder={factKind === "project" ? "项目名称" : "技能名称"}
                      value={factTitle}
                      onChange={(event) => setFactTitle(event.target.value)}
                      required
                    />
                    <Textarea
                      rows={2}
                      placeholder="你本人具体负责并完成了什么？"
                      value={factDesc}
                      onChange={(event) => setFactDesc(event.target.value)}
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setFollowupId(null)}>
                        取消
                      </Button>
                      <Button size="sm" type="submit" loading={followupFact.isPending}>
                        确认入库并刷新
                      </Button>
                    </div>
                  </form>
                </Disclosure>
              </div>
            );
          })}
        </div>
      )}

      {/* 手动补充一条要求 */}
      <form
        onSubmit={(event) => void handleAddRequirement(event)}
        className="flex flex-wrap items-center gap-2 rounded-panel border border-edge bg-panel p-2.5"
      >
        <select
          aria-label="要求分类"
          value={newReqCat}
          onChange={(event) => setNewReqCat(JobRequirementCategorySchema.parse(event.target.value))}
          className="min-h-9 rounded-control border border-edge bg-subtle px-2.5 text-xs text-ink"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {REQUIREMENT_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>
        <Input
          className="min-w-48 flex-1"
          placeholder="手动补充一条岗位要求…"
          value={newReqText}
          onChange={(event) => setNewReqText(event.target.value)}
        />
        <Button size="sm" type="submit" variant="secondary" disabled={!newReqText.trim()}>
          <Plus className="size-3.5" />
          添加
        </Button>
      </form>
    </div>
  );
}
