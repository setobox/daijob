import {
  AGENT_PROVIDERS,
  OVERSIGHT_META,
  THINKING_LABELS,
  endpointUrlProblem,
  isLoopbackOrLocalHttp,
  isRegionSplitProvider,
  type AgentConnectionView,
  type AgentProviderId,
  type OversightLevel,
  type ThinkingEffort,
} from "@daijob/core/schema";
import {
  Check,
  ChevronDown,
  Eye,
  KeyRound,
  MessageSquare,
  Plus,
  RefreshCw,
  Shield,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
import { Disclosure } from "../../components/ui/disclosure.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { StepSlider } from "../../components/ui/step-slider.tsx";
import { showError, showSuccess } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { cn } from "../../lib/class-name.ts";
import { useAgentMutations } from "./agent-api.ts";
import { ProviderBadge } from "./provider-badge.tsx";

const oversightOptions: readonly { value: OversightLevel; label: string }[] = [
  { value: "strict", label: OVERSIGHT_META.strict.label },
  { value: "checkpoint", label: OVERSIGHT_META.checkpoint.label },
  { value: "autopilot", label: OVERSIGHT_META.autopilot.label },
];

export function ManageScreen({
  connection,
  onAddOrSwitch,
}: {
  connection: AgentConnectionView;
  onAddOrSwitch: (providerId?: AgentProviderId) => void;
}) {
  const { update, refreshModels, removeKey, clearChats } = useAgentMutations();
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [endpointDraft, setEndpointDraft] = useState(connection.customEndpoint);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const activeId = connection.activeProvider;
  if (!activeId) return null;
  const meta = AGENT_PROVIDERS[activeId];
  const isCustom = activeId === "custom";
  const isRegionSplit = isRegionSplitProvider(activeId);
  const endpointProblem =
    isCustom && endpointDraft.trim() ? endpointUrlProblem(endpointDraft) : null;

  const filteredModels = connection.models.filter((item) => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return true;
    return item.id.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
  });

  const activeModelObj = connection.models.find((item) => item.id === connection.model);
  const thinkingOptions: { value: ThinkingEffort; label: string }[] =
    connection.activeModelThinkingLevels.length > 0
      ? [
          { value: "auto", label: THINKING_LABELS.auto },
          ...connection.activeModelThinkingLevels.map((level) => ({
            value: level,
            label: THINKING_LABELS[level],
          })),
        ]
      : [];

  async function saveCustomEndpoint() {
    if (!isCustom || endpointProblem) return;
    try {
      await update.mutateAsync({ customEndpoint: endpointDraft.trim() });
      const res = await refreshModels.mutateAsync();
      setEndpointDraft(res.connection.customEndpoint);
      showSuccess("已更新服务地址并刷新模型列表");
    } catch (cause: unknown) {
      showError(cause instanceof ApiRequestError ? cause.message : "地址更新失败");
    }
  }

  return (
    <div className="grid gap-5">
      {/* 1. 服务商 */}
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted">服务商</span>
          <button
            type="button"
            onClick={() => onAddOrSwitch()}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline"
          >
            <Plus className="size-3.5" />
            添加或更换密钥
          </button>
        </div>

        <button
          type="button"
          onClick={() => setProviderMenuOpen((open) => !open)}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control border border-edge bg-panel px-3 py-2 text-sm transition-colors hover:bg-subtle"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <ProviderBadge providerId={activeId} />
            <span className="truncate font-medium text-ink">{meta.name}</span>
            <span className="inline-flex items-center gap-1 rounded-label bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-success">
              <Check className="size-3" />
              已连接
            </span>
          </span>
          <ChevronDown
            className={cn(
              "size-4 text-muted transition-transform",
              providerMenuOpen && "rotate-180",
            )}
          />
        </button>

        <Disclosure open={providerMenuOpen}>
          <div className="grid gap-1 rounded-panel border border-edge bg-subtle p-1.5">
            {connection.savedProviders.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setProviderMenuOpen(false);
                  if (id !== activeId) {
                    void update.mutateAsync({ activeProvider: id });
                  }
                }}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-control px-2.5 py-2 text-left text-xs font-medium transition-colors",
                  id === activeId
                    ? "bg-panel text-ink"
                    : "text-muted hover:bg-panel hover:text-ink",
                )}
              >
                <span className="flex items-center gap-2">
                  <ProviderBadge providerId={id} />
                  {AGENT_PROVIDERS[id].name}
                </span>
                {id === activeId && <Check className="size-3.5 text-brand" />}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setProviderMenuOpen(false);
                onAddOrSwitch();
              }}
              className="flex items-center gap-2 rounded-control px-2.5 py-2 text-left text-xs font-medium text-brand-text transition-colors hover:bg-panel"
            >
              <Plus className="size-3.5" />
              连接其他服务商…
            </button>
          </div>
        </Disclosure>

        {/* 双线路区域选择 */}
        <Disclosure open={isRegionSplit}>
          {meta.regionLabels && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted">接入线路</span>
              <SegmentedControl
                label="接入线路"
                value={connection.region === 1 ? "1" : "0"}
                onValueChange={(next) => void update.mutateAsync({ region: next === "1" ? 1 : 0 })}
                options={[
                  { value: "1", label: meta.regionLabels[1] },
                  { value: "0", label: meta.regionLabels[0] },
                ]}
              />
            </div>
          )}
        </Disclosure>
      </div>

      {/* 2. 自定义服务地址（条件展开） */}
      <Disclosure open={isCustom}>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted">服务地址</span>
          <div className="flex gap-2">
            <Input
              aria-label="自定义服务地址"
              type="url"
              value={endpointDraft}
              onChange={(event) => setEndpointDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveCustomEndpoint();
                }
              }}
            />
            <Button
              variant="secondary"
              disabled={!endpointDraft.trim() || endpointProblem !== null}
              loading={refreshModels.isPending}
              onClick={() => void saveCustomEndpoint()}
            >
              检测
            </Button>
          </div>
          <Disclosure open={endpointProblem !== null}>
            <p className="text-xs text-danger">
              {endpointProblem === "plain-http"
                ? "公网服务请使用 HTTPS 地址。"
                : "请输入合法的服务地址。"}
            </p>
          </Disclosure>
          <Disclosure open={endpointProblem === null && isLoopbackOrLocalHttp(endpointDraft)}>
            <p className="text-xs text-muted">
              本机或局域网 HTTP 网关，密钥与对话仅在本地网络传输。
            </p>
          </Disclosure>
        </div>
      </Disclosure>

      {/* 3. 模型选择 */}
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted">模型</span>
          <button
            type="button"
            disabled={refreshModels.isPending}
            onClick={() =>
              void refreshModels
                .mutateAsync()
                .then(() => showSuccess("已刷新模型列表"))
                .catch((err: unknown) =>
                  showError(err instanceof ApiRequestError ? err.message : "刷新失败"),
                )
            }
            className="inline-flex items-center gap-1 text-xs text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            <RefreshCw className={cn("size-3", refreshModels.isPending && "animate-spin")} />
            刷新列表
          </button>
        </div>

        <button
          type="button"
          onClick={() => setModelMenuOpen((open) => !open)}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control border border-edge bg-panel px-3 py-2 text-left text-sm transition-colors hover:bg-subtle"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-ink">
              {activeModelObj?.name ?? (connection.model || "选择或输入模型")}
            </span>
            {connection.activeModelVision && (
              <span
                title="支持识别 JD 截图与简历图片"
                className="inline-flex shrink-0 items-center gap-1 rounded-label bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand-text"
              >
                <Eye className="size-3" />
                看图
              </span>
            )}
          </span>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted transition-transform",
              modelMenuOpen && "rotate-180",
            )}
          />
        </button>

        <Disclosure open={modelMenuOpen}>
          <div className="grid gap-2 rounded-panel border border-edge bg-subtle p-2">
            <Input
              aria-label="搜索或输入模型名称"
              placeholder="搜索模型，或直接输入模型 ID 后回车…"
              value={modelSearch}
              onChange={(event) => setModelSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && modelSearch.trim()) {
                  event.preventDefault();
                  void update.mutateAsync({ model: modelSearch.trim() });
                  setModelSearch("");
                  setModelMenuOpen(false);
                }
              }}
            />
            <div className="grid max-h-48 gap-1 overflow-y-auto">
              {filteredModels.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    void update.mutateAsync({ model: item.id });
                    setModelMenuOpen(false);
                    setModelSearch("");
                  }}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors",
                    item.id === connection.model
                      ? "bg-panel font-medium text-ink"
                      : "text-muted hover:bg-panel hover:text-ink",
                  )}
                >
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {item.supportsImages && <Eye className="size-3 text-brand-text" />}
                    {item.id === connection.model && <Check className="size-3.5 text-brand" />}
                  </span>
                </button>
              ))}
              {modelSearch.trim() &&
                !filteredModels.some((item) => item.id === modelSearch.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      void update.mutateAsync({ model: modelSearch.trim() });
                      setModelMenuOpen(false);
                      setModelSearch("");
                    }}
                    className="rounded-control bg-panel px-2.5 py-1.5 text-left text-xs font-medium text-brand-text"
                  >
                    使用自定义模型：{modelSearch.trim()}
                  </button>
                )}
            </div>
          </div>
        </Disclosure>
      </div>

      {/* 4. 思考强度（仅当前模型支持时平滑展开） */}
      <Disclosure open={thinkingOptions.length > 0}>
        <div className="grid gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted">思考强度</span>
            <span className="font-medium text-ink">
              {THINKING_LABELS[connection.thinkingEffort]}
            </span>
          </div>
          <StepSlider
            label="思考强度"
            options={thinkingOptions}
            value={connection.thinkingEffort}
            onValueChange={(thinkingEffort) => void update.mutateAsync({ thinkingEffort })}
          />
        </div>
      </Disclosure>

      {/* 5. 监督方式 */}
      <div className="grid gap-2">
        <span className="text-xs font-medium text-muted">监督方式</span>
        <SegmentedControl
          label="监督方式"
          options={oversightOptions}
          value={connection.oversight}
          onValueChange={(oversight) => void update.mutateAsync({ oversight })}
          className="w-full"
        />
        <p className="text-xs leading-relaxed text-muted">
          {OVERSIGHT_META[connection.oversight].caption}
        </p>
      </div>

      {/* 6. 本机保留项 */}
      <div className="grid divide-y divide-edge rounded-panel border border-edge bg-subtle/60 px-3">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <KeyRound className="size-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">本机密钥</p>
              <p className="text-[11px] text-muted">
                {connection.credential.kind === "sealed"
                  ? "已加密保存在本机"
                  : connection.credential.kind === "env"
                    ? `引用环境变量 ${connection.credential.envName}`
                    : "当前无需密钥"}
              </p>
            </div>
          </div>
          <ConfirmPill
            triggerLabel={connection.credential.kind === "none" ? "断开连接" : "清除密钥"}
            title={
              connection.credential.kind === "none"
                ? `断开 ${meta.name} 连接？`
                : `清除本机保存的 ${meta.name} 密钥？`
            }
            description="清除后可随时重新粘贴密钥，不会影响你的事实库与简历。"
            confirmLabel={connection.credential.kind === "none" ? "确认断开" : "确认清除"}
            onConfirm={async () => {
              await removeKey.mutateAsync(activeId);
              showSuccess("已清除该服务商连接");
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquare className="size-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">助手对话统计</p>
              <p className="text-[11px] text-muted">
                {connection.chatCount === 0
                  ? "暂无对话记录"
                  : `已进行 ${connection.chatCount} 轮对话`}
              </p>
            </div>
          </div>
          <ConfirmPill
            triggerLabel="清空"
            disabled={connection.chatCount === 0}
            title="清空助手对话统计记录？"
            description="不会影响已保存的事实库、岗位与简历。"
            confirmLabel="确认清空"
            onConfirm={async () => {
              await clearChats.mutateAsync();
              showSuccess("已清空对话统计");
            }}
          />
        </div>
      </div>

      {/* 7. 隐私发送范围（折叠次级项） */}
      <div className="grid gap-2">
        <button
          type="button"
          onClick={() => setPrivacyOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-ink"
        >
          <Shield className="size-3.5" />
          对话上下文（排除电话和邮箱字段）
          <ChevronDown
            className={cn("size-3.5 transition-transform", privacyOpen && "rotate-180")}
          />
        </button>
        <Disclosure open={privacyOpen}>
          <div className="rounded-control border border-edge bg-panel p-3">
            <SegmentedControl
              label="上下文发送范围"
              value={connection.sendingScope}
              onValueChange={(sendingScope) => void update.mutateAsync({ sendingScope })}
              options={[
                { value: "profile-without-contacts", label: "附带职业事实" },
                { value: "conversation", label: "仅对话" },
              ]}
            />
          </div>
        </Disclosure>
      </div>
    </div>
  );
}
