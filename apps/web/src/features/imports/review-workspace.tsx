import type { FactLibrary, ImportReviewView, ImportSubmissionSchema } from "@daijob/core/schema";
import { ArrowLeft, CheckCheck, ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { z } from "zod";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Dialog } from "../../components/ui/dialog.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { useReviewDecisions } from "./use-review-decisions.ts";
import { ImportFactFields } from "./import-fact-fields.tsx";
import { ImportSourcePane } from "./import-source.tsx";
import { ReviewCard } from "./review-card.tsx";
import "./review.css";

export function ReviewWorkspace({
  view,
  library,
  save,
  error,
  isSaving,
  notice,
  manual,
  onRefresh,
}: {
  view: ImportReviewView;
  library: FactLibrary;
  save: (input: z.infer<typeof ImportSubmissionSchema>) => void;
  error: string;
  isSaving: boolean;
  onRefresh?: (() => void) | undefined;
  notice?: ReactNode;
  manual?: ((source: ImportReviewView["documents"][number] | undefined) => ReactNode) | undefined;
}) {
  const { documents, questions, revision } = view;
  const {
    groups,
    rows,
    source,
    setSourceId,
    decisions,
    editor,
    setEditor,
    acknowledged,
    setAcknowledged,
    hint,
    list,
    active,
    accepted,
    rejected,
    pending,
    select,
    decide,
    resetDecision,
    edit,
    chooseEditResolution,
    acceptAll,
  } = useReviewDecisions(view, isSaving);

  return (
    <div className="import-review">
      <div className="pt-4">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/facts">
            <ArrowLeft className="size-4" /> 返回事实库
          </Link>
        </Button>
      </div>
      <Page
        title="核对导入内容"
        action={
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" className="text-sm text-muted">
              待核对 {pending} · 已接受 {accepted} · 已拒绝 {rejected}
            </p>
            <Button
              loading={isSaving}
              disabled={
                revision === null ||
                !rows.length ||
                !!pending ||
                (questions.length > 0 && !acknowledged)
              }
              onClick={() => {
                if (revision !== null)
                  save({ revision, decisions: Array.from(decisions.values()), acknowledged });
              }}
            >
              <ListChecks className="size-4" /> 确认入库（{accepted}）
            </Button>
          </div>
        }
      >
        <div className="import-review-layout">
          <ImportSourcePane
            documents={documents}
            selectedId={source?.id ?? ""}
            setSelectedId={setSourceId}
            citations={active?.citations ?? []}
          />
          <div ref={list} className="import-review-list grid min-w-0 content-start gap-4">
            {notice}
            {manual?.(source)}
            {questions.length > 0 && (
              <section
                aria-label="缺少依据的内容"
                className="grid gap-2 rounded-panel bg-warning-soft p-4 text-warning"
              >
                <p className="font-semibold">缺少依据的内容</p>
                <ul className="list-disc pl-5">
                  {questions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ul>
                {rows.length > 0 && (
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={acknowledged}
                      onCheckedChange={(checked) => setAcknowledged(checked === true)}
                    />{" "}
                    我已查看，这些内容不入库
                  </label>
                )}
              </section>
            )}
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
                <p className="hidden flex-wrap items-center gap-2 text-xs text-muted md:flex">
                  <Kbd>J</Kbd>
                  <Kbd>K</Kbd> 移动 <Kbd>A</Kbd> 接受 <Kbd>R</Kbd> 拒绝 <Kbd>E</Kbd> 编辑
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pending || isSaving}
                  onClick={acceptAll}
                >
                  <CheckCheck className="size-4" /> 全部接受
                </Button>
              </div>
            )}
            {hint && (
              <p role="status" className="text-sm text-warning">
                {hint}
              </p>
            )}
            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-control bg-danger-soft p-3 text-danger"
              >
                <p>{error}</p>
                {onRefresh && (
                  <Button variant="secondary" size="sm" loading={isSaving} onClick={onRefresh}>
                    重新检查重复
                  </Button>
                )}
              </div>
            )}
            {groups.map(({ id, title, items, icon: Icon }) => (
              <section key={id} aria-label={title} className="grid gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Icon aria-hidden className="size-4 text-muted" /> {title}{" "}
                  <span className="text-xs font-normal text-muted">{items.length}</span>
                </h2>
                {items.map((item) => (
                  <ReviewCard
                    key={item.id}
                    suggestion={item}
                    library={library}
                    active={item.id === active?.id}
                    select={() => select(item)}
                    decision={decisions.get(item.id)}
                    onDecision={decide}
                    onReset={() => resetDecision(item.id)}
                    onEdit={() => edit(item)}
                  />
                ))}
              </section>
            ))}
          </div>
        </div>
        <Dialog
          title="编辑待确认条目"
          width="wide"
          open={!!editor}
          onOpenChange={(open) => {
            if (!open) setEditor(undefined);
          }}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditor(undefined)}>
                取消
              </Button>
              <Button type="submit" form="import-review-edit" disabled={editor?.choosing}>
                修改后接受
              </Button>
            </>
          }
        >
          {editor?.choosing ? (
            <div className="grid gap-3">
              <p className="text-muted">这条记录可能重复。先选保留两条或合并，再编辑内容。</p>
              {rows
                .find(({ id }) => id === editor.id)
                ?.duplicates.map((match) => (
                  <Button
                    key={match.id}
                    variant="secondary"
                    className="h-auto min-w-0 whitespace-normal break-words"
                    onClick={() => chooseEditResolution(match.id)}
                  >
                    合并到 {match.title}
                  </Button>
                ))}
              <Button variant="secondary" onClick={() => chooseEditResolution(null)}>
                保留两条
              </Button>
            </div>
          ) : (
            editor && (
              <form
                id="import-review-edit"
                onSubmit={(event) => {
                  event.preventDefault();
                  decide({
                    id: editor.id,
                    action: "accept",
                    draft: editor.draft,
                    ...(editor.mergeId && { mergeId: editor.mergeId }),
                  });
                  setEditor(undefined);
                }}
              >
                <ImportFactFields
                  library={library}
                  draft={editor.draft}
                  setDraft={(draft) => setEditor({ ...editor, draft })}
                />
              </form>
            )
          )}
        </Dialog>
      </Page>
    </div>
  );
}
