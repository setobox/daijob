import type { ImportDocument, SourceCitation } from "@daijob/core/schema";
import { Download, FileText, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Select } from "../../components/ui/select.tsx";
import { sourceFilePath } from "./import-api.ts";

export function ImportSourcePane({
  documents,
  selectedId,
  setSelectedId,
  citations,
}: {
  documents: ImportDocument[];
  selectedId: string;
  setSelectedId: (id: string) => void;
  citations: SourceCitation[];
}) {
  const [zoom, setZoom] = useState(100);
  const mark = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const source = documents.find(({ id }) => id === selectedId) ?? documents[0];
  const citation = source && citations.find((ref) => ref.source.id === source.id);
  useEffect(() => {
    const pane = scroller.current;
    if (!pane) return;
    const offset = mark.current
      ? pane.scrollTop +
        mark.current.getBoundingClientRect().top -
        pane.getBoundingClientRect().top -
        pane.clientHeight / 3
      : 0;
    pane.scrollTo?.({ top: Math.max(0, offset), behavior: "instant" });
  }, [source?.id, citation, zoom]);

  return (
    <section
      aria-label="来源原文"
      className="import-source flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel border border-edge bg-panel"
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-edge px-4 py-2">
        <FileText aria-hidden className="size-4 shrink-0 text-brand-text" />
        <div className="min-w-24 flex-1">
          {source && documents.length > 1 ? (
            <Select
              aria-label="选择原文"
              value={source.id}
              onValueChange={setSelectedId}
              options={documents.map(({ id, name }) => ({ value: id, label: name }))}
            />
          ) : (
            <h2 title={source?.name} className="truncate text-sm font-semibold">
              {source?.name ?? "来源原文"}
            </h2>
          )}
        </div>
        <div aria-label="预览缩放" className="flex shrink-0 items-center">
          <IconButton
            size="icon-sm"
            aria-label="缩小预览"
            disabled={zoom <= 75}
            onClick={() => setZoom(zoom - 25)}
          >
            <Minus className="size-4" />
          </IconButton>
          <span className="w-9 text-center text-xs text-muted tabular-nums">{zoom}%</span>
          <IconButton
            size="icon-sm"
            aria-label="放大预览"
            disabled={zoom >= 200}
            onClick={() => setZoom(zoom + 25)}
          >
            <Plus className="size-4" />
          </IconButton>
        </div>
        {source?.attachment && (
          <Button asChild size="sm" variant="ghost">
            <a
              className="whitespace-nowrap max-sm:px-1"
              aria-label="下载原件"
              href={sourceFilePath(source.id)}
              download={source.name}
            >
              <Download className="size-4" /> <span className="hidden sm:inline">下载原件</span>
            </a>
          </Button>
        )}
      </header>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto p-5">
        {source ? (
          <>
            {source.attachment === "image" && (
              <img
                alt={`原始截图：${source.name}`}
                src={sourceFilePath(source.id)}
                className="mb-4 max-w-none rounded-control"
                style={{ width: `${zoom}%` }}
              />
            )}
            {source.text && (
              <article
                className="mx-auto max-w-160 leading-[1.8] wrap-anywhere whitespace-pre-wrap"
                style={{ fontSize: `${(14 * zoom) / 100}px` }}
              >
                {source.attachment === "image" && (
                  <h3 className="mb-3 text-xs font-semibold text-muted">截图文字</h3>
                )}
                {citation ? (
                  <>
                    {source.text.slice(0, citation.start)}
                    <mark
                      ref={mark}
                      className="rounded-label bg-brand-soft font-medium text-brand-text"
                    >
                      {citation.quote}
                    </mark>
                    {source.text.slice(citation.end)}
                  </>
                ) : (
                  source.text
                )}
              </article>
            )}
            {!source.text && source.attachment !== "image" && (
              <p className="text-muted">这份原文没有可显示的文字。</p>
            )}
          </>
        ) : (
          <p className="text-muted">没有已保存的原文。</p>
        )}
      </div>
    </section>
  );
}
