import { ArrowRight, CircleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Tooltip } from "../../components/ui/tooltip.tsx";

const steps = [
  { title: "导入旧简历", description: "整理工作经历和技能。", label: "前往事实库", to: "/facts" },
  { title: "添加第一个岗位", description: "保存岗位描述和要求。", label: "前往岗位", to: "/jobs" },
  { title: "生成定制简历", description: "用相关经历定制简历。", label: "前往简历", to: "/resumes" },
];

export function WorkbenchPage({ warning }: { warning: ReactNode }) {
  return (
    <Page title="工作台">
      <div className="@container grid gap-4 pt-5">
        {warning}
        <ol aria-label="求职流程" role="list" className="grid gap-3 @2xl:grid-cols-3">
          {steps.map(({ title, description, label, to }, index) => (
            <li
              key={to}
              className="flex items-start gap-3 rounded-panel border border-edge bg-panel p-4"
            >
              <span
                aria-hidden="true"
                className="grid size-6 shrink-0 place-items-center rounded-label bg-subtle text-xs font-semibold text-muted"
              >
                {index + 1}
              </span>
              <div>
                <h2 className="text-base leading-6 font-semibold">{title}</h2>
                <p className="mt-1 text-sm text-muted">{description}</p>
                <Link
                  to={to}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-label font-medium text-brand-text hover:underline"
                >
                  {label}
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Page>
  );
}

export function ServiceWarning({
  isRetrying,
  onRetry,
  onDismiss,
}: {
  isRetrying: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 rounded-panel bg-warning-soft px-4 py-3 @2xl:grid-cols-[minmax(0,1fr)_auto_auto] @2xl:items-center">
      <div role="alert" className="col-start-1 row-start-1 flex items-start gap-3 text-warning">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold">本地服务未连接</p>
          <p className="mt-1 text-xs leading-relaxed wrap-anywhere">
            在仓库根目录运行{" "}
            <code className="break-words font-semibold">pnpm --filter @daijob/server... build</code>
            ， 再运行{" "}
            <code className="break-words font-semibold">pnpm --filter @daijob/web dev:api</code>。
          </p>
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="col-start-1 row-start-2 ml-8 justify-self-start @2xl:col-start-2 @2xl:row-start-1 @2xl:ml-0"
        disabled={isRetrying}
        onClick={onRetry}
      >
        {isRetrying ? "重试中" : "重试"}
      </Button>
      <Tooltip label="关闭连接警告">
        <Button
          variant="ghost"
          size="sm"
          aria-label="关闭连接警告"
          className="col-start-2 row-start-1 size-8 px-0 @2xl:col-start-3"
          onClick={onDismiss}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </Tooltip>
    </div>
  );
}
