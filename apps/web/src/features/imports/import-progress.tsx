import { importStages, type ImportProgress } from "@daijob/core/schema";
import { AlertCircle, ArrowRight, Check, CircleDashed, LoaderCircle } from "lucide-react";
import { Link } from "react-router";
import { Button } from "../../components/ui/button.tsx";
import { reviewPath } from "./import-api.ts";

const stages = {
  parse: { label: "解析文件", detail: "正在读取原文并保存来源" },
  recognize: { label: "识别内容", detail: "正在识别原文中的经历与技能" },
  generate: { label: "生成事实", detail: "正在整理候选事实和来源引用" },
  deduplicate: { label: "去重合并", detail: "正在对照事实库，找出可能重复的条目" },
};

function formatDuration(milliseconds: number) {
  return milliseconds < 100 ? "少于 0.1 秒" : `${(milliseconds / 1000).toFixed(1)} 秒`;
}

export function ImportProgressSteps({
  value,
}: {
  value: Extract<ImportProgress, { status: "running" | "ready" }>;
}) {
  const current =
    value.status === "ready" ? importStages.length : importStages.indexOf(value.stage);
  return (
    <ol aria-label="导入进度">
      {importStages.map((stage, index) => {
        const isCurrent = index === current;
        const isComplete = index < current;
        const elapsed = value.elapsedMs?.[stage];
        const detail = value.status === "running" ? (value.detail ?? stages[stage].detail) : "";
        return (
          <li
            key={stage}
            aria-current={isCurrent ? "step" : undefined}
            className="group relative grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 pb-4 last:pb-0"
          >
            <span
              aria-hidden
              className="absolute top-5 bottom-0 left-2.5 w-px bg-edge group-last:hidden"
            />
            {isComplete ? (
              <Check aria-label="已完成" className="z-[1] size-5 bg-panel p-0.5 text-success" />
            ) : isCurrent ? (
              <LoaderCircle
                aria-label="进行中"
                className="z-[1] size-5 bg-panel p-0.5 text-brand-text motion-safe:animate-spin"
              />
            ) : (
              <CircleDashed aria-label="等待" className="z-[1] size-5 bg-panel p-0.5 text-muted" />
            )}
            <div>
              <p
                className={
                  isCurrent
                    ? "font-semibold text-brand-text"
                    : isComplete
                      ? "font-medium"
                      : "text-muted"
                }
              >
                {stages[stage].label}
              </p>
              {isCurrent && <p className="mt-1 text-xs text-muted">{detail}</p>}
            </div>
            {isComplete && elapsed !== undefined && (
              <span className="text-xs leading-5 text-muted tabular-nums">
                {formatDuration(elapsed)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ModelOptions({ id, close }: { id: string; close?: () => void }) {
  return (
    <>
      <Button asChild variant="secondary">
        <Link to={`/settings?import=${encodeURIComponent(id)}`} onClick={close}>
          配置模型
        </Link>
      </Button>
      <Button asChild>
        <Link to={`${reviewPath(id)}?manual=1`} onClick={close}>
          手动整理 <ArrowRight className="size-4" />
        </Link>
      </Button>
    </>
  );
}

export function isModelBlocked(progress: ImportProgress | undefined) {
  return (
    progress?.status === "failed" &&
    ["PROVIDER_REQUIRED", "VISION_REQUIRED"].includes(progress.error.code)
  );
}

export function ImportTaskStatus({ progress }: { progress: ImportProgress }) {
  const modelBlocked = isModelBlocked(progress);
  return (
    <div className="grid gap-4">
      {progress.status === "running" && (
        <>
          <p className="text-muted">可以关闭此窗口，识别会在后台继续。</p>
          <ImportProgressSteps value={progress} />
        </>
      )}
      {progress.status === "ready" && (
        <>
          <p className="font-medium text-success">
            {progress.count ? `识别出 ${progress.count} 条事实，去核对` : "没有识别到可入库的事实"}
          </p>
          <ImportProgressSteps value={progress} />
        </>
      )}
      {progress.status === "cancelled" && (
        <p role="status" className="text-muted">
          已取消导入
        </p>
      )}
      {progress.status === "failed" && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-panel bg-warning-soft p-4 text-warning"
        >
          <AlertCircle aria-hidden className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">
              {modelBlocked
                ? progress.error.code === "VISION_REQUIRED"
                  ? "需要支持图片的模型"
                  : "尚未配置模型"
                : "识别未完成"}
            </p>
            <p className="mt-1 text-sm">{progress.error.message}</p>
          </div>
        </div>
      )}
    </div>
  );
}
