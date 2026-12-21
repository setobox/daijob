import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import type { MotionPreference } from "../../design/motion/index.ts";

const options: readonly { value: MotionPreference; label: string }[] = [
  { value: "auto", label: "跟随系统" },
  { value: "reduced", label: "减弱" },
  { value: "full", label: "完整" },
];

export function MotionControl({
  value,
  onChange,
}: {
  value: MotionPreference;
  onChange: (next: MotionPreference) => void;
}) {
  return (
    <SegmentedControl label="动效偏好" options={options} value={value} onValueChange={onChange} />
  );
}
