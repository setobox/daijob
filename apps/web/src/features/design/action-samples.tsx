import { ButtonSamples } from "./button-samples.tsx";
import { Badge } from "../../components/ui/badge.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Separator } from "../../components/ui/separator.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Specimen, Section } from "./specimen.tsx";
const badges = [
  ["neutral", "草稿"],
  ["brand", "已选"],
  ["success", "已同步"],
  ["warning", "待核对"],
  ["danger", "失败"],
  ["info", "提示"],
] as const;
export function ActionSamples() {
  return (
    <Section id="actions" title="操作与状态">
      <ButtonSamples />
      <Card heading="状态与标记" divided>
        <div className="grid gap-4">
          <Specimen label="语义标签">
            {badges.map(([tone, label]) => (
              <Badge key={tone} tone={tone}>
                {label}
              </Badge>
            ))}
          </Specimen>
          <Specimen label="状态指示">
            {badges.map(([tone, label]) => (
              <Badge key={tone} tone={tone} dot>
                {label}
              </Badge>
            ))}
          </Specimen>
          <Separator />
          <div className="grid grid-cols-3 gap-3">
            {["默认", "悬停", "聚焦"].map((state, i) => (
              <Specimen key={state} label={state}>
                <Input
                  aria-label={state + "状态示例"}
                  readOnly
                  value="输入框"
                  className={
                    ["", "border-muted", "border-focus outline-2 outline-offset-2 outline-focus"][i]
                  }
                />
              </Specimen>
            ))}
          </div>
        </div>
      </Card>
    </Section>
  );
}
