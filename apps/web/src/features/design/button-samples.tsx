import { useState } from "react";
import { Bookmark, Copy, Plus, SlidersHorizontal } from "lucide-react";
import { Button, type ButtonProps } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Card } from "../../components/ui/card.tsx";
import { Separator } from "../../components/ui/separator.tsx";
import { showSuccess } from "../../components/ui/toast.tsx";
import { Specimen } from "./specimen.tsx";
const variants = [
  { value: "primary", label: "主要按钮" },
  { value: "secondary", label: "次要按钮" },
  { value: "ghost", label: "辅助按钮" },
  { value: "danger", label: "危险按钮" },
] as const;
const hoverClasses = {
  primary: "bg-action-hover",
  secondary: "bg-subtle",
  ghost: "bg-subtle text-ink",
  danger: "bg-danger-action-hover",
};
export function ButtonSamples() {
  const [variant, setVariant] = useState<NonNullable<ButtonProps["variant"]>>("primary");
  const reportSuccess = () => showSuccess("操作已完成");
  return (
    <Card heading="按钮" divided>
      <div className="grid gap-4">
        <Specimen label="用途">
          {variants.map((item) => (
            <Button
              key={item.value}
              variant={item.value}
              aria-pressed={variant === item.value}
              onClick={() => setVariant(item.value)}
            >
              {item.value === "primary" && <Plus className="size-4" />}
              {item.label}
            </Button>
          ))}
        </Specimen>
        <Specimen label={`${variants.find((item) => item.value === variant)?.label} · 交互状态`}>
          <Button variant={variant} onClick={reportSuccess}>
            默认
          </Button>
          <Button variant={variant} className={hoverClasses[variant]} onClick={reportSuccess}>
            悬停
          </Button>
          <Button
            variant={variant}
            className="outline-2 outline-offset-2 outline-focus"
            onClick={reportSuccess}
          >
            聚焦
          </Button>
          <Button variant={variant} disabled>
            禁用
          </Button>
          <Button variant={variant} loading>
            加载
          </Button>
        </Specimen>
        <Specimen label="尺寸与图标">
          {(["sm", "md", "lg"] as const).map((size, index) => (
            <Button key={size} variant="secondary" size={size} onClick={reportSuccess}>
              {["小", "标准", "大"][index]}
            </Button>
          ))}
          <Separator vertical />
          <IconButton size="icon-sm" aria-label="复制" onClick={reportSuccess}>
            <Copy className="size-3.5" />
          </IconButton>
          <IconButton aria-label="收藏" onClick={reportSuccess}>
            <Bookmark className="size-4" />
          </IconButton>
          <IconButton size="icon-lg" aria-label="筛选" onClick={reportSuccess}>
            <SlidersHorizontal className="size-5" />
          </IconButton>
          <Button asChild size="sm" variant="ghost">
            <a href="#forms">查看表单</a>
          </Button>
        </Specimen>
      </div>
    </Card>
  );
}
