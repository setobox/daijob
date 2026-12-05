import { useId, useState } from "react";
import { Ellipsis, FolderOpen, Info, PanelsTopLeft, Trash2 } from "lucide-react";
import { AlertDialog } from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Dialog, DialogClose } from "../../components/ui/dialog.tsx";
import { DropdownMenu } from "../../components/ui/dropdown-menu.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { Popover } from "../../components/ui/popover.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { Tabs } from "../../components/ui/tabs.tsx";
import { showError, showSuccess, showUndo } from "../../components/ui/toast.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Section, Specimen } from "./specimen.tsx";
export function SurfaceSamples({ openAssistant }: { openAssistant: () => void }) {
  const [included, setIncluded] = useState(true);
  const [isEditorOpen, setEditorOpen] = useState(false);
  const [label, setLabel] = useState("设计系统");
  const formId = useId();
  function undoSample() {
    setIncluded(false);
    showUndo("已移除示例标签", () => {
      setIncluded(true);
      showSuccess("已恢复示例标签");
    });
  }
  return (
    <Section title="浮层与反馈" id="surfaces">
      <Card heading="浮层" divided>
        <div className="grid gap-4">
          <Specimen label="对话框与抽屉">
            <Dialog
              title="编辑标签"
              description="标签用于整理和筛选职业事实。"
              open={isEditorOpen}
              onOpenChange={setEditorOpen}
              trigger={<Button variant="secondary">打开对话框</Button>}
              footer={
                <>
                  <DialogClose asChild>
                    <Button variant="secondary">取消</Button>
                  </DialogClose>
                  <Button type="submit" form={formId}>
                    保存
                  </Button>
                </>
              }
            >
              <form
                id={formId}
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = new FormData(event.currentTarget).get("name");
                  if (typeof name !== "string" || !name.trim()) return;
                  setLabel(name.trim());
                  setEditorOpen(false);
                  showSuccess("已保存标签");
                }}
              >
                <Field label="标签名称">
                  {(props) => (
                    <Input {...props} name="name" defaultValue={label} required maxLength={40} />
                  )}
                </Field>
              </form>
            </Dialog>
            <AlertDialog
              title="移除示例标签？"
              description="标签将从这组示例中移除。你可以在通知中撤销。"
              trigger={
                <Button variant="secondary" disabled={!included}>
                  <Trash2 className="size-4" />
                  危险确认
                </Button>
              }
              confirmLabel="移除标签"
              onConfirm={undoSample}
            />
            <Button variant="secondary" onClick={openAssistant}>
              <PanelsTopLeft className="size-4" />
              打开抽屉
            </Button>
          </Specimen>
          <Specimen label="弹出层与菜单">
            <Popover
              label="来源说明"
              trigger={
                <Button variant="ghost">
                  <Info className="size-4" />
                  来源说明
                </Button>
              }
            >
              <p className="text-sm">标签来源于经历、项目和技能。</p>
            </Popover>
            <DropdownMenu
              label="标签操作"
              trigger={
                <Button variant="ghost">
                  <Ellipsis className="size-4" />
                  更多操作
                </Button>
              }
              items={[
                { label: "查看来源", onSelect: () => showSuccess("来源于旧简历") },
                { label: "重命名", disabled: true, onSelect: () => {} },
                { label: "移除标签", danger: true, onSelect: undoSample, disabled: !included },
              ]}
            />
          </Specimen>
          <Specimen label="操作通知">
            <Button size="sm" variant="secondary" onClick={() => showSuccess("已更新标签")}>
              成功通知
            </Button>
            <Button size="sm" variant="secondary" onClick={() => showError("更新失败，请重试")}>
              失败通知
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={included ? undoSample : () => setIncluded(true)}
            >
              {included ? "可撤销通知" : "恢复示例标签"}
            </Button>
          </Specimen>
        </div>
      </Card>
      <Card heading="内容与加载" divided>
        <Tabs
          label="内容状态"
          defaultValue="empty"
          items={[
            {
              value: "empty",
              label: "空状态",
              content: (
                <EmptyState
                  icon={FolderOpen}
                  heading="还没有标签"
                  description="为职业事实添加标签，方便之后筛选。"
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => showSuccess("已添加示例标签")}
                    >
                      添加标签
                    </Button>
                  }
                />
              ),
            },
            {
              value: "loading",
              label: "加载中",
              content: (
                <div className="grid gap-3 py-4">
                  <Spinner />
                  <Skeleton className="w-2/3" />
                  <Skeleton className="w-3/4" />
                  <Skeleton className="w-1/2" />
                </div>
              ),
            },
            { value: "disabled", label: "不可用", content: null, disabled: true },
          ]}
        />
      </Card>
    </Section>
  );
}
