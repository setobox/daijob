import { importExtensions, importFileCount } from "@daijob/core/schema";
import { FileImage, FileText, UploadCloud, X } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
export type ImportFile = { key: number; file: File };

export function ImportFilePicker({
  files,
  addFiles,
  removeFile,
}: {
  files: ImportFile[];
  addFiles: (files: File[]) => void;
  removeFile: (key: number) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="grid justify-items-center gap-2 rounded-feature border border-dashed border-control-edge bg-subtle px-4 py-6 text-center">
        <span className="grid size-10 place-items-center rounded-panel bg-brand-soft text-brand-text">
          <UploadCloud aria-hidden className="size-5" />
        </span>
        <p className="font-medium">将简历拖到这里</p>
        <p className="text-xs text-muted">
          PDF、Word（.docx）、PNG、JPG、WebP、TXT、MD · 每个文件 ≤ 20 MB
        </p>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          aria-label="选择简历文件"
          accept={importExtensions.join(",")}
          onChange={(event) => {
            addFiles(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }}
        />
        <Button variant="secondary" className="mt-1" onClick={() => picker.current?.click()}>
          选择文件
        </Button>
      </div>
      {files.length > 0 && (
        <ul aria-label="已选文件" className="mt-3 grid max-h-48 gap-2 overflow-auto">
          {files.map(({ file, key }) => {
            const Icon = /\.(png|jpe?g|webp)$/i.test(file.name) ? FileImage : FileText;
            return (
              <li
                key={key}
                className="flex items-center gap-3 rounded-panel border border-edge p-2 pl-3"
              >
                <Icon aria-hidden className="size-4 shrink-0 text-brand-text" />
                <span title={file.name} className="min-w-0 flex-1 truncate">
                  {file.name}
                </span>
                <span className="shrink-0 text-xs text-muted">{fileSize(file.size)}</span>
                <IconButton
                  aria-label={`移除 ${file.name}`}
                  size="icon-sm"
                  onClick={() => removeFile(key)}
                >
                  <X className="size-4" />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      {files.length >= importFileCount && (
        <p className="mt-2 text-xs text-muted">每批最多 {importFileCount} 个文件</p>
      )}
    </>
  );
}
