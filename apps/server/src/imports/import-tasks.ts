import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import {
  compatibleProvider,
  createExecution,
  extractionInstruction,
  imageRequestStatus,
  newExtractionIntent,
  prepareExtraction,
  ProviderFailure,
  TaskRunner,
  type MessageContent,
  type ProfileStore,
  type ProviderStream,
  type Session,
  type Source,
} from "@daijob/core";
import type { ImportProgress, ImportStage } from "@daijob/core/schema";
import {
  ImportMaterialError,
  importSources,
  prepareMaterials,
  type ImportInput,
} from "./materials.ts";
import { sourceInputs, stageImport } from "./review.ts";

const purpose =
  "从旧履历逐项提取可核对的个人职业事实，包括个人信息、教育、工作、项目、技能和证书。保留日期、角色、贡献与原话证据；有证据的不同事实逐项列出。";
const failed = (code: string, message: string): ImportProgress => ({
  status: "failed",
  error: { code, message },
});
const providerRequired = () =>
  failed("PROVIDER_REQUIRED", "原文已存到本机。可以直接手动整理，也可以配置模型后返回识别。");
function scannedPdf(sources: Source[]) {
  for (const { origin, text } of sources)
    if (origin.kind === "file" && origin.format === "pdf" && !text)
      return failed(
        "PDF_NO_TEXT",
        `「${origin.filename}」提取不到文字。请把 PDF 页面截成图片后重新导入。`,
      );
}
type Listener = (progress: ImportProgress) => void;
type Task = {
  progress: ImportProgress;
  controller: AbortController;
  runner?: TaskRunner;
  startedAt: number;
  elapsedMs: Partial<Record<ImportStage, number>>;
};
const parsing = (index: number, total: number) => `正在解析第 ${index} / ${total} 个文件`;

