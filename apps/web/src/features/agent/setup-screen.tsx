import {
  AGENT_PROVIDERS,
  AGENT_PROVIDER_IDS,
  endpointUrlProblem,
  isLoopbackOrLocalHttp,
  isRegionSplitProvider,
  readKeyShape,
  type AgentProviderId,
  type ProviderRegion,
} from "@daijob/core/schema";
import { Check, ChevronDown, ExternalLink, Eye, EyeOff, KeyRound } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Disclosure } from "../../components/ui/disclosure.tsx";
import { Input } from "../../components/ui/input.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { showSuccess } from "../../components/ui/toast.tsx";
import { TRANSITIONS } from "../../design/motion/index.ts";
import { ApiRequestError } from "../../lib/api-request.ts";
import { cn } from "../../lib/class-name.ts";
import { useAgentMutations } from "./agent-api.ts";
import { ProviderBadge } from "./provider-badge.tsx";

export function SetupScreen({
  initialProvider,
  onDone,
  onCancel,
}: {
  initialProvider?: AgentProviderId | null;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const { connect } = useAgentMutations();
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [pinnedProvider, setPinnedProvider] = useState<AgentProviderId | null>(
    initialProvider ?? null,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [region, setRegion] = useState<ProviderRegion>(1);
  const [customEndpoint, setCustomEndpoint] = useState("");
  const [useEnvMode, setUseEnvMode] = useState(false);
  const [envName, setEnvName] = useState("");
  const [error, setError] = useState("");
  const [shakeSeq, setShakeSeq] = useState(0);

  const shape = readKeyShape(apiKey);
  const detected: AgentProviderId | null =
    shape !== "empty" && shape !== "partial" && shape !== "ambiguous" && shape !== "unknown"
      ? shape
      : null;

  const activeProvider: AgentProviderId | null = pinnedProvider ?? detected;
  const isAmbiguous = !pinnedProvider && (shape === "ambiguous" || shape === "unknown");
  const isCustom = activeProvider === "custom";
  const isRegionSplit = activeProvider ? isRegionSplitProvider(activeProvider) : false;
  const endpointProblem =
    isCustom && customEndpoint.trim() ? endpointUrlProblem(customEndpoint) : null;
  const isLocalHttp = isCustom && isLoopbackOrLocalHttp(customEndpoint.trim());

  const canSubmit = Boolean(
    activeProvider &&
    (isCustom
      ? Boolean(customEndpoint.trim()) && endpointProblem === null
      : useEnvMode
        ? /^[A-Z_][A-Z0-9_]*$/.test(envName.trim())
        : apiKey.trim().length >= 8),
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!activeProvider || !canSubmit || connect.isPending) return;
    setError("");
    try {
      const result = await connect.mutateAsync({
        providerId: activeProvider,
        ...(useEnvMode
          ? { envName: envName.trim() }
          : apiKey.trim()
            ? { apiKey: apiKey.trim() }
            : { noKey: true }),
        ...(isRegionSplit && { region }),
        ...(isCustom && { customEndpoint: customEndpoint.trim() }),
      });
      showSuccess(
        `已连接 ${AGENT_PROVIDERS[activeProvider].name}${result.connection.model ? ` · ${result.connection.model}` : ""}`,
      );
      onDone?.();
    } catch (cause: unknown) {
      setShakeSeq((seq) => seq + 1);
      setError(cause instanceof ApiRequestError ? cause.message : "连接失败，请检查密钥或网络。");
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="grid gap-4">
      <div className="grid gap-1">
        <p className="text-sm font-medium text-ink">粘贴 API 密钥即可连接</p>
        <p className="text-xs leading-relaxed text-muted">
          在本机识别密钥格式。请核对服务商，连接时会向所选地址发送密钥。
        </p>
      </div>

      {/* 密钥输入框 */}
      {!useEnvMode ? (
        <motion.div
          animate={
            shakeSeq > 0 ? { x: shakeSeq % 2 === 0 ? [0, -6, 6, 0] : [0, 6, -6, 0] } : { x: 0 }
          }
          transition={TRANSITIONS.refuse}
          className="relative"
        >
          <KeyRound
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            aria-label="API 密钥"
            type={showKey ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              isCustom ? "API 密钥（本机 Ollama 可留空）" : "粘贴 sk-... / AIza... 等密钥"
            }
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value);
              setError("");
            }}
            className="pr-10 pl-9"
          />
          <button
            type="button"
            aria-label={showKey ? "隐藏密钥" : "显示密钥"}
            onClick={() => setShowKey((prev) => !prev)}
            className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-label text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </motion.div>
      ) : (
        <Input
          aria-label="环境变量名"
          placeholder="例如 OPENAI_API_KEY"
          value={envName}
          onChange={(event) => {
            setEnvName(event.target.value);
            setError("");
          }}
        />
      )}

      {/* 服务商识别行 / 选择器 */}
      <div className="grid gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen((open) => !open)}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control border border-edge bg-panel px-3 py-2 text-left text-sm transition-colors hover:bg-subtle"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {activeProvider ? (
              <>
                <ProviderBadge providerId={activeProvider} />
                <span className="truncate font-medium text-ink">
                  {AGENT_PROVIDERS[activeProvider].name}
                </span>
                {detected === activeProvider && !pinnedProvider && (
                  <span className="rounded-label bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-success">
                    已自动识别
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted">
                {isAmbiguous
                  ? "请选择这个密钥对应的服务商"
                  : "选择服务商（或直接粘贴密钥自动识别）"}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted transition-transform",
              (pickerOpen || isAmbiguous) && "rotate-180",
            )}
          />
        </button>

        <Disclosure open={pickerOpen || isAmbiguous}>
          <div className="grid grid-cols-2 gap-1.5 rounded-panel border border-edge bg-subtle p-2 sm:grid-cols-3">
            {AGENT_PROVIDER_IDS.map((id) => {
              const meta = AGENT_PROVIDERS[id];
              const isSelected = activeProvider === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setPinnedProvider(id);
                    setPickerOpen(false);
                    setError("");
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-control border px-2.5 py-2 text-left text-xs font-medium transition-colors",
                    isSelected
                      ? "border-brand bg-panel text-ink"
                      : "border-transparent bg-panel/70 text-ink hover:border-edge hover:bg-panel",
                  )}
                >
                  <ProviderBadge providerId={id} />
                  <span className="min-w-0 flex-1 truncate">{meta.name}</span>
                  {isSelected && <Check className="size-3.5 shrink-0 text-brand" />}
                </button>
              );
            })}
          </div>
        </Disclosure>
      </div>

      {/* 双线路服务商区域切换 */}
      <Disclosure open={isRegionSplit}>
        {activeProvider && AGENT_PROVIDERS[activeProvider].regionLabels && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-edge bg-panel px-3 py-2">
            <span className="text-xs font-medium text-muted">接入线路</span>
            <SegmentedControl
              label="接入线路"
              value={region === 1 ? "1" : "0"}
              onValueChange={(next) => setRegion(next === "1" ? 1 : 0)}
              options={[
                { value: "1", label: AGENT_PROVIDERS[activeProvider].regionLabels[1] },
                { value: "0", label: AGENT_PROVIDERS[activeProvider].regionLabels[0] },
              ]}
            />
          </div>
        )}
      </Disclosure>

      {/* 自定义 OpenAI 兼容接口地址 */}
      <Disclosure open={isCustom}>
        <div className="grid gap-1.5">
          <label htmlFor="custom-endpoint" className="text-xs font-medium text-muted">
            服务地址（自动尝试补全 /v1）
          </label>
          <Input
            id="custom-endpoint"
            type="url"
            placeholder="https://api.example.com/v1 或 http://127.0.0.1:11434"
            value={customEndpoint}
            onChange={(event) => {
              setCustomEndpoint(event.target.value);
              setError("");
            }}
          />
          <Disclosure open={endpointProblem !== null}>
            <p className="text-xs text-danger">
              {endpointProblem === "plain-http"
                ? "公网服务请使用 HTTPS 地址，仅本机或局域网网关允许 HTTP。"
                : "请输入合法的 URL 地址。"}
            </p>
          </Disclosure>
          <Disclosure open={isLocalHttp && endpointProblem === null}>
            <p className="text-xs text-muted">
              当前为本机或局域网 HTTP 地址，适合 Ollama / LM Studio 等本地服务。
            </p>
          </Disclosure>
        </div>
      </Disclosure>

      {/* 连接错误 */}
      <Disclosure open={Boolean(error)}>
        <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-xs text-danger">
          {error}
        </p>
      </Disclosure>

      {/* 底部操作与次级链接 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!canSubmit} loading={connect.isPending}>
            验证并连接
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              返回
            </Button>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted">
          <button
            type="button"
            onClick={() => {
              setUseEnvMode((prev) => !prev);
              setError("");
            }}
            className="underline-offset-2 hover:text-ink hover:underline"
          >
            {useEnvMode ? "改回粘贴密钥" : "改用环境变量"}
          </button>
          {activeProvider && AGENT_PROVIDERS[activeProvider].keyUrl && (
            <a
              href={AGENT_PROVIDERS[activeProvider].keyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 underline-offset-2 hover:text-ink hover:underline"
            >
              获取密钥
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </div>
    </form>
  );
}
