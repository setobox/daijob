import type { ResumeItem } from "@daijob/core/schema";
import { ArrowLeft, Download, FileDown } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { Button } from "../../components/ui/button.tsx";
import { SyncDialog } from "./sync-dialog.tsx";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
import { ResumeItems } from "./resume-items.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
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

export function ResumeStudioPage() {
  const { id } = useParams();
  const resumeQuery = useResume(id);
  const connection = useAgentConnection();
  const { update, tailor, approvePlan, rejectPlan, rollback } = useResumeMutations();
  const [view, setView] = useState<"edit" | "preview">("edit");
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
        <p role="alert" className="text-sm text-muted">
          无法读取这份简历。
        </p>
        <div>
          <Button variant="secondary" size="sm" onClick={() => void resumeQuery.refetch()}>
            重试
          </Button>
        </div>
        <div>
          <Button asChild variant="secondary">
            <Link to="/resumes">返回简历列表</Link>
          </Button>
        </div>
      </div>
    );
  }

  const patchItems = (items: ResumeItem[]) => {
    update.mutate({ id: resume.id, items }, { onError: () => showError("修改未保存，请重试。") });
  };

  async function handleTailor() {
    if (!resume) return;
    try {
      const res = await tailor.mutateAsync(resume.id);
      if (res.mode === "applied") {
        showSuccess("已更新这份简历，可撤回本次定制");
      } else {
        setView("edit");
      }
    } catch (cause: unknown) {
      showError(cause instanceof Error ? cause.message : "未能生成建议，请重试。");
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

  const canExport = resume.items.some((item) => item.selected);
  const canTailor =
    connection.data?.connected === false
      ? resume.items.some((item) => item.type === "project" && !item.locked)
      : resume.items.some(
          (item) => !item.locked && ["project", "employment", "skill"].includes(item.type),
        );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 pt-4">
      {/* 顶部工具条 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-edge pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button asChild size="icon-sm" variant="ghost" aria-label="返回简历列表">
            <Link to="/resumes">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold wrap-anywhere text-ink">{resume.title}</h1>
            {resume.jobName && <p className="truncate text-xs text-muted">{resume.jobName}</p>}
          </div>
        </div>

        <div
          className={cn(
            "grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap",
            view === "preview"
              ? "max-sm:[&>fieldset]:col-span-2"
              : "max-sm:grid-cols-3 max-sm:[&>button]:px-1 max-sm:[&>button_svg]:hidden",
          )}
        >
          <SegmentedControl
            label="排版密度"
            className={cn(view === "edit" && "max-xl:hidden")}
            value={resume.density}
            onValueChange={(density) =>
              update.mutate(
                { id: resume.id, density },
                { onError: () => showError("排版密度未保存，请重试。") },
              )
            }
            options={[
              { value: "standard", label: "标准" },
              { value: "compact", label: "紧凑" },
            ]}
          />
          <Button
            variant="secondary"
            disabled={
              !canTailor || !!resume.pendingPlan || connection.isPending || connection.isError
            }
            className={view === "preview" ? "max-xl:hidden" : undefined}
            loading={tailor.isPending}
            onClick={() => void handleTailor()}
          >
            AI 定制
          </Button>
          <Button
            variant="secondary"
            disabled={!canExport}
            onClick={() => void handleExportMarkdown()}
          >
            <FileDown className="size-4" />
            导出 MD
          </Button>
          <Button
            disabled={!canExport}
            variant={resume.pendingPlan || !canExport ? "secondary" : "primary"}
            loading={exportingPdf}
            onClick={() => void handleExportPdf()}
          >
            <Download className="size-4" />
            导出 PDF
          </Button>
        </div>
      </header>

      <SegmentedControl
        label="简历视图"
        className="xl:hidden"
        value={view}
        onValueChange={setView}
        options={[
          { value: "edit", label: "编辑" },
          { value: "preview", label: "A4 预览" },
        ]}
      />
      <div className="grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
        <section
          className={cn("grid min-w-0 grid-cols-1 gap-3", view === "preview" && "max-xl:hidden")}
        >
          {resume.jobId &&
            resume.items.some((item) => item.type === "project") &&
            !resume.items.some((item) => item.type === "project" && item.selected) && (
              <p className="text-sm text-muted">项目默认不勾选。选中后才会出现在这份简历里。</p>
            )}
          {!canTailor && resume.items.length > 0 && !resume.pendingPlan && (
            <p className="text-xs text-muted">
              {connection.data?.connected
                ? "只有未锁定的工作经历、项目和技能可以参与定制。"
                : "未连接模型。要在本机选项目，至少需要一个未锁定的项目。"}
            </p>
          )}
          {connection.isError && (
            <p role="alert" className="text-sm text-danger">
              无法读取模型设置。
              <Button size="sm" variant="secondary" onClick={() => void connection.refetch()}>
                重试
              </Button>
            </p>
          )}
          {!resume.pendingPlan && canTailor && connection.data?.connected === false && (
            <p className="text-xs text-muted">
              {resume.jobId
                ? "未连接模型，定制时在本机按岗位关键词选项目。"
                : "未关联岗位且未连接模型，定制时会选用第一个未锁定的项目。"}
            </p>
          )}
          {!resume.pendingPlan && canTailor && connection.data?.connected && (
            <p className="text-xs leading-relaxed text-muted">
              定制时会发送{resume.jobId && "岗位名称和要求，以及"}
              未锁定的工作经历、项目和技能，包括未勾选的条目。
              {connection.data.oversight === "autopilot" && "当前为自动模式，建议会直接应用。"}
              <a
                href="/docs/models.html"
                target="_blank"
                rel="noreferrer"
                className="text-brand-text hover:underline"
              >
                查看发送范围
              </a>
            </p>
          )}
          {resume.pendingPlan && (
            <div className="grid gap-3 border-b border-edge pb-4 wrap-anywhere">
              <div>
                <p className="text-sm font-semibold text-ink">定制建议</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {resume.pendingPlan.summary}
                </p>
              </div>
              {resume.pendingPlan.steps.length > 0 && (
                <ul className="divide-y divide-edge text-sm">
                  {resume.pendingPlan.steps.map((step) => (
                    <li key={`${step.itemId}-${step.action}`} className="py-2">
                      <span className="font-medium text-ink">
                        {{ include: "加入", promote: "移到同类首位", rewrite: "改写" }[step.action]}{" "}
                        · {step.heading}
                      </span>
                      <p className="mt-1 text-muted">{step.reason}</p>
                      {step.action === "rewrite" && (
                        <div className="mt-2 border-l-2 border-edge pl-3 whitespace-pre-wrap">
                          <p className="text-muted">原文 · {step.before}</p>
                          <p>改写 · {step.after}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                {resume.pendingPlan.steps.length > 0 && (
                  <Button
                    size="sm"
                    disabled={rejectPlan.isPending}
                    loading={approvePlan.isPending}
                    onClick={() =>
                      approvePlan.mutate(resume.id, {
                        onSuccess: () => showSuccess("已更新这份简历，可撤回本次定制"),
                        onError: () => showError("无法应用建议，请重试。"),
                      })
                    }
                  >
                    应用到简历
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={approvePlan.isPending}
                  loading={rejectPlan.isPending}
                  onClick={() =>
                    rejectPlan.mutate(resume.id, {
                      onError: () => showError("无法关闭建议，请重试。"),
                    })
                  }
                >
                  {resume.pendingPlan.steps.length ? "放弃建议" : "关闭"}
                </Button>
              </div>
            </div>
          )}

          {resume.lastCheckpoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3 text-xs">
              <span className="min-w-0 wrap-anywhere text-muted">
                最近定制：{resume.lastCheckpoint.summary}
              </span>
              <ConfirmPill
                triggerLabel="撤回本次定制"
                title="恢复到上次定制前？"
                description="定制后手动改过的内容也会被覆盖。"
                confirmLabel="确认撤回"
                loading={rollback.isPending}
                onConfirm={() =>
                  rollback.mutate(resume.id, {
                    onSuccess: () => showSuccess("已恢复定制前的简历"),
                    onError: () => showError("撤回失败，请重试。"),
                  })
                }
              />
            </div>
          )}

          {/* 经历列表 */}
          {resume.items.length === 0 ? (
            <div className="grid gap-3 py-8 text-center">
              <p className="text-sm font-medium text-ink">这份简历还没有经历</p>
              <p className="text-xs leading-relaxed text-muted">
                在事实库添加经历后，点「同步经历」选择这份简历。
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <SyncDialog />
                <Button asChild>
                  <Link to="/facts">前往事实库</Link>
                </Button>
              </div>
            </div>
          ) : (
            <ResumeItems items={resume.items} patchItems={patchItems} />
          )}
        </section>

        {/* 右栏：实时 A4 纸面预览 */}
        <PaperPreview visible={view === "preview"}>
          <ModernCnResume resume={resume} />
        </PaperPreview>
      </div>
    </div>
  );
}

function PaperPreview({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  const [zoomed, setZoomed] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = frame.current;
    const widthProbe = measure.current;
    if (!el || !widthProbe) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0)
        el.style.setProperty("--paper-scale", String(Math.min(1, entry.contentRect.width / 794)));
    });
    // 只监听可用宽度，避免纸面缩放改变容器高度后再次触发观察器。
    observer.observe(widthProbe);
    return () => observer.disconnect();
  }, []);
  return (
    <section
      ref={frame}
      aria-label="A4 实时预览"
      className={cn("min-w-0 pb-8", !visible && "max-xl:hidden")}
    >
      <div aria-hidden="true" ref={measure} className="h-0 w-full" />
      <div className="mb-2 flex justify-end xl:hidden">
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={zoomed}
          onClick={() => setZoomed((value) => !value)}
        >
          {zoomed ? "适合窗口" : "原始大小"}
        </Button>
      </div>
      <div className={cn("overflow-x-auto pb-7", zoomed && "max-xl:[--paper-scale:1]")}>
        <div className="mx-auto w-[794px] [zoom:var(--paper-scale,1)]">{children}</div>
      </div>
    </section>
  );
}
