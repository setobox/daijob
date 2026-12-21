import type { ImportProgress } from "@daijob/core/schema";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { ConfirmPill } from "../../components/ui/confirm-pill.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Dialog } from "../../components/ui/dialog.tsx";
import { Tabs } from "../../components/ui/tabs.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { reviewPath } from "./import-api.ts";
import { ImportFilePicker, type ImportFile } from "./import-file-picker.tsx";
import { ImportTaskStatus, isModelBlocked, ModelOptions } from "./import-progress.tsx";

export function ImportDialog({
  open,
  onOpenChange,
  files,
  addFiles,
  removeFile,
  tab,
  setTab,
  text,
  setText,
  error,
  task,
  uploading,
  cancelling,
  onStart,
  onCancel,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: ImportFile[];
  addFiles: (files: File[]) => void;
  removeFile: (key: number) => void;
  tab: string;
  setTab: (tab: string) => void;
  text: string;
  setText: (text: string) => void;
  error: string;
  task?: { id: string; progress: ImportProgress } | undefined;
  uploading: boolean;
  cancelling: boolean;
  onStart: () => void;
  onCancel: () => void;
  onReset: () => void;
}) {
  const progress = task?.progress;
  const close = () => onOpenChange(false);
  const modelBlocked = isModelBlocked(progress);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      width="wide"
      title="导入旧简历"
      showClose={progress?.status !== "running"}
      {...(!progress && {
        description:
          "原文先存到本机。已配置识别模型时，原文或图片会发给所选模型服务。核对后才写入事实库。",
      })}
      footer={
        progress?.status === "running" ? (
          <>
            <ConfirmPill
              triggerLabel="取消导入"
              title="停止这次导入？"
              confirmLabel="停止导入"
              className="border-transparent bg-transparent text-muted"
              loading={cancelling}
              onConfirm={onCancel}
            />
            <Button variant="secondary" onClick={close}>
              转到后台
            </Button>
          </>
        ) : task && modelBlocked ? (
          <ModelOptions id={task.id} close={close} />
        ) : task && progress?.status === "ready" ? (
          <>
            <Button variant="ghost" onClick={onReset}>
              继续导入
            </Button>
            <Button asChild>
              <Link to={reviewPath(task.id)} onClick={close}>
                去核对 <ArrowRight className="size-4" />
              </Link>
            </Button>
          </>
        ) : task ? (
          <>
            <Button variant="secondary" onClick={onReset}>
              返回导入
            </Button>
            {progress?.status === "failed" && (
              <Button asChild>
                <Link to={reviewPath(task.id)} onClick={close}>
                  查看原文
                </Link>
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              取消
            </Button>
            <Button
              data-dialog-primary
              loading={uploading}
              disabled={tab === "files" ? !files.length : !text.trim()}
              onClick={onStart}
            >
              开始识别 <ArrowRight className="size-4" />
            </Button>
          </>
        )
      }
    >
      {progress ? (
        <ImportTaskStatus progress={progress} />
      ) : (
        <Tabs
          label="原文输入"
          value={tab}
          onValueChange={setTab}
          items={[
            {
              value: "files",
              label: "上传文件",
              content: (
                <ImportFilePicker files={files} addFiles={addFiles} removeFile={removeFile} />
              ),
            },
            {
              value: "text",
              label: "粘贴文字",
              content: (
                <Textarea
                  aria-label="旧简历原文"
                  placeholder="在这里粘贴简历原文…"
                  rows={8}
                  maxLength={500_000}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              ),
            },
          ]}
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
