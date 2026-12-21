import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { endpointUrlProblem } from "@daijob/core/schema";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Disclosure } from "../../components/ui/disclosure.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { showSuccess } from "../../components/ui/toast.tsx";
import { apiRequest, ApiRequestError, jsonRequest } from "../../lib/api-request.ts";

const path = "/settings/provider";
const queryKey = ["import-connection"];
const provider = z
  .object({
    revision: z.number(),
    endpoint: z.string(),
    model: z.string(),
    envName: z.string(),
    supportsImages: z.boolean(),
  })
  .nullable();

function ConnectionForm({ current }: { current: z.infer<typeof provider> }) {
  const client = useQueryClient();
  const [endpoint, setEndpoint] = useState(current?.endpoint ?? "");
  const [model, setModel] = useState(current?.model ?? "");
  const [images, setImages] = useState(current?.supportsImages ?? false);
  const save = useMutation({
    mutationFn: (data: FormData) => {
      const envName = z.string().trim().parse(data.get("envName"));
      const endpoint = z.string().trim().parse(data.get("endpoint"));
      if (endpointUrlProblem(endpoint))
        throw new ApiRequestError(
          "INVALID_ENDPOINT",
          "请填写有效的服务地址。公网服务需使用 HTTPS。",
        );
      return apiRequest(
        path,
        z.object({ saved: z.literal(true) }),
        jsonRequest(
          "PUT",
          {
            endpoint,
            model: z.string().trim().parse(data.get("model")),
            supportsImages: images,
            expectedRevision: current?.revision ?? null,
            credential: envName ? { kind: "env", name: envName } : { kind: "none" },
          },
          AbortSignal.timeout(10000),
        ),
      );
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      showSuccess("已保存识别配置，下一次识别时使用");
    },
  });
  return (
    <form
      className="grid min-w-0 gap-4 pb-1"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(new FormData(event.currentTarget));
      }}
    >
      <p className="text-sm text-muted">
        识别会将原文或图片发送到此地址。请使用可信的 OpenAI 兼容服务。
        <a
          href="/docs/models.html"
          target="_blank"
          rel="noreferrer"
          className="text-brand-text hover:underline"
        >
          查看配置说明
        </a>
      </p>
      <Field label="识别服务地址">
        {(props) => (
          <Input
            {...props}
            type="url"
            name="endpoint"
            required
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
            placeholder="服务根地址，通常以 /v1 结尾"
          />
        )}
      </Field>
      <div className="grid gap-3 @xl:grid-cols-2">
        <Field label="识别模型">
          {(props) => (
            <Input
              {...props}
              name="model"
              required
              value={model}
              onChange={(event) => setModel(event.target.value)}
            />
          )}
        </Field>
        <Field label="密钥环境变量名" description="只填变量名，无需密钥时留空。">
          {(props) => (
            <Input
              {...props}
              name="envName"
              pattern="[A-Z_][A-Z0-9_]*"
              autoComplete="off"
              defaultValue={current?.envName}
            />
          )}
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2">
          <Checkbox checked={images} onCheckedChange={(checked) => setImages(checked === true)} />
          模型支持图片
        </label>
        <Button type="submit" disabled={!endpoint.trim() || !model.trim()} loading={save.isPending}>
          保存识别配置
        </Button>
      </div>
      <Disclosure open={save.isError}>
        <p role="alert" className="text-sm text-danger">
          {save.error instanceof ApiRequestError
            ? save.error.message
            : "保存失败，请检查本地服务后重试。"}
        </p>
      </Disclosure>
    </form>
  );
}

export function ImportConnection({ initiallyOpen }: { initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const settings = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest(path, provider, { signal }),
    retry: false,
    enabled: open,
  });
  return (
    <section className="min-w-0 border-y border-edge">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 py-4 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <span className="block text-base font-semibold">简历识别</span>
          <span className="text-xs text-muted">单独设置旧简历的识别服务，也可以手动整理原文。</span>
        </span>
        <ChevronDown className={open ? "size-4 shrink-0 rotate-180" : "size-4 shrink-0"} />
      </button>
      <Disclosure open={open}>
        <div className="pb-4">
          {settings.isPending ? (
            <div role="status" aria-label="正在读取识别配置">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="mt-3 h-9 w-full" />
            </div>
          ) : settings.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-danger">
              无法读取识别配置，请检查本地服务。
              <Button variant="secondary" size="sm" onClick={() => void settings.refetch()}>
                重试
              </Button>
            </div>
          ) : (
            <ConnectionForm key={settings.data?.revision} current={settings.data} />
          )}
        </div>
      </Disclosure>
    </section>
  );
}
