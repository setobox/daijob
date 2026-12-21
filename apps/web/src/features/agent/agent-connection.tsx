import type { AgentProviderId } from "@daijob/core/schema";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { useAgentConnection } from "./agent-api.ts";
import { ManageScreen } from "./manage-screen.tsx";
import { SetupScreen } from "./setup-screen.tsx";

/**
 * 设置与助手抽屉共用连接状态。
 */
export function AgentConnection({ onConnected }: { onConnected?: () => void }) {
  const query = useAgentConnection();
  const [setupMode, setSetupMode] = useState(false);
  const [seedProvider, setSeedProvider] = useState<AgentProviderId | null>(null);

  if (query.isPending) {
    return <Skeleton className="h-44 w-full rounded-panel" />;
  }

  if (query.isError) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-panel border border-edge bg-danger-soft px-3.5 py-3 text-xs text-danger"
      >
        <span>无法读取智能体配置，请确认本地服务正在运行。</span>
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          重试
        </Button>
      </div>
    );
  }

  const connection = query.data;
  if (!connection.connected || setupMode) {
    return (
      <SetupScreen
        initialProvider={seedProvider}
        onDone={() => {
          setSetupMode(false);
          setSeedProvider(null);
          onConnected?.();
        }}
        {...(connection.connected && {
          onCancel: () => {
            setSetupMode(false);
            setSeedProvider(null);
          },
        })}
      />
    );
  }

  return (
    <ManageScreen
      connection={connection}
      onAddOrSwitch={(providerId) => {
        setSeedProvider(providerId ?? null);
        setSetupMode(true);
      }}
    />
  );
}
