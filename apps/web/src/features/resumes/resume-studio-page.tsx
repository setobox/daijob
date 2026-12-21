import type { ResumeItem } from "@daijob/core/schema";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  FileDown,
  Lock,
  RotateCcw,
  Sparkles,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { showError, showSuccess } from "../../components/ui/toast.tsx";
import { useAgentConnection } from "../agent/agent-api.ts";
import { cn } from "../../lib/class-name.ts";
import { ModernCnResume } from "../../resume-templates/modern-cn.tsx";
import {
  downloadResumeMarkdown,
  downloadResumePdf,
  useResume,
  useResumeMutations,
} from "./resumes-api.ts";

const typeLabels: Record<ResumeItem["type"], string> = {
  personal: "基本信息",
  skill: "专业技能",
  employment: "工作经历",
  project: "项目经历",
  education: "教育经历",
  certificate: "资格证书",
};

export function ResumeStudioPage() {
  const { id } = useParams();
  const resumeQuery = useResume(id);
  const connection = useAgentConnection();
  const { update, tailor, approvePlan, rejectPlan, rollback } = useResumeMutations();
  const [exportingPdf, setExportingPdf] = useState(false);

  if (resumeQuery.isPending) {
    return (
      <div className="pt-6">
        <Skeleton className="h-[75dvh] w-full rounded-panel" />
      </div>
    );
  }

  const resume = resumeQuery.data;
  if (!resume) {
    return (
      <div className="grid gap-3 pt-12 text-center">
        <p className="text-sm text-muted">找不到这份简历。</p>
        <div>
          <Button asChild variant="secondary">
            <Link to="/resumes">返回简历列表</Link>
          </Button>
        </div>
      </div>
    );
  }

  const patchItems = (items: ResumeItem[]) => {
    void update.mutateAsync({ id: resume.id, items });
  };

  function moveItem(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (!resume || target < 0 || target >= resume.items.length) return;
    if (resume.items[index]?.locked) return;
    const next = [...resume.items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    patchItems(next);
  }

  async function handleTailor() {
    if (!resume) return;
    try {
      const res = await tailor.mutateAsync(resume.id);
      if (res.mode === "applied") {
        showSuccess("已应用定制计划，可撤回本次修改");
      } else {
        showSuccess("已生成定制计划，请在左侧审阅后批准");
      }
    } catch (cause: unknown) {
      showError(cause instanceof Error ? cause.message : "定制失败");
    }
  }

  async function handleExportPdf() {
    if (!resume) return;
    setExportingPdf(true);
    try {
      await downloadResumePdf(resume.id, resume.title);
      showSuccess("已导出 A4 PDF 简历");
    } catch (cause: unknown) {
      showError(cause instanceof Error ? cause.message : "导出 PDF 失败");
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleExportMarkdown() {
    if (!resume) return;
    try {
      await downloadResumeMarkdown(resume.id, resume.title);
      showSuccess("已导出 Markdown 简历");
    } catch (cause: unknown) {
      showError(cause instanceof Error ? cause.message : "导出失败");
    }
  }

  return (
    <div className="grid gap-4 pt-4">
      {/* 顶部工具条 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-edge pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button asChild size="icon-sm" variant="ghost" aria-label="返回简历列表">
            <Link to="/resumes">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold text-ink">{resume.title}</h1>
            {resume.jobName && (
              <p className="truncate text-xs text-muted">目标岗位：{resume.jobName}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="排版密度"
            value={resume.density}
            onValueChange={(density) => void update.mutateAsync({ id: resume.id, density })}
            options={[
              { value: "standard", label: "标准" },
              { value: "compact", label: "紧凑" },
            ]}
          />
          <Button
            variant="secondary"
            loading={tailor.isPending}
            onClick={() => void handleTailor()}
          >
            <Sparkles className="size-4" />
            AI 定制
          </Button>
          <Button variant="secondary" onClick={() => void handleExportMarkdown()}>
            <FileDown className="size-4" />
            导出 MD
          </Button>
          <Button loading={exportingPdf} onClick={() => void handleExportPdf()}>
            <Download className="size-4" />
            导出 PDF
          </Button>
        </div>
      </header>

      {/* 双栏工作室：左选材精修 + 右实时 A4 预览 */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
        {/* 左栏 */}
        <section className="grid gap-3">
          {resume.jobId &&
            resume.items.some((item) => item.type === "project") &&
            !resume.items.some((item) => item.type === "project" && item.selected) && (
              <p className="text-sm text-muted">
                项目仍在候选中。勾选要写入的项目，或点「AI 定制」按岗位选材。
              </p>
            )}
          {connection.data?.connected && (
            <p className="text-xs leading-relaxed text-muted">
              定制时会发送岗位名称和要求，以及工作经历、项目和技能。未勾选的条目也会发送，锁定的条目不会发送。
              <a
                href="/docs/models.html"
                target="_blank"
                rel="noreferrer"
                className="text-brand-text hover:underline"
              >
                发送范围
              </a>
            </p>
          )}
          {resume.pendingPlan && (
            <div className="grid gap-3 rounded-panel border border-brand bg-brand-soft/60 p-4">
              <div>
                <p className="text-sm font-semibold text-ink">定制计划等待批准</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {resume.pendingPlan.summary}
                </p>
              </div>
              {resume.pendingPlan.steps.length > 0 && (
                <ul className="grid gap-1.5 text-xs">
                  {resume.pendingPlan.steps.map((step) => (
                    <li
                      key={`${step.itemId}-${step.action}`}
                      className="rounded-control border border-edge bg-panel px-2.5 py-2"
                    >
                      <span className="font-medium text-ink">
                        {{ include: "加入", promote: "前置", rewrite: "改写" }[step.action]} ·{" "}
                        {step.heading}
                      </span>
                      <span className="ml-1.5 text-muted">· {step.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  loading={approvePlan.isPending}
                  onClick={() =>
                    void approvePlan
                      .mutateAsync(resume.id)
                      .then(() => showSuccess("已应用定制计划，可撤回本次修改"))
                  }
                >
                  批准并应用
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void rejectPlan.mutateAsync(resume.id)}
                >
                  放弃此计划
                </Button>
              </div>
            </div>
          )}

          {/* 任务检查点：一键撤回到任务开始前 */}
          {resume.lastCheckpoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-edge bg-subtle px-3.5 py-2.5 text-xs">
              <span className="min-w-0 truncate text-ink">
                最近定制：{resume.lastCheckpoint.summary}
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={rollback.isPending}
                onClick={() =>
                  void rollback
                    .mutateAsync(resume.id)
                    .then(() => showSuccess("已撤回到本次定制开始前"))
                }
              >
                <RotateCcw className="size-3.5" />
                撤回到任务开始前
              </Button>
            </div>
          )}

          {/* 素材条目编辑列表 */}
          {resume.items.length === 0 ? (
            <div className="grid gap-3 rounded-panel border border-edge bg-panel p-5 text-center">
              <p className="text-sm font-medium text-ink">当前事实库里还没有可选素材</p>
              <p className="text-xs leading-relaxed text-muted">
                在事实库录入经历后，回到简历列表点「同步经历」。
              </p>
              <div className="pt-1">
                <Button asChild size="sm" variant="secondary">
                  <Link to="/facts">前往事实库</Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-2.5">
              {resume.items.map((item, index) => {
                const isModified = item.text !== item.originalText;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "grid gap-2 rounded-panel border p-3 transition-colors",
                      item.selected
                        ? "border-edge bg-panel"
                        : "border-edge/60 bg-subtle/40 opacity-65",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
                        <Checkbox
                          checked={item.selected}
                          disabled={item.locked}
                          onCheckedChange={(checked) => {
                            const next = resume.items.map((entry) =>
                              entry.id === item.id
                                ? { ...entry, selected: checked === true }
                                : entry,
                            );
                            patchItems(next);
                          }}
                        />
                        <span className="shrink-0 rounded-label bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted">
                          {typeLabels[item.type]}
                        </span>
                        <span className="truncate">{item.heading}</span>
                      </label>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label="上移"
                          disabled={index === 0 || item.locked}
                          onClick={() => moveItem(index, -1)}
                          className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-35"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="下移"
                          disabled={index === resume.items.length - 1 || item.locked}
                          onClick={() => moveItem(index, 1)}
                          className="grid size-7 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-35"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={item.locked ? "解锁条目" : "锁定条目"}
                          title={
                            item.locked
                              ? "已锁定，AI 定制时不发送，同步时不覆盖"
                              : "锁定后，AI 定制时不发送，同步时不覆盖"
                          }
                          onClick={() => {
                            const next = resume.items.map((entry) =>
                              entry.id === item.id ? { ...entry, locked: !entry.locked } : entry,
                            );
                            patchItems(next);
                          }}
                          className={cn(
                            "grid size-7 place-items-center rounded-label transition-colors hover:bg-subtle",
                            item.locked ? "text-brand-text" : "text-muted hover:text-ink",
                          )}
                        >
                          {item.locked ? (
                            <Lock className="size-3.5" />
                          ) : (
                            <Unlock className="size-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {item.selected && (
                      <Textarea
                        rows={item.type === "personal" || item.type === "skill" ? 1 : 3}
                        disabled={item.locked}
                        value={item.text}
                        onChange={(event) => {
                          const value = event.target.value;
                          const next = resume.items.map((entry) =>
                            entry.id === item.id ? { ...entry, text: value } : entry,
                          );
                          patchItems(next);
                        }}
                      />
                    )}

                    {(isModified || item.diffReason) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-accent-soft/70 px-2.5 py-1.5 text-xs">
                        <span className="text-success">
                          {item.diffReason ?? "已针对当前简历微调表述（不影响事实库原件）"}
                        </span>
                        {isModified && !item.locked && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = resume.items.map((entry) =>
                                entry.id === item.id
                                  ? { ...entry, text: entry.originalText, diffReason: undefined }
                                  : entry,
                              );
                              patchItems(next);
                            }}
                            className="font-medium text-brand-text hover:underline"
                          >
                            恢复事实原句
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 右栏：实时 A4 纸面预览 */}
        <section aria-label="A4 实时预览" className="overflow-x-auto pb-8">
          <ModernCnResume resume={resume} />
        </section>
      </div>
    </div>
  );
}
