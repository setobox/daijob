import {
  REQUIREMENT_CATEGORY_LABELS,
  JobRequirementCategorySchema,
  type JobEvidenceReport,
  type JobRequirementCategory,
  type WebJobRequirement,
  type WebJobView,
} from "@daijob/core/schema";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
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

const levelLabels = {
  supported: "有相关经历",
  "self-rated": "仅有技能记录",
  gap: "未找到相关经历",
} as const;

export function JobEvidencePanel({
  job,
  evidence,
}: {
  job: WebJobView;
  evidence: JobEvidenceReport;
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
          ? `模型拆解出 ${res.job.requirements.length} 条岗位要求`
          : `已在本机拆解出 ${res.job.requirements.length} 条岗位要求`,
      );
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "未能拆解岗位描述，请重试。");
    }
  }

  function handleAddRequirement(event: React.FormEvent) {
    event.preventDefault();
    const text = newReqText.trim();
    if (!text) return;
    const next: WebJobRequirement[] = [
      ...job.requirements,
      { id: crypto.randomUUID(), category: newReqCat, basis: "explicit", text },
    ];
    saveRequirements.mutate(
      { id: job.id, requirements: next },
      { onSuccess: () => setNewReqText(""), onError: () => showError("要求未添加，请重试。") },
    );
  }

  function handleRemoveRequirement(reqId: string) {
    const next = job.requirements.filter((item) => item.id !== reqId);
    saveRequirements.mutate(
      { id: job.id, requirements: next },
      { onError: () => showError("要求未更新，请重试。") },
    );
  }

  function changeCategory(req: WebJobRequirement, nextCategory: JobRequirementCategory) {
    const next = job.requirements.map((item) =>
      item.id === req.id ? { ...item, category: nextCategory } : item,
    );
    saveRequirements.mutate(
      { id: job.id, requirements: next },
      { onError: () => showError("要求未更新，请重试。") },
    );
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
      showSuccess("已存入事实库，要求对照已更新");
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "经历未保存，请重试。");
    }
  }

  const { rows, summary } = evidence;
  return (
    <div className="grid gap-4" data-followup-open={followupId ? "" : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="font-medium text-ink">共 {rows.length} 条要求</span>
          {summary.supported > 0 && <span>有相关经历 {summary.supported}</span>}
          {summary.selfRated > 0 && <span>仅有技能记录 {summary.selfRated}</span>}
          {summary.gap > 0 && <span>未找到相关经历 {summary.gap}</span>}
        </div>
        {job.jdText.trim() && (
          <ConfirmPill
            title={rows.length ? "重新拆解岗位描述？" : "拆解岗位描述？"}
            description={`${rows.length ? "现有要求清单将被替换。" : ""}已连接模型时会发送岗位描述，否则由本机拆解。`}
            confirmLabel="确认拆解"
            loading={parseJd.isPending}
            danger={rows.length > 0}
            onConfirm={handleParse}
          >
            <RefreshCw className="size-3.5" />
            {rows.length > 0 ? "重新拆解 JD" : "拆解 JD 要求"}
          </ConfirmPill>
        )}
      </div>
      {rows.length === 0 ? (
        <div className="border-t border-edge py-6 text-sm text-muted">
          {job.jdText.trim()
            ? "点「拆解 JD 要求」，对照事实库查找相关经历。"
            : "可以直接添加要求，也可以在「JD 原文与备注」里粘贴岗位描述。"}
        </div>
      ) : (
        <div className="grid min-w-0 divide-y divide-edge border-y border-edge">
          {rows.map(({ requirement, level, hits }) => {
            const isOpen = followupId === requirement.id;
            return (
              <div key={requirement.id} className="min-w-0 py-4 wrap-anywhere">
                <div className="flex flex-col items-start justify-between gap-1 sm:flex-row sm:gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label="更改要求分类"
                        value={requirement.category}
                        onChange={(event) =>
                          changeCategory(
                            requirement,
                            JobRequirementCategorySchema.parse(event.target.value),
                          )
                        }
                        className="cursor-pointer rounded-label border-edge bg-transparent text-xs font-medium text-brand-text hover:underline"
                      >
                        {categories.map((category) => (
                          <option key={category} value={category}>
                            {REQUIREMENT_CATEGORY_LABELS[category]}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-muted">· {levelLabels[level]}</span>
                      {requirement.basis === "inferred" && (
                        <span className="text-xs text-muted">模型推断</span>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-ink">{requirement.text}</p>
                    {hits.length > 0 && (
                      <div className="grid gap-1">
                        {hits.map((hit) => (
                          <p key={hit.factId} title={hit.summary} className="text-sm wrap-anywhere">
                            <span className="font-medium">{hit.title}</span>
                            <span className="text-muted"> · {hit.reason}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {level !== "supported" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={isOpen}
                        onClick={() => setFollowupId(isOpen ? null : requirement.id)}
                      >
                        补充经历
                      </Button>
                    )}
                    <button
                      type="button"
                      aria-label="删除要求"
                      onClick={() => handleRemoveRequirement(requirement.id)}
                      className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-danger"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                <Disclosure open={isOpen}>
                  <form
                    onSubmit={(event) => void handleSaveFollowup(event)}
                    className="mt-3 grid gap-2.5 border-l-2 border-edge pl-3"
                  >
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setFactKind("project")}
                        className={cn(
                          "rounded-label px-2.5 py-1 text-xs font-medium",
                          factKind === "project" ? "bg-brand-soft text-brand-text" : "text-muted",
                        )}
                      >
                        项目经历
                      </button>
                      <button
                        type="button"
                        onClick={() => setFactKind("skill")}
                        className={cn(
                          "rounded-label px-2.5 py-1 text-xs font-medium",
                          factKind === "skill" ? "bg-brand-soft text-brand-text" : "text-muted",
                        )}
                      >
                        专业技能
                      </button>
                    </div>
                    <Input
                      aria-label={factKind === "project" ? "项目名称" : "技能名称"}
                      placeholder={factKind === "project" ? "项目名称" : "技能名称"}
                      value={factTitle}
                      onChange={(event) => setFactTitle(event.target.value)}
                      required
                    />
                    <Textarea
                      rows={2}
                      aria-label="经历说明"
                      placeholder={
                        factKind === "project" ? "负责的工作和结果" : "在哪些项目中用过这项技能"
                      }
                      value={factDesc}
                      onChange={(event) => setFactDesc(event.target.value)}
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setFollowupId(null)}>
                        取消
                      </Button>
                      <Button size="sm" type="submit" loading={followupFact.isPending}>
                        存入事实库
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
        onSubmit={(event) => handleAddRequirement(event)}
        className="flex flex-wrap items-center gap-2"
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
          aria-label="补充岗位要求"
          className="min-w-36 flex-1"
          placeholder="补充岗位要求"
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
