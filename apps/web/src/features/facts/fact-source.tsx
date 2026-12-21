import type { FactEntry } from "@daijob/core/schema";
import { useQuery } from "@tanstack/react-query";
import { FileText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Popover } from "../../components/ui/popover.tsx";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "../../components/ui/sheet.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { Select } from "../../components/ui/select.tsx";
import { readSource } from "./facts-api.ts";

const originLabels = {
  "user-statement": "手动录入",
  paste: "粘贴文本",
  "image-transcription": "图片识别文字",
  "image-file": "原始截图",
  file: "文件导入",
};
const formatDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function FactSource({ entry }: { entry: FactEntry }) {
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState(false);
  const [keepTrigger, setKeepTrigger] = useState(false);
  const [index, setIndex] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mark = useRef<HTMLElement>(null);
  const marker = useRef<HTMLButtonElement>(null);
  const source = useQuery({
    queryKey: ["fact-source", entry.fact.id, entry.fact.revision, index],
    queryFn: ({ signal }) => readSource(entry, index, signal),
    enabled: preview || open,
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (open && mark.current) mark.current.scrollIntoView({ block: "nearest" });
  }, [open, source.data]);
  const showPreview = () => {
    clearTimeout(timer.current);
    if (!open) {
      setIndex(0);
      setPreview(true);
    }
  };
  const openSource = () => {
    clearTimeout(timer.current);
    setPreview(false);
    setKeepTrigger(true);
    setOpen(true);
  };
  const hidePreview = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview(false), 140);
  };
  const citation = entry.fact.sources[index];
  const data = source.data;
  const stamp = data?.recordedAt ? formatDate.format(new Date(data.recordedAt)) : "未记录";
  const timestampLabel = data?.source.origin.kind === "user-statement" ? "记录时间" : "导入时间";
  const metadata = data && (
    <dl className="grid gap-1 text-xs text-muted">
      <div>
        <dt className="inline">方式：</dt>
        <dd className="inline">{originLabels[data.source.origin.kind]}</dd>
      </div>
      <div>
        <dt className="inline">{timestampLabel}：</dt>
        <dd className="inline">{stamp}</dd>
      </div>
    </dl>
  );
  const retry = source.isError && (
    <div role="alert" className="flex items-center gap-2 text-sm text-danger">
      来源暂时无法读取
      <Button variant="ghost" size="sm" onClick={() => void source.refetch()}>
        重试
      </Button>
    </div>
  );
  return (
    <>
      <Popover
        modal={false}
        open={preview && !open}
        onOpenChange={(next) => {
          if (!next) setPreview(false);
        }}
        label="来源片段"
        className="w-72"
        align="end"
        contentProps={{
          onOpenAutoFocus: (event) => event.preventDefault(),
          onCloseAutoFocus: (event) => event.preventDefault(),
          onPointerEnter: () => clearTimeout(timer.current),
          onPointerLeave: hidePreview,
        }}
        trigger={
          <IconButton
            ref={marker}
            size="icon-sm"
            className="size-7"
            data-source-open={preview || keepTrigger || undefined}
            aria-label="查看来源原文"
            onPointerEnter={showPreview}
            onPointerLeave={hidePreview}
            onFocus={showPreview}
            onBlur={hidePreview}
            onClick={openSource}
          >
            <FileText aria-hidden className="size-4" />
          </IconButton>
        }
      >
        <p className="mb-2 text-sm font-semibold">来源片段</p>
        {source.isPending && <Skeleton className="mb-2 w-32" />}
        {data?.source.origin.kind === "file" && (
          <p className="mb-1 text-sm break-all">{data.source.origin.filename}</p>
        )}
        {metadata}
        {retry}
        <blockquote className="mt-2 line-clamp-4 rounded-control border-l-2 border-brand bg-subtle p-2 text-sm break-words whitespace-pre-wrap">
          {citation?.quote}
        </blockquote>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 px-0 text-brand-text"
          onFocus={() => clearTimeout(timer.current)}
          onClick={openSource}
        >
          查看原文
        </Button>
      </Popover>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          className="w-120"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            marker.current?.focus({ preventScroll: true });
            setPreview(false);
            setKeepTrigger(false);
          }}
        >
          <div className="border-b border-edge px-6 py-4">
            <div className="flex items-center justify-between gap-3">
              <SheetTitle className="text-base font-semibold">来源原文</SheetTitle>
              <SheetClose asChild>
                <IconButton aria-label="关闭来源原文">
                  <X aria-hidden className="size-4" />
                </IconButton>
              </SheetClose>
            </div>
            <SheetDescription className="text-xs text-muted">
              高亮处是这条记录引用的原文。
            </SheetDescription>
          </div>
          <div className="grid gap-4 p-6">
            {entry.fact.sources.length > 1 && (
              <Select
                aria-label="选择来源"
                value={String(index)}
                onValueChange={(value) => setIndex(Number(value))}
                options={entry.fact.sources.map((_, i) => ({
                  value: String(i),
                  label: `来源 ${i + 1}`,
                }))}
              />
            )}
            {data?.source.origin.kind === "file" && (
              <p className="flex items-center gap-2 font-medium break-all">
                <FileText aria-hidden className="size-4 shrink-0 text-muted" />
                {data.source.origin.filename}
              </p>
            )}
            {metadata}
            {data &&
              ((data.source.origin.kind === "file" && data.source.origin.sha256) ||
                data.source.origin.kind === "image-transcription") && (
                <a
                  className="justify-self-start text-brand-text underline"
                  download
                  href={`/api/sources/${encodeURIComponent(data.source.id)}/original?revision=${data.source.revision}`}
                >
                  下载原件
                </a>
              )}
            {source.isPending && <Skeleton className="h-28 w-full" />}
            {retry}
            {data && (
              <article className="rounded-panel border border-edge bg-subtle p-4 leading-7 break-words whitespace-pre-wrap">
                {data.source.text.slice(0, data.location?.start ?? data.source.text.length)}
                {data.location && (
                  <>
                    <mark ref={mark} className="rounded-label bg-brand-soft py-0.5 text-brand-text">
                      {data.location.quote}
                    </mark>
                    {data.source.text.slice(data.location.end)}
                  </>
                )}
              </article>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
