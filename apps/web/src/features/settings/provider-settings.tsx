import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { z } from "zod";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { apiRequest, ApiRequestError, jsonRequest } from "../../lib/api-request.ts";
import { showSuccess } from "../../components/ui/toast.tsx";

const path = "/settings/provider";
const providerKey = ["provider"];
const configSchema = z
  .object({
    revision: z.int(),
    endpoint: z.string(),
    model: z.string(),
    envName: z.string(),
    supportsImages: z.boolean(),
  })
  .nullable();
export function ProviderSettings({ returnTo }: { returnTo: string | undefined }) {
  const [isEditing, setEditing] = useState(!!returnTo);
  const navigate = useNavigate();
  const client = useQueryClient();
  const returnPath = returnTo ? `/facts/import/${encodeURIComponent(returnTo)}` : undefined;
  const config = useQuery({
    queryKey: providerKey,
    queryFn: ({ signal }) => apiRequest(path, configSchema, { signal }),
    retry: false,
  });
  if (config.isError)
    return (
      <div role="alert" className="mt-3 flex items-center gap-2 text-danger">
        模型配置无法读取{" "}
        <Button onClick={() => void config.refetch()} variant="secondary">
          重试
        </Button>
      </div>
    );
  if (config.isPending) return <Skeleton className="mt-3 h-32 w-full" />;
  if (!isEditing)
    return (
      <div className="mt-2 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-edge py-3">
        <span className="min-w-0 wrap-anywhere text-muted">{config.data?.model ?? "尚未配置"}</span>
        <Button variant="secondary" onClick={() => setEditing(true)}>
          配置模型
        </Button>
      </div>
    );
  return (
    <ProviderFields
      key={config.data?.revision ?? "initial"}
      returnPath={returnPath}
      config={config.data}
      onCancel={() => setEditing(false)}
      onSaved={() => {
        setEditing(false);
        void client.invalidateQueries({ queryKey: providerKey });
        showSuccess("已保存模型配置");
        if (returnPath) void navigate(returnPath, { replace: true });
      }}
    />
  );
}

function ProviderFields({
  returnPath,
  config,
  onCancel,
  onSaved,
}: {
  returnPath: string | undefined;
  config: z.infer<typeof configSchema>;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [endpoint, setEndpoint] = useState(config?.endpoint ?? "");
  const [model, setModel] = useState(config?.model ?? "");
  const [envName, setEnvName] = useState(config?.envName ?? "");
  const [supportsImages, setImages] = useState(config?.supportsImages ?? false);
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  return (
    <form
      className="mt-3 grid gap-4 rounded-panel border border-edge bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        setSaving(true);
        setError("");
        void apiRequest(
          path,
          z.object({ saved: z.literal(true) }),
          jsonRequest(
            "PUT",
            {
              expectedRevision: config?.revision ?? null,
              endpoint: endpoint.trim(),
              model: model.trim(),
              supportsImages,
              credential: envName.trim() ? { kind: "env", name: envName.trim() } : { kind: "none" },
            },
            controller.signal,
          ),
        )
          .then(onSaved)
          .catch((cause: unknown) => {
            if (!controller.signal.aborted)
              setError(cause instanceof ApiRequestError ? cause.message : "配置保存失败，请重试。");
          })
          .finally(() => {
            request.current = null;
            setSaving(false);
          });
      }}
    >
      <p className="text-muted">
        填写 OpenAI 兼容服务的地址和模型。{returnPath && "返回导入页后可重新识别。"}
      </p>
      <Field label="服务地址">
        {(props) => (
          <Input
            {...props}
            type="url"
            required
            placeholder="https://api.openai.com/v1"
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
          />
        )}
      </Field>
      <Field label="模型名称">
        {(props) => (
          <Input
            {...props}
            required
            value={model}
            onChange={(event) => setModel(event.target.value)}
          />
        )}
      </Field>
      <Field
        label="密钥环境变量名（可选）"
        description="填入本地服务可读取的环境变量名。无需粘贴密钥。"
      >
        {(props) => (
          <Input
            {...props}
            placeholder="OPENAI_API_KEY"
            pattern="[A-Z_][A-Z0-9_]*"
            value={envName}
            onChange={(event) => setEnvName(event.target.value)}
          />
        )}
      </Field>
      <label className="flex items-center gap-2">
        <Checkbox checked={supportsImages} onCheckedChange={(value) => setImages(value === true)} />{" "}
        模型支持读取图片
      </label>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={isSaving}>
          保存模型配置
        </Button>
        {returnPath ? (
          <Button asChild variant="ghost">
            <Link to={returnPath}>返回导入</Link>
          </Button>
        ) : (
          <Button variant="ghost" onClick={onCancel}>
            取消
          </Button>
        )}
      </div>
    </form>
  );
}
