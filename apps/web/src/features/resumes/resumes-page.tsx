import { Files, Plus } from "lucide-react";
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
    if (!incomingJobId || jobsQuery.isPending) return;
    const job = jobsQuery.data?.find((item) => item.id === incomingJobId);
    setJobId(job ? incomingJobId : "");
    setTitle(job ? `${job.name} · 简历` : "");
    setDialogOpen(true);
    const next = new URLSearchParams(params);
    next.delete("jobId");
    setParams(next, { replace: true });
  }, [params, setParams, jobsQuery.data, jobsQuery.isPending]);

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
        list.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <SyncDialog />
            <Button onClick={() => setDialogOpen(true)}>
              <Plus aria-hidden="true" className="size-4" />
              新建简历
            </Button>
          </div>
        )
      }
    >
      <div className="pt-5">
        {resumesQuery.isPending ? (
          <Skeleton className="h-56 w-full rounded-panel" />
        ) : resumesQuery.isError ? (
          <div role="alert" className="flex items-center gap-3 py-4">
            无法读取简历列表。
            <Button variant="secondary" size="sm" onClick={() => void resumesQuery.refetch()}>
              重试
            </Button>
          </div>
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
          <div className="divide-y divide-edge">
            {list.map((resume) => {
              const selectedCount = resume.items.filter((item) => item.selected).length;
              return (
                <div
                  key={resume.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <Link
                      to={`/resumes/${encodeURIComponent(resume.id)}`}
                      className="text-base font-semibold wrap-anywhere text-ink hover:text-brand-text hover:underline"
                    >
                      {resume.title}
                    </Link>
                    <p className="text-xs text-muted wrap-anywhere">
                      {resume.jobName ?? "通用简历"} · 已选 {selectedCount} / {resume.items.length}{" "}
                      条 · {resume.density === "compact" ? "紧凑" : "标准"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button asChild size="sm" variant="secondary">
                      <Link to={`/resumes/${encodeURIComponent(resume.id)}`}>编辑简历</Link>
                    </Button>
                    <ConfirmPill
                      className="border-transparent bg-transparent text-muted"
                      triggerLabel="删除"
                      title={`删除简历「${resume.title}」？`}
                      description="只删除这份简历，事实库里的记录保持不变。"
                      confirmLabel="确认删除"
                      onConfirm={() =>
                        remove.mutate(resume.id, {
                          onSuccess: () => showSuccess("简历已删除"),
                          onError: () => showError("删除失败，请重新查看简历列表。"),
                        })
                      }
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
            ? "自己勾选项目，或让 AI 按岗位推荐。改写这份简历不会改动事实库。"
            : "新简历会载入事实库中已确认的经历。改写这份简历不会改动事实库。"
        }
      >
        <form onSubmit={(event) => void handleCreate(event)} className="grid gap-4">
          <Field label="简历标题">
            {(props) => (
              <Input
                {...props}
                required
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
                <option value="">通用简历</option>
                {(jobsQuery.data ?? []).map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.name}
                    {job.company ? ` · ${job.company}` : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {jobsQuery.isError && (
            <p role="alert">
              无法读取岗位列表。
              <Button size="sm" variant="secondary" onClick={() => void jobsQuery.refetch()}>
                重试
              </Button>
            </p>
          )}
          <div className="ui-dialog-footer">
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!title.trim()} loading={create.isPending}>
              创建并编辑
            </Button>
          </div>
        </form>
      </Dialog>
    </Page>
  );
}
