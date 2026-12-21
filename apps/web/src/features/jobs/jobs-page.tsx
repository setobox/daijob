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
const parseNotice = "拆解时会把岗位描述发给已连接的模型。未连接时，在本机按原文拆解。";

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
      setStatusFilter("all");
      setTab("evidence");
      setSelectedId(created.id);
      setDialogOpen(false);
      setNewName("");
      setNewCompany("");
      setNewJd("");
      if (created.jdText.trim()) {
        try {
          await parseJd.mutateAsync(created.id);
        } catch {
          showError("岗位已保存，未能拆解要求。请在「要求对照」里重试。");
          return;
        }
      }
      showSuccess(`已添加岗位「${created.name}」`);
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "岗位未保存，请重试。");
    }
  }

  return (
    <Page
      title="岗位"
      action={
        allJobs.length > 0 && (
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            添加岗位
          </Button>
        )
      }
    >
      <div className="pt-4">
        {jobsQuery.isPending ? (
          <Skeleton className="h-64 w-full rounded-panel" />
        ) : jobsQuery.isError ? (
          <div role="alert" className="flex items-center gap-3 py-4">
            无法读取岗位列表。
            <Button variant="secondary" size="sm" onClick={() => void jobsQuery.refetch()}>
              重试
            </Button>
          </div>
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
          <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
            {/* 左栏：状态筛选与岗位列表 */}
            <aside
              className={cn(
                "grid min-w-0 content-start gap-3 lg:border-r lg:border-edge lg:pr-5",
                allJobs.length === 1 && statusFilter === "all" && "max-lg:hidden",
              )}
            >
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  aria-pressed={statusFilter === "all"}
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
                      aria-pressed={statusFilter === st}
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

              {filteredJobs.length > 0 ? (
                <select
                  className="ui-control lg:hidden"
                  aria-label="切换岗位"
                  value={activeJob?.id}
                  onChange={(event) => setSelectedId(event.target.value)}
                >
                  {filteredJobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.name}
                      {job.company && ` · ${job.company}`}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="py-3 text-sm text-muted">没有这个状态的岗位。</p>
              )}
              <div className="hidden min-w-0 gap-1 lg:grid">
                {filteredJobs.map((job) => {
                  const isActive = job.id === activeJob?.id;
                  return (
                    <button
                      key={job.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setSelectedId(job.id)}
                      className={cn(
                        "grid min-w-0 gap-1 rounded-control px-3 py-3 text-left transition-colors",
                        isActive ? "bg-brand-soft text-brand-text" : "hover:bg-subtle",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-semibold">{job.name}</span>
                        <span className="shrink-0 text-xs text-muted">
                          {JOB_STATUS_META[job.status].label}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted">
                        <span className="truncate">{job.company}</span>
                        <span className="shrink-0">{job.requirements.length} 条要求</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* 右栏：单岗位详情 */}
            {activeJob && (
              <section className="group/job grid min-w-0 content-start gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-lg font-semibold wrap-anywhere text-ink">
                      {activeJob.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      {activeJob.company && (
                        <span className="wrap-anywhere">{activeJob.company}</span>
                      )}
                      <select
                        aria-label="投递状态"
                        value={activeJob.status}
                        onChange={(event) =>
                          update.mutate(
                            {
                              id: activeJob.id,
                              status: JobStatusSchema.parse(event.target.value),
                            },
                            { onError: () => showError("投递状态未保存，请重试。") },
                          )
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
                      variant={tab === "jd" ? "secondary" : "primary"}
                      className="group-has-[[data-followup-open]]/job:border-edge group-has-[[data-followup-open]]/job:bg-panel group-has-[[data-followup-open]]/job:text-ink"
                      onClick={() =>
                        void navigate(`/resumes?jobId=${encodeURIComponent(activeJob.id)}`)
                      }
                    >
                      <FileText className="size-4" />
                      为此岗位新建简历
                    </Button>
                    <ConfirmPill
                      triggerLabel="归档"
                      title={`归档岗位「${activeJob.name}」？`}
                      description="归档后，岗位会从列表隐藏。事实库和已有简历保持不变。"
                      confirmLabel="确认归档"
                      onConfirm={() =>
                        archive.mutate(activeJob.id, {
                          onSuccess: () => showSuccess("岗位已归档"),
                          onError: () => showError("岗位未归档，请重试。"),
                        })
                      }
                    />
                  </div>
                </div>

                <SegmentedControl
                  label="岗位视图"
                  className="justify-self-start"
                  value={tab}
                  onValueChange={setTab}
                  options={[
                    { value: "evidence", label: "要求对照" },
                    { value: "jd", label: "JD 原文与备注" },
                  ]}
                />

                {tab === "evidence" ? (
                  evidenceQuery.isError ? (
                    <div role="alert" className="flex items-center gap-3">
                      无法读取要求对照。
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void evidenceQuery.refetch()}
                      >
                        重试
                      </Button>
                    </div>
                  ) : evidenceQuery.data ? (
                    <JobEvidencePanel
                      key={activeJob.id}
                      job={activeJob}
                      evidence={evidenceQuery.data}
                    />
                  ) : (
                    <Skeleton className="h-32 w-full" />
                  )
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
        title="添加岗位"
        description={parseNotice}
        width="wide"
      >
        <form onSubmit={(event) => void handleCreateJob(event)} className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="岗位名称">
              {(props) => (
                <Input
                  {...props}
                  required
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
              )}
            </Field>
            <Field label="公司（可选）">
              {(props) => (
                <Input
                  {...props}
                  value={newCompany}
                  onChange={(event) => setNewCompany(event.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="岗位描述（JD，可选）">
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
              {newJd.trim() ? "保存并拆解要求" : "保存岗位"}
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
      showError(cause instanceof ApiRequestError ? cause.message : "修改未保存，请重试。");
    }
  }

  return (
    <form onSubmit={(event) => void handleSave(event)} className="grid gap-4">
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
            placeholder="内推人、薪资范围、面试反馈"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        )}
      </Field>
      <p className="text-xs text-muted">{parseNotice}重新拆解会替换当前要求清单。</p>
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
