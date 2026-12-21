import { CircleAlert, X } from "lucide-react";
import { Button } from "../components/ui/button.tsx";
import { Tooltip } from "../components/ui/tooltip.tsx";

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
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 rounded-panel border border-edge bg-warning-soft px-4 py-3 @2xl:grid-cols-[minmax(0,1fr)_auto_auto] @2xl:items-center">
      <div role="alert" className="col-start-1 row-start-1 flex items-start gap-3 text-warning">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold">本地服务未连接</p>
          <p className="mt-0.5 text-xs leading-relaxed wrap-anywhere">
            暂时无法读写本机数据。请在终端运行{" "}
            <code className="break-words font-semibold">daijob</code> 启动服务后重试。
          </p>
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="col-start-1 row-start-2 ml-8 justify-self-start @2xl:col-start-2 @2xl:row-start-1 @2xl:ml-0"
        loading={isRetrying}
        onClick={onRetry}
      >
        重试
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
