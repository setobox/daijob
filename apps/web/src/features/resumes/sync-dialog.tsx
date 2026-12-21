import { ResumeSyncPreviewSchema } from "@daijob/core/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Dialog } from "../../components/ui/dialog.tsx";
import { showSuccess } from "../../components/ui/toast.tsx";
import { apiRequest, ApiRequestError, jsonRequest } from "../../lib/api-request.ts";

export function SyncDialog() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const preview = useQuery({
    queryKey: ["resume-sync"],
    queryFn: ({ signal }) => apiRequest("/resume-sync", ResumeSyncPreviewSchema, { signal }),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const apply = useMutation({
    mutationFn: (token: string) =>
      apiRequest(
        "/resume-sync",
        z.object({ count: z.number() }),
        jsonRequest("POST", { token, ids }),
      ),
    onSuccess: async ({ count }) => {
      await client.invalidateQueries({ queryKey: ["resumes"] });
      setOpen(false);
      showSuccess(`已更新 ${count} 份简历`);
    },
  });
  function refresh() {
    setIds([]);
    apply.reset();
    void preview.refetch();
  }
  const versions = preview.data?.versions ?? [];
  const changed = versions.filter((version) => version.changes.length);
  const blocked = versions.filter((version) => version.pending);
  const protectedCount = versions.reduce((total, version) => total + version.protectedCount, 0);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (apply.isPending) return;
        setOpen(next);
        setIds([]);
        apply.reset();
      }}
      trigger={
        <Button variant="secondary">
          <RefreshCw className="size-4" aria-hidden="true" />
          同步经历
        </Button>
      }
      title="从事实库同步经历"
      description="只更新选中的简历。新同步的经历默认不选入正文，原有顺序和选择不变。"
      footer={
        <>
          <Button variant="ghost" disabled={apply.isPending} onClick={() => setOpen(false)}>
            取消
          </Button>
          <Button
            disabled={!ids.length || preview.isFetching || preview.isError || apply.isError}
            loading={apply.isPending}
            onClick={() => {
              if (preview.data) apply.mutate(preview.data.token);
            }}
          >
            {ids.length ? `同步 ${ids.length} 份` : "确认同步"}
          </Button>
        </>
      }
    >
      {preview.isFetching || preview.isPending ? (
        <p role="status" className="py-4 text-sm text-muted">
          正在对照事实库…
        </p>
      ) : preview.isError ? (
        <p role="alert" className="text-sm text-danger">
          无法读取事实库经历。
          <Button variant="ghost" onClick={refresh}>
            重试
          </Button>
        </p>
      ) : (
        <div className="space-y-3 text-sm">
          {changed.length === 0 && <p className="py-2">没有可同步的变化。</p>}
          <div className="max-h-[42dvh] divide-y divide-edge overflow-y-auto border-y border-edge empty:hidden">
            {changed.map(({ id, title, changes }) => {
              const additions = changes.filter((change) => change.before === null).length;
              return (
                <div key={id} className="py-3">
                  <label className="flex cursor-pointer items-start gap-3">
                    <Checkbox
                      className="mt-0.5 shrink-0"
                      checked={ids.includes(id)}
                      disabled={apply.isPending}
                      onCheckedChange={(checked) =>
                        setIds((previous) =>
                          checked === true
                            ? [...previous, id]
                            : previous.filter((value) => value !== id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{title}</span>
                  </label>
                  <details className="group mt-1 pl-7 text-xs">
                    <summary className="cursor-pointer py-1 text-brand-text">
                      {[
                        changes.length > additions && `更新 ${changes.length - additions} 条`,
                        additions > 0 && `新增 ${additions} 条`,
                      ]
                        .filter(Boolean)
                        .join("，")}{" "}
                      · <span className="group-open:hidden">查看明细</span>
                      <span className="hidden group-open:inline">收起明细</span>
                    </summary>
                    {changes.map(({ before, after }, index) => (
                      <div
                        key={index}
                        className="mt-2 space-y-1 border-l-2 border-edge pl-3 leading-relaxed whitespace-pre-line wrap-anywhere"
                      >
                        {before && <p className="text-muted">原有 · {before}</p>}
                        <p>
                          {before === null ? "新增" : "更新"} · {after}
                        </p>
                      </div>
                    ))}
                  </details>
                </div>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-muted">
            已锁定、单独改写或已归档的条目保持原样。
            {protectedCount > 0 && `共跳过 ${protectedCount} 条已锁定或改写的经历。`}
            已导出的文件需重新生成。
          </p>
          {blocked.length > 0 && (
            <p className="text-xs text-muted wrap-anywhere">
              请先应用或放弃「{blocked.map((v) => v.title).join("」「")}
              」的定制建议，再同步这些简历。
            </p>
          )}
          {apply.isError && (
            <p role="alert" className="text-danger">
              {apply.error instanceof ApiRequestError
                ? apply.error.message
                : "未能确认同步结果，请重新查看差异。"}
              <Button variant="ghost" onClick={refresh}>
                重新查看
              </Button>
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
