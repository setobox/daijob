import type { FactDraft, FactEntry } from "@daijob/core/schema";
import {
  Award,
  BriefcaseBusiness,
  Code2,
  GraduationCap,
  Layers3,
  Target,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Skeleton } from "../../components/ui/skeleton.tsx";

export const factGroups = [
  { id: "personal", type: "personal", title: "基本信息", icon: UserRound },
  { id: "target", type: "personal", title: "求职意向", icon: Target },
  { id: "employment", type: "employment", title: "工作经历", icon: BriefcaseBusiness },
  { id: "project", type: "project", title: "项目经历", icon: Layers3 },
  { id: "skill", type: "skill", title: "专业技能", icon: Code2 },
  { id: "education", type: "education", title: "教育经历", icon: GraduationCap },
  { id: "certificate", type: "certificate", title: "资格证书", icon: Award },
] satisfies { id: string; type: FactDraft["type"]; title: string; icon: typeof UserRound }[];

export type Group = (typeof factGroups)[number];
export type FactRow = { id: string; entry?: FactEntry; draft: FactDraft };

export function groupOf(draft: FactDraft) {
  return draft.type === "personal" && draft.fields.field === "targetRole" ? "target" : draft.type;
}

export function factOrder(a: FactDraft, b: FactDraft) {
  const date = (draft: FactDraft) =>
    draft.fields.current === "yes"
      ? "9999-12"
      : (draft.fields.end || draft.fields.start || "").replaceAll(".", "-");
  return date(b).localeCompare(date(a));
}

export function useCurrentGroup(ids: string[]) {
  const [current, setCurrent] = useState("");
  const destination = useRef<string | undefined>(undefined);
  const key = ids.join(",");
  useEffect(() => {
    const sections = key
      .split(",")
      .map((id) => document.getElementById(`facts-${id}`))
      .filter((section) => section !== null);
    const refresh = () => {
      if (destination.current) return;
      const section =
        sections.findLast((el) => el.getBoundingClientRect().top <= 100) ?? sections[0];
      setCurrent(section?.id ?? "");
    };
    const release = () => {
      destination.current = undefined;
    };
    release();
    refresh();
    window.addEventListener("scroll", refresh, { passive: true });
    window.addEventListener("resize", refresh);
    window.addEventListener("scrollend", release);
    window.addEventListener("wheel", release, { passive: true });
    window.addEventListener("touchstart", release, { passive: true });
    return () => {
      window.removeEventListener("scroll", refresh);
      window.removeEventListener("resize", refresh);
      window.removeEventListener("scrollend", release);
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchstart", release);
    };
  }, [key]);
  return {
    current,
    select: (id: string) => {
      destination.current = id;
      setCurrent(id);
    },
  };
}

export function GroupNavigation({
  groups,
  current,
  onSelect,
}: {
  groups: { group: (typeof factGroups)[number]; count: number }[];
  current: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav aria-label="事实分组" className="facts-directory">
      <select
        aria-label="跳转到分组"
        value=""
        className="ui-control md:hidden"
        onChange={(event) => onSelect(event.target.value)}
      >
        <option disabled value="">
          跳转到分组
        </option>
        {groups.map(({ group, count }) => (
          <option value={group.id} key={group.id}>
            {group.title}（{count}）
          </option>
        ))}
      </select>
      <ul className="hidden gap-1 md:grid">
        {groups.map(({ group, count }) => (
          <li key={group.id}>
            <button
              type="button"
              aria-current={current === `facts-${group.id}` ? "location" : undefined}
              className="flex min-h-9 w-full items-center gap-2 rounded-control px-2.5 text-left text-muted hover:bg-subtle aria-[current=location]:bg-brand-soft aria-[current=location]:font-medium aria-[current=location]:text-brand-text"
              onClick={() => onSelect(group.id)}
            >
              <group.icon aria-hidden className="size-4 shrink-0" />
              <span className="flex-1">{group.title}</span>
              <span className="text-xs">{count}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function FactGroup({
  group,
  count,
  add,
  children,
}: {
  group: Group;
  count: number;
  add: () => void;
  children: ReactNode;
}) {
  return (
    <section
      id={`facts-${group.id}`}
      className="scroll-mt-20 md:scroll-mt-6"
      aria-labelledby={`facts-label-${group.id}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2
          id={`facts-label-${group.id}`}
          className="flex items-center gap-2 text-base font-semibold"
        >
          {group.title}
          <span className="text-xs font-normal tabular-nums text-muted">{count}</span>
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="text-brand-text"
          aria-label={`添加${group.title}`}
          onClick={add}
        >
          添加
        </Button>
      </div>
      <div className="min-w-0 divide-y divide-edge rounded-panel border border-edge bg-panel">
        {children}
      </div>
    </section>
  );
}

export function FactLibrarySkeleton() {
  return (
    <div role="status" aria-label="正在读取事实" className="facts-layout">
      <Skeleton className="hidden h-64 w-full md:block" />
      <div className="grid gap-4">
        <Skeleton className="h-4 w-24" />
        <div className="divide-y divide-edge rounded-panel border border-edge bg-panel">
          {[1, 2, 3].map((item) => (
            <div key={item} className="grid gap-3 px-4 py-3">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="w-3/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