export function createImportTasks(getStore: () => ProfileStore, stream?: ProviderStream) {
  const active = new Map<string, Task>();
  const recent = new Map<string, ImportProgress>();
  const listeners = new Map<string, Set<Listener>>();

  function publish(id: string, task: Task, progress: ImportProgress) {
    if (active.get(id) !== task) return;
    if (progress.status === "running" || progress.status === "ready") {
      const previous = task.progress;
      if (
        previous.status === "running" &&
        (progress.status === "ready" || previous.stage !== progress.stage)
      ) {
        const now = performance.now();
        task.elapsedMs[previous.stage] = Math.round(now - task.startedAt);
        task.startedAt = now;
      }
      progress = { ...progress, elapsedMs: { ...task.elapsedMs } };
    }
    task.progress = progress;
    if (progress.status !== "running") {
      active.delete(id);
      recent.set(id, progress);
      if (recent.size > 100) {
        const oldest = recent.keys().next().value;
        if (oldest !== undefined) recent.delete(oldest);
      }
    }
    for (const listener of listeners.get(id) ?? []) listener(progress);
  }

  async function run(id: string, task: Task, input?: ImportInput) {
    const signal = task.controller.signal;
    try {
      await setImmediate(undefined, { signal });
      const store = getStore();
      const session = input
        ? store.createResumeImport(
            id,
            await prepareMaterials(store, input, signal, (index, total) => {
              if (index > 1)
                publish(id, task, {
                  status: "running",
                  stage: "parse",
                  detail: parsing(index, total),
                });
            }).then((materials) => {
              signal.throwIfAborted();
              return materials;
            }),
          )
        : store.getSession(id);
      if (!session?.resumeImport) throw new Error("导入会话缺失");
      const sources = importSources(store, session);
      const pdfProblem = scannedPdf(sources);
      if (pdfProblem) return publish(id, task, pdfProblem);
      const config = store.getProvider();
      if (!config) return publish(id, task, providerRequired());
      const content: MessageContent = sources.flatMap(
        (source): MessageContent =>
          source.origin.kind === "image-file"
            ? [{ kind: "image", asset: source.origin.asset }]
            : [
                {
                  kind: "text",
                  text: source.text,
                  source: { id: source.id, revision: source.revision },
                  importMethod: source.origin.kind === "file" ? "file" : "paste",
                },
              ],
      );
      const capability =
        content.some((part) => part.kind === "image") && imageRequestStatus(config);
      if (capability) return publish(id, task, failed("VISION_REQUIRED", capability));
      const textSources = sources.filter((source) => source.text.trim());
      const inputs = sourceInputs(textSources);
      const intent = newExtractionIntent(content, purpose);
      const execution = createExecution(
        {
          config,
          facts: [],
          purpose: "extraction",
          messages: [
            {
              id: randomUUID(),
              role: "user",
              text: "请从提供的原文提取个人职业事实。",
              inputs,
              discussionId: null,
              content: [
                { kind: "text", text: "请从提供的原文提取个人职业事实。", importMethod: "typed" },
                ...content.filter((part) => part.kind === "image"),
              ],
            },
          ],
          instruction: extractionInstruction(intent, textSources),
        },
        { sessionId: id, workspace: session.workspace },
        inputs,
      );
      const provider =
        stream ??
        compatibleProvider({
          maxOutputTokens: 16384,
          readImage(assetId) {
            const asset = store.getAsset(assetId);
            if (!asset) throw new ProviderFailure("invalid-result");
            return { asset, data: store.readImage(assetId) };
          },
        }).stream;
      let count = 0;
      publish(id, task, {
        status: "running",
        stage: "recognize",
        detail: `正在识别 ${sources.length} 份原文`,
      });
      task.runner = new TaskRunner(
        provider,
        (value) => {
          switch (value.task.state.status) {
            case "succeeded":
              publish(id, task, { status: "ready", count });
              break;
            case "failed":
              publish(
                id,
                task,
                failed(
                  "IMPORT_MODEL_FAILED",
                  value.execution.phase === "timeout"
                    ? "模型识别超时。原文已保存，可以重试或手动整理。"
                    : new ProviderFailure(
                        value.task.state.code === "timeout"
                          ? "provider-error"
                          : value.task.state.code,
                      ).message,
                ),
              );
              break;
            case "expired":
              publish(id, task, failed("IMPORT_INTERRUPTED", "原文已更新，请重新识别。"));
              break;
            case "running":
              if (
                (value.execution.phase === "receiving" || value.execution.phase === "validating") &&
                task.progress.status === "running" &&
                task.progress.stage === "recognize"
              )
                publish(id, task, { status: "running", stage: "generate" });
              break;
          }
        },
        (refs) =>
          refs.flatMap((ref) => {
            const source = store.getSource(ref.id);
            return source ? [{ ...ref, revision: source.revision }] : [];
          }),
        (result, value) => {
          const batch = prepareExtraction(result, intent, textSources, value.task);
          store.saveExtractionSources(batch.sources);
          publish(id, task, { status: "running", stage: "deduplicate" });
          const saved = stageImport(store, session, batch);
          count = saved.profileReview?.changes.length ?? 0;
        },
      );
      task.runner.start(execution);
    } catch (error) {
      if (!signal.aborted)
        publish(
          id,
          task,
          error instanceof ImportMaterialError
            ? failed(error.code, error.message)
            : failed("IMPORT_FAILED", "导入未完成。请重试，或换用其他格式。"),
        );
    }
  }

  function begin(id: string, input?: ImportInput) {
    const running = active.get(id);
    if (running) return;
    const task: Task = {
      progress: {
        status: "running",
        stage: "parse",
        detail: !input
          ? "正在读取已保存的原文"
          : "files" in input
            ? parsing(1, input.files.length)
            : "正在保存粘贴的文字",
      },
      controller: new AbortController(),
      startedAt: performance.now(),
      elapsedMs: {},
    };
    recent.delete(id);
    active.set(id, task);
    void run(id, task, input);
  }

  function cancel(id: string) {
    const task = active.get(id);
    if (!task) return false;
    task.controller.abort();
    task.runner?.stop();
    publish(id, task, { status: "cancelled" });
    return true;
  }

  return {
    begin,
    cancel,
    progress(id: string, session?: Session): ImportProgress | undefined {
      const recorded = recent.get(id);
      const progress =
        active.get(id)?.progress ??
        (session?.profileReview
          ? {
              status: "ready",
              count: session.profileReview.changes.length,
              ...(recorded?.status === "ready" && { elapsedMs: recorded.elapsedMs }),
            }
          : undefined) ??
        recorded;
      if (progress || !session) return progress;
      const store = getStore();
      return (
        scannedPdf(importSources(store, session)) ??
        (store.getProvider()
          ? failed("IMPORT_INTERRUPTED", "原文已保存，可以重新识别或手动整理。")
          : providerRequired())
      );
    },
    subscribe(id: string, listener: Listener) {
      const group = listeners.get(id) ?? new Set<Listener>();
      group.add(listener);
      listeners.set(id, group);
      return () => {
        group.delete(listener);
        if (!group.size) listeners.delete(id);
      };
    },
    close() {
      for (const id of active.keys()) cancel(id);
    },
  };
}
