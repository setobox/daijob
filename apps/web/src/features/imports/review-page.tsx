import type { ImportReviewView, ImportSubmissionSchema } from "@daijob/core/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { z } from "zod";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { showSuccess } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { libraryKey, readLibrary, searchKey } from "../facts/facts-api.ts";
import { readImport, refreshReview, retryImport, submitImport } from "./import-api.ts";
import { ImportProgressSteps, ModelOptions } from "./import-progress.tsx";
import { ManualImportForm } from "./manual-import.tsx";
import { ReviewWorkspace } from "./review-workspace.tsx";

export function ImportReviewPage({ onSubmitted }: { onSubmitted: (id: string) => void }) {
  const { id = "" } = useParams();
  return <ImportReview key={id} id={id} onSubmitted={onSubmitted} />;
}

function ImportReview({ id, onSubmitted }: { id: string; onSubmitted: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const key = ["resume-import", id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readImport(id, signal),
    retry: false,
    refetchInterval: ({ state }) => (state.data?.progress.status === "running" ? 800 : false),
  });
  const library = useQuery({
    queryKey: libraryKey,
    queryFn: ({ signal }) => readLibrary(signal),
    retry: false,
  });
  const view = query.data;
  const progress = view?.progress;

  function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError("");
    void operation(controller.signal)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof ApiRequestError ? cause.message : "本地服务暂不可用，请重试。");
      })
      .finally(() => {
        request.current = null;
        setSaving(false);
      });
  }

  function save(input: z.infer<typeof ImportSubmissionSchema>) {
    run(async (signal) => {
      const { factIds } = await submitImport(id, input, signal);
      await Promise.all([
        client.invalidateQueries({ queryKey: libraryKey }),
        client.invalidateQueries({ queryKey: searchKey }),
        client.invalidateQueries({ queryKey: key }),
      ]);
      showSuccess(factIds.length ? `已入库 ${factIds.length} 条事实` : "已完成本批核对");
      onSubmitted(id);
      void navigate("/facts", { state: { imported: factIds } });
    });
  }

  if (query.isError || library.isError)
    return (
      <Page title="核对导入事实">
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-panel bg-danger-soft p-4 text-danger"
        >
          {query.error instanceof ApiRequestError ? query.error.message : "暂时无法读取导入内容"}
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
              void library.refetch();
            }}
          >
            重试
          </Button>
          <Button variant="ghost" asChild>
            <Link to="/facts">返回事实库</Link>
          </Button>
        </div>
      </Page>
    );
  const catalog = library.data;
  if (!view || !catalog)
    return (
      <Page title="核对导入事实">
        <Skeleton className="h-48 w-full" />
      </Page>
    );
  if (view.submitted)
    return (
      <Page
        title="核对导入事实"
        action={
          <Button asChild>
            <Link to="/facts">返回事实库</Link>
          </Button>
        }
      >
        <p className="rounded-panel border border-edge bg-panel p-4 text-muted">
          这批事实已完成核对。
        </p>
      </Page>
    );
  const showManual = params.get("manual") === "1" || view.manual;
  const canOrganize =
    view.documents.some((source) => !!source.text || source.attachment === "image") &&
    (!view.suggestions.length || view.manual) &&
    progress?.status !== "running";
  const isModelIssue =
    progress?.status === "failed" &&
    ["PROVIDER_REQUIRED", "VISION_REQUIRED"].includes(progress.error.code);
  const onManualAdded = (next: ImportReviewView) => {
    client.setQueryData(key, next);
    if (view.suggestions.length) showSuccess("已更新核对列表，请核对本批事实");
  };
  return (
    <ReviewWorkspace
      key={view.revision ?? "materials"}
      library={catalog}
      view={view}
      save={save}
      error={error}
      isSaving={saving}
      onRefresh={
        view.revision === null
          ? undefined
          : () =>
              run(async (signal) => {
                client.setQueryData(key, await refreshReview(id, signal));
                showSuccess("已更新重复建议，请重新核对");
              })
      }
      notice={
        progress?.status === "running" ? (
          <ImportProgressSteps value={progress} />
        ) : !view.suggestions.length && !showManual ? (
          <div className="grid gap-3 rounded-panel border border-edge bg-panel p-4">
            <p className="font-semibold">
              {progress?.status === "failed"
                ? "识别未完成"
                : progress?.status === "cancelled"
                  ? "已取消导入"
                  : "没有识别到可入库的事实"}
            </p>
            {progress?.status === "failed" && (
              <p className="text-muted">{progress.error.message}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {isModelIssue && canOrganize ? (
                <ModelOptions id={id} />
              ) : (
                canOrganize && <Button onClick={() => setParams({ manual: "1" })}>手动整理</Button>
              )}
              {view.canRetry && (
                <Button
                  variant="secondary"
                  loading={saving}
                  onClick={() =>
                    run(async (signal) => {
                      await retryImport(id, signal);
                      client.setQueryData<ImportReviewView>(key, {
                        ...view,
                        progress: { status: "running", stage: "parse" },
                      });
                      void query.refetch();
                    })
                  }
                >
                  重新识别
                </Button>
              )}
            </div>
          </div>
        ) : null
      }
      manual={
        showManual && canOrganize
          ? (source) => (
              <ManualImportForm
                id={id}
                view={view}
                source={source}
                library={catalog}
                onAdded={onManualAdded}
              />
            )
          : undefined
      }
    />
  );
}
