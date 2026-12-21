import { BriefcaseBusiness, Files, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
import { Dialog } from "../../components/ui/dialog.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { showError, showSuccess } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { useJobWorkspaces } from "../jobs/jobs-api.ts";
import { SyncDialog } from "./sync-dialog.tsx";
import { useResumeMutations, useResumes } from "./resumes-api.ts";

export function ResumesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const resumesQuery = useResumes();
  const jobsQuery = useJobWorkspaces();
  const { create, remove } = useResumeMutations();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [jobId, setJobId] = useState<string>(params.get("jobId") ?? "");

  useEffect(() => {
    const incomingJobId = params.get("jobId");
    if (!incomingJobId) return;
    const job = jobsQuery.data?.find((item) => item.id === incomingJobId);
    setJobId(incomingJobId);
    setTitle(job ? `${job.name} · 定制简历` : "岗位定制简历");
    setDialogOpen(true);
    const next = new URLSearchParams(params);
    next.delete("jobId");
    setParams(next, { replace: true });
  }, [params, setParams, jobsQuery.data]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    try {
      const created = await create.mutateAsync({
        title: title.trim(),
        jobId: jobId || null,
      });
      setDialogOpen(false);
      setTitle("");
      setJobId("");
      void navigate(`/resumes/${encodeURIComponent(created.id)}`);
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "创建简历失败");
    }
  }

  const list = resumesQuery.data ?? [];

  return (
    <Page
      title="简历"
      action={
        <div className="flex flex-wrap gap-2">
          {list.length > 0 && <SyncDialog />}
          <Button onClick={() => setDialogOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            新建简历
          </Button>
        </div>
      }
    >
      <div className="pt-5">
        {resumesQuery.isPending ? (
          <Skeleton className="h-56 w-full rounded-panel" />
        ) : list.length === 0 ? (
          <div className="mt-empty-offset">
            <EmptyState
              icon={Files}
              heading="还没有简历"
              description={<p>从事实库选用经历，针对不同岗位分别编排。</p>}
              action={
                <Button onClick={() => setDialogOpen(true)}>
                  <Plus aria-hidden="true" className="size-4" />
                  新建简历
                </Button>
              }
            />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((resume) => {
              const selectedCount = resume.items.filter((item) => item.selected).length;
              return (
                <div
                  key={resume.id}
                  className="flex flex-col justify-between gap-4 rounded-panel border border-edge bg-panel p-4 transition-colors hover:border-control-edge"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/resumes/${encodeURIComponent(resume.id)}`}
                        className="truncate text-base font-semibold text-ink hover:text-brand-text"
                      >
                        {resume.title}
                      </Link>
                      <span className="shrink-0 rounded-label bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
                        {resume.density === "compact" ? "紧凑版" : "标准版"}
                      </span>
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-muted">
                      <BriefcaseBusiness className="size-3.5 shrink-0" />
                      <span className="truncate">{resume.jobName ?? "通用简历"}</span>
                    </p>
                    <p className="text-xs text-muted">
                      已选 {selectedCount} / {resume.items.length} 条素材
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-edge pt-3">
                    <Button asChild size="sm" variant="secondary">
                      <Link to={`/resumes/${encodeURIComponent(resume.id)}`}>打开工作室</Link>
                    </Button>
                    <ConfirmPill
                      triggerLabel="删除"
                      title={`删除简历「${resume.title}」？`}
                      description="只删除这份简历，事实库里的记录保持不变。"
                      confirmLabel="确认删除"
                      onConfirm={async () => {
                        await remove.mutateAsync(resume.id);
                        showSuccess("已删除简历");
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="新建简历"
        description={
          jobId
            ? "从事实库载入已确认的经历。项目先放入候选，可自行勾选或让 AI 按岗位选材。"
            : "从事实库载入已确认的经历，关联岗位后可以按要求选用项目。"
        }
      >
        <form onSubmit={(event) => void handleCreate(event)} className="grid gap-4">
          <Field label="简历标题">
            {(props) => (
              <Input
                {...props}
                required
                placeholder="给这个投递版本取个名称"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          <Field label="关联目标岗位（可选）">
            {(props) => (
              <select
                {...props}
                value={jobId}
                onChange={(event) => setJobId(event.target.value)}
                className="ui-control"
              >
                <option value="">通用简历（不绑定岗位）</option>
                {(jobsQuery.data ?? []).map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.name}
                    {job.company ? ` · ${job.company}` : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="ui-dialog-footer">
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!title.trim()} loading={create.isPending}>
              创建并进入工作室
            </Button>
          </div>
        </form>
      </Dialog>
    </Page>
  );
}
