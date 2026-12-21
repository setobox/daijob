import {
  JOB_STATUS_META,
  JobStatusSchema,
  type JobStatus,
  type WebJobView,
} from "@daijob/core/schema";
import { BriefcaseBusiness, FileText, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
import { Dialog } from "../../components/ui/dialog.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { showError, showSuccess } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { cn } from "../../lib/class-name.ts";
import { JobEvidencePanel } from "./job-evidence-panel.tsx";
import { useJobEvidence, useJobMutations, useJobWorkspaces } from "./jobs-api.ts";

const statuses: JobStatus[] = ["draft", "applied", "interviewing", "offer", "closed"];
const statusStyles: Record<JobStatus, string> = {
  draft: "bg-subtle text-muted",
  applied: "bg-brand-soft text-brand-text",
  interviewing: "bg-warning-soft text-warning",
  offer: "bg-success-soft text-success",
  closed: "bg-subtle text-muted line-through",
};

export function JobsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const jobsQuery = useJobWorkspaces();
  const { create, update, archive, parseJd } = useJobMutations();

  const [statusFilter, setStatusFilter] = useState<JobStatus | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("id"));
  const [tab, setTab] = useState<"evidence" | "jd">("evidence");
  const [dialogOpen, setDialogOpen] = useState(params.get("new") === "1");

  const [newName, setNewName] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newJd, setNewJd] = useState("");

  useEffect(() => {
    if (params.get("new") === "1") {
      setDialogOpen(true);
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  const allJobs = jobsQuery.data ?? [];
  const filteredJobs =
    statusFilter === "all" ? allJobs : allJobs.filter((job) => job.status === statusFilter);
  const activeJob: WebJobView | undefined =
    filteredJobs.find((job) => job.id === selectedId) ?? filteredJobs[0];

  const evidenceQuery = useJobEvidence(activeJob?.id);

  async function handleCreateJob(event: React.FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;
    try {
      const created = await create.mutateAsync({
        name: newName.trim(),
        company: newCompany.trim(),
        jdText: newJd.trim(),
      });
      setSelectedId(created.id);
      setDialogOpen(false);
      setNewName("");
      setNewCompany("");
      setNewJd("");
      if (created.jdText.trim()) {
        await parseJd.mutateAsync(created.id);
      }
      showSuccess(`已添加岗位「${created.name}」`);
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "创建岗位失败");
    }
  }

  return (
    <Page
      title="岗位"
      action={
        <Button onClick={() => setDialogOpen(true)}>
          <Plus aria-hidden="true" className="size-4" />
          添加岗位
        </Button>
      }
    >
      <div className="pt-4">
        {jobsQuery.isPending ? (
          <Skeleton className="h-64 w-full rounded-panel" />
        ) : allJobs.length === 0 ? (
          <div className="mt-empty-offset">
            <EmptyState
              icon={BriefcaseBusiness}
              heading="还没有保存的岗位"
              description={<p>粘贴岗位描述，查看每条要求对应的经历，再选择要写进简历的内容。</p>}
              action={
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus aria-hidden="true" className="size-4" />
                  添加岗位
                </Button>
              }
            />
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
            {/* 左栏：状态筛选与岗位列表 */}
            <aside className="grid content-start gap-3">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className={cn(
                    "rounded-label px-2 py-1 text-xs font-medium transition-colors",
                    statusFilter === "all"
                      ? "bg-brand-soft text-brand-text"
                      : "text-muted hover:bg-subtle hover:text-ink",
                  )}
                >
                  全部 {allJobs.length}
                </button>
                {statuses.map((st) => {
                  const count = allJobs.filter((item) => item.status === st).length;
                  if (count === 0 && statusFilter !== st) return null;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={cn(
                        "rounded-label px-2 py-1 text-xs font-medium transition-colors",
                        statusFilter === st
                          ? "bg-brand-soft text-brand-text"
                          : "text-muted hover:bg-subtle hover:text-ink",
                      )}
                    >
                      {JOB_STATUS_META[st].label} {count}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-1.5">
                {filteredJobs.map((job) => {
                  const isActive = job.id === activeJob?.id;
                  return (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => setSelectedId(job.id)}
                      className={cn(
                        "grid gap-1 rounded-panel border px-3.5 py-3 text-left transition-colors",
                        isActive
                          ? "border-brand bg-panel"
                          : "border-edge bg-panel/70 hover:bg-panel",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-ink">{job.name}</span>
                        <span
                          className={cn(
                            "shrink-0 rounded-label px-1.5 py-0.5 text-[11px] font-medium",
                            statusStyles[job.status],
                          )}
                        >
                          {JOB_STATUS_META[job.status].label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted">
                        <span className="truncate">{job.company || "未填公司"}</span>
                        <span className="shrink-0">{job.requirements.length} 条要求</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* 右栏：单岗位详情 */}
            {activeJob && (
              <section className="grid content-start gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-panel border border-edge bg-panel p-4">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-lg font-semibold text-ink">{activeJob.name}</h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span>{activeJob.company || "未填写公司"}</span>
                      <span>·</span>
                      <select
                        aria-label="投递状态"
                        value={activeJob.status}
                        onChange={(event) =>
                          void update.mutateAsync({
                            id: activeJob.id,
                            status: JobStatusSchema.parse(event.target.value),
                          })
                        }
                        className="rounded-label border border-edge bg-subtle px-2 py-0.5 text-xs font-medium text-ink"
                      >
                        {statuses.map((st) => (
                          <option key={st} value={st}>
                            {JOB_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      onClick={() =>
                        void navigate(`/resumes?jobId=${encodeURIComponent(activeJob.id)}`)
                      }
                    >
                      <FileText className="size-4" />
                      定制这份简历
                    </Button>
                    <ConfirmPill
                      triggerLabel="归档"
                      title={`归档岗位「${activeJob.name}」？`}
                      description="归档后将从列表隐藏，不影响已创建的事实库与简历。"
                      confirmLabel="确认归档"
                      onConfirm={async () => {
                        await archive.mutateAsync(activeJob.id);
                        showSuccess("已归档该岗位");
                      }}
                    />
                  </div>
                </div>

                <SegmentedControl
                  label="岗位视图"
                  value={tab}
                  onValueChange={setTab}
                  options={[
                    { value: "evidence", label: "要求与证据" },
                    { value: "jd", label: "JD 原文与备注" },
                  ]}
                />

                {tab === "evidence" ? (
                  <JobEvidencePanel job={activeJob} evidence={evidenceQuery.data} />
                ) : (
                  <JobJdEditor key={`${activeJob.id}-${activeJob.revision}`} job={activeJob} />
                )}
              </section>
            )}
          </div>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="添加目标岗位"
        description="填写岗位名称，粘贴岗位描述（JD）。保存后会自动拆解要求，对照事实库查找相关经历。"
        width="wide"
      >
        <form onSubmit={(event) => void handleCreateJob(event)} className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="岗位名称">
              {(props) => (
                <Input
                  {...props}
                  required
                  placeholder="填写招聘信息中的职位名称"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
              )}
            </Field>
            <Field label="公司（可选）">
              {(props) => (
                <Input
                  {...props}
                  placeholder="填写公司名称"
                  value={newCompany}
                  onChange={(event) => setNewCompany(event.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="岗位描述 JD（可选，支持直接粘贴文本）">
            {(props) => (
              <Textarea
                {...props}
                rows={7}
                placeholder="粘贴岗位职责、任职要求和加分项…"
                value={newJd}
                onChange={(event) => setNewJd(event.target.value)}
              />
            )}
          </Field>
          <div className="ui-dialog-footer">
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!newName.trim()} loading={create.isPending}>
              保存并拆解要求
            </Button>
          </div>
        </form>
      </Dialog>
    </Page>
  );
}

function JobJdEditor({ job }: { job: WebJobView }) {
  const { update, parseJd } = useJobMutations();
  const [company, setCompany] = useState(job.company);
  const [jdText, setJdText] = useState(job.jdText);
  const [notes, setNotes] = useState(job.notes);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    try {
      await update.mutateAsync({ id: job.id, company, jdText, notes });
      showSuccess("已保存 JD 与备注");
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "保存失败");
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSave(event)}
      className="grid gap-4 rounded-panel border border-edge bg-panel p-4"
    >
      <Field label="公司名称">
        {(props) => (
          <Input {...props} value={company} onChange={(event) => setCompany(event.target.value)} />
        )}
      </Field>
      <Field label="JD 原文">
        {(props) => (
          <Textarea
            {...props}
            rows={10}
            value={jdText}
            onChange={(event) => setJdText(event.target.value)}
          />
        )}
      </Field>
      <Field label="投递与面试备注">
        {(props) => (
          <Textarea
            {...props}
            rows={3}
            placeholder="记录内推人、薪资范围、面试官关注点等…"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={update.isPending}>
          保存修改
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!jdText.trim()}
          loading={parseJd.isPending}
          onClick={() => {
            void update
              .mutateAsync({ id: job.id, company, jdText, notes })
              .then(() => parseJd.mutateAsync(job.id))
              .then(() => showSuccess("已重新拆解岗位要求"))
              .catch((cause: unknown) =>
                showError(
                  cause instanceof ApiRequestError ? cause.message : "无法重新拆解，请重试",
                ),
              );
          }}
        >
          保存并重新拆解
        </Button>
      </div>
    </form>
  );
}
