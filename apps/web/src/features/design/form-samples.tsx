import { useState } from "react";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Combobox } from "../../components/ui/combobox.tsx";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { RadioGroup } from "../../components/ui/radio-group.tsx";
import { TagInput } from "../../components/ui/tag-input.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Separator } from "../../components/ui/separator.tsx";
import { Specimen, Section } from "./specimen.tsx";
const sampleStates = [
  { label: "默认", value: "default" },
  { label: "错误", value: "error" },
  { label: "禁用", value: "disabled" },
];
const jobs = [
  { value: "design", label: "产品设计师" },
  { value: "frontend", label: "前端开发工程师" },
  {
    value: "platform",
    label: "高级设计系统工程师（跨产品平台与基础体验团队，负责组件库与无障碍规范）",
  },
  { value: "closed", label: "已关闭的岗位", disabled: true },
];
const stages = [
  { value: "draft", label: "准备中" },
  { value: "sent", label: "已投递" },
  { value: "archived", label: "已归档", disabled: true },
];
export function FormSamples() {
  const [textState, setTextState] = useState("default");
  const inputDisabled = textState === "disabled";
  const inputError = textState === "error";
  const [tags, setTags] = useState(["交互设计", "设计系统", "用户研究", "Figma", "原型设计"]);
  const [state, setState] = useState("default");
  const disabled = state === "disabled";
  const error = state === "error" ? "请选择有效的岗位" : "";
  const [stage, setStage] = useState("draft");
  return (
    <Section title="表单与选择" id="forms">
      <Card
        heading="文本输入"
        divided
        action={
          <SegmentedControl
            label="文本示例状态"
            options={sampleStates}
            value={textState}
            onValueChange={setTextState}
          />
        }
      >
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="岗位名称" error={inputError ? "请输入岗位名称" : ""}>
              {(props) => <Input disabled={inputDisabled} {...props} placeholder="输入岗位名称" />}
            </Field>
            <Field label="来源" description="从简历中提取">
              {(props) => <Input {...props} disabled value="旧简历" />}
            </Field>
          </div>
          <Field label="联系邮箱" error="请输入完整的邮箱地址">
            {(props) => (
              <Input {...props} type="email" disabled={inputDisabled} defaultValue="lin@" />
            )}
          </Field>
          <Field label="经历描述" error={inputError ? "请填写经历描述" : ""}>
            {(props) => (
              <Textarea
                disabled={inputDisabled}
                {...props}
                placeholder="记录职责与成果，输入时自动增高…"
              />
            )}
          </Field>
          <Field
            label="技能标签"
            error={inputError ? "请核对标签内容" : ""}
            description="回车或逗号添加，也可粘贴多个标签。"
          >
            {(props) => (
              <TagInput disabled={inputDisabled} {...props} value={tags} onValueChange={setTags} />
            )}
          </Field>
        </div>
      </Card>
      <Card
        heading="选项控件"
        divided
        action={
          <SegmentedControl
            label="选项示例状态"
            options={sampleStates}
            value={state}
            onValueChange={setState}
          />
        }
      >
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="目标岗位" error={error}>
              {(props) => (
                <Select disabled={disabled} {...props} options={jobs} placeholder="选择岗位" />
              )}
            </Field>
            <Field label="搜索岗位" error={error}>
              {(props) => (
                <Combobox disabled={disabled} {...props} options={jobs} placeholder="搜索并选择" />
              )}
            </Field>
          </div>
          <Specimen label="分段选择">
            <SegmentedControl
              disabled={disabled}
              label="投递阶段"
              value={stage}
              onValueChange={setStage}
              options={stages}
            />
          </Specimen>
          <Separator />
          <div className="grid grid-cols-2 gap-3">
            <Specimen label="复选框">
              <div className="grid gap-2">
                {["已选择", "未选择", "部分选择", "不可用"].map((label, i) => (
                  <label key={label} className="flex items-center gap-2">
                    <Checkbox
                      defaultChecked={i === 2 ? "indeterminate" : i === 0}
                      disabled={disabled || i === 3}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </Specimen>
            <Specimen label="单选组">
              <RadioGroup
                disabled={disabled}
                aria-label="单选阶段"
                options={stages}
                defaultValue="draft"
              />
            </Specimen>
          </div>
          <Separator />
          <Specimen label="开关">
            {["开启", "关闭", "禁用"].map((label, i) => (
              <label key={label} className="mr-2 inline-flex items-center gap-2">
                <Switch defaultChecked={i === 0} disabled={disabled || i === 2} />
                {label}
              </label>
            ))}
          </Specimen>
        </div>
      </Card>
    </Section>
  );
}
