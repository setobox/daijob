import {
  ImportProgressSchema,
  importExtensions,
  importFileCount,
  importFileLimit,
  type ImportProgress,
} from "@daijob/core/schema";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { showError } from "../../components/ui/toast.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { cancelImport, eventsPath, readImport, reviewPath, startImport } from "./import-api.ts";
import type { ImportFile } from "./import-file-picker.tsx";

const initialProgress: ImportProgress = { status: "running", stage: "parse" };
const attemptKey = "daijob.import";
function message(error: unknown) {
  return error instanceof ApiRequestError ? error.message : "本地服务暂时无法处理导入，请重试。";
}

export function useImportFlow() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [isDropping, setDropping] = useState(false);
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [text, setText] = useState("");
  const [tab, setTab] = useState("files");
  const [error, setError] = useState("");
  const [id, setId] = useState<string | undefined>(
    () => sessionStorage.getItem(attemptKey) ?? undefined,
  );
  const [progress, setProgress] = useState<ImportProgress>(initialProgress);
  const [uploading, setUploading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const nextKey = useRef(0);
  const request = useRef<AbortController | null>(null);
  const task = id ? { id, progress } : undefined;
  const locked = uploading || (id !== undefined && progress.status === "running");

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!id || progress.status !== "running" || typeof EventSource === "undefined") return;
    const connection = new EventSource(eventsPath(id));
    const recovery = new AbortController();
    let isChecking = false;
    function receive(next: ImportProgress) {
      setProgress(next);
      if (next.status === "running") return;
      connection.close();
      void client.invalidateQueries({ queryKey: ["resume-import", id] });
      if (next.status === "ready") {
        toast(
          next.count ? `识别出 ${next.count} 条记录，等待核对` : "未识别到经历，可手动整理原文",
          {
            action: {
              label: "去核对",
              onClick: () => {
                setOpen(false);
                void navigate(reviewPath(id ?? ""));
              },
            },
          },
        );
      }
    }
    connection.onmessage = (event: MessageEvent<string>) => {
      try {
        const value = ImportProgressSchema.safeParse(JSON.parse(event.data));
        if (value.success) receive(value.data);
      } catch {
        setError("无法读取导入进度，请重试。");
      }
    };
    connection.onerror = () => {
      if (isChecking) return;
      isChecking = true;
      void readImport(id, recovery.signal)
        .then((view) => {
          receive(view.progress);
          setError("");
        })
        .catch((cause: unknown) => {
          if (recovery.signal.aborted) return;
          if (cause instanceof ApiRequestError && cause.code === "IMPORT_NOT_FOUND") {
            connection.close();
            sessionStorage.removeItem(attemptKey);
            setId(undefined);
          } else setError("正在重新连接导入任务…");
        })
        .finally(() => {
          isChecking = false;
        });
    };
    return () => {
      connection.close();
      recovery.abort();
    };
  }, [client, id, navigate, progress.status]);

  const reset = useCallback(() => {
    sessionStorage.removeItem(attemptKey);
    setId(undefined);
    setProgress(initialProgress);
    setError("");
  }, []);
  const addFiles = useCallback(
    (batch: File[]) => {
      if (!batch.length) return;
      if (
        batch.some(
          (file) =>
            !file.size ||
            !importExtensions.some((extension) => file.name.toLowerCase().endsWith(extension)),
        )
      ) {
        setError("请选择 PDF、DOCX、PNG、JPG、WebP、TXT 或 MD 文件。");
        return;
      }
      if (batch.some((file) => file.size > importFileLimit)) {
        setError("单个文件不能超过 20 MB。");
        return;
      }
      const next = [...files];
      for (const file of batch) {
        if (
          !next.some(
            (entry) =>
              entry.file.name === file.name &&
              entry.file.size === file.size &&
              entry.file.lastModified === file.lastModified,
          )
        ) {
          next.push({ file, key: nextKey.current++ });
        }
      }
      if (
        next.length > importFileCount ||
        next.reduce((sum, entry) => sum + entry.file.size, 0) > 5 * importFileLimit
      ) {
        setError(`每批最多 ${importFileCount} 个文件，合计不能超过 100 MB。`);
        return;
      }
      setError("");
      setFiles(next);
    },
    [files],
  );

  useEffect(() => {
    let depth = 0;
    const isFile = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    function enter(event: DragEvent) {
      if (!isFile(event)) return;
      event.preventDefault();
      depth++;
      setDropping(true);
    }
    function over(event: DragEvent) {
      if (!isFile(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    }
    function leave(event: DragEvent) {
      if (!depth) return;
      depth = event.relatedTarget === null ? 0 : Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    }
    function clear() {
      depth = 0;
      setDropping(false);
    }
    function drop(event: DragEvent) {
      const batch = Array.from(event.dataTransfer?.files ?? []);
      clear();
      if (!batch.length) return;
      event.preventDefault();
      setOpen(true);
      if (locked) {
        showError("当前导入正在处理，完成后可继续上传。");
        return;
      }
      reset();
      setTab("files");
      addFiles(batch);
    }
    function paste(event: ClipboardEvent) {
      if (
        pathname !== "/facts" ||
        locked ||
        open ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        )
      )
        return;
      const images = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith("image/"),
      );
      const rawText = event.clipboardData?.getData("text/plain").trim() ?? "";
      if (!images.length && !rawText) return;
      event.preventDefault();
      reset();
      if (images.length) {
        addFiles(images);
        setTab("files");
      } else {
        setText(rawText);
        setTab("text");
      }
      setOpen(true);
    }
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("blur", clear);
    document.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("blur", clear);
      document.removeEventListener("paste", paste);
    };
  }, [addFiles, locked, open, pathname, reset]);

  function start() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
    setError("");
    void startImport(tab === "files" ? files.map(({ file }) => file) : text, controller.signal)
      .then(({ importId }) => {
        sessionStorage.setItem(attemptKey, importId);
        setProgress(initialProgress);
        setId(importId);
        setFiles([]);
        setText("");
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(message(cause));
      })
      .finally(() => {
        request.current = null;
        setUploading(false);
      });
  }

  function cancel() {
    if (!id || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setCancelling(true);
    setError("");
    void cancelImport(id, controller.signal)
      .then(setProgress)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(message(cause));
      })
      .finally(() => {
        request.current = null;
        setCancelling(false);
      });
  }

  return {
    open,
    setOpen,
    isDropping,
    files,
    addFiles,
    removeFile: (key: number) => setFiles((current) => current.filter((file) => file.key !== key)),
    text,
    setText,
    tab,
    setTab,
    task,
    uploading,
    cancelling,
    error,
    start,
    cancel,
    reset,
    finish: (finishedId: string) => {
      if (finishedId === id) reset();
    },
  };
}
