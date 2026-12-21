import { ArrowRight, BookOpen, BriefcaseBusiness, Files, LibraryBig } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "../../components/ui/button.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { cn } from "../../lib/class-name.ts";
import { readPreference, writePreference } from "../../lib/preferences.ts";

const steps = [
  {
    icon: LibraryBig,
    name: "录入经历",
    title: "添加第一条经历",
    text: "有旧简历的话，可以导入后逐条核对。也可以点「手动新建」，先记下最近做的一个项目。",
    path: "/facts",
    action: "前往事实库",
  },
  {
    icon: BriefcaseBusiness,
    name: "对照 JD",
    title: "看看岗位要求和哪些经历有关",
    text: "粘贴岗位描述后，每条要求下会列出相关的项目和技能。再添加一个岗位，就能用同一批经历对照另一份 JD。",
    path: "/jobs?new=1",
    action: "添加目标岗位",
  },
  {
    icon: Files,
    name: "选项目与同步",
    title: "这份简历里放哪些项目？",
    text: "关联岗位后，可以自己勾选项目，也可以让 AI 推荐。以后在事实库里改了内容，点「同步经历」就能选要更新的简历。",
    path: "/resumes",
    action: "前往简历",
  },
] as const;

const preference = "daijob.guide-dismissed";
export function GettingStarted({
  actions,
  onClose,
}: {
  actions?: ReactNode;
  onClose?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const step = steps[index] ?? steps[0];
  function finish() {
    writePreference(preference, "true");
    onClose?.();
  }
  return (
    <section aria-label="入门引导" className="@container/guide">
      <div className="flex items-center justify-between gap-2 border-b border-edge pb-3">
        <div className="grid flex-1 grid-cols-3 items-center gap-1 @sm/guide:flex">
          {steps.map(({ name, icon: Icon }, i) => (
            <button
              key={name}
              type="button"
              data-dialog-initial={i === 0 ? "" : undefined}
              aria-current={i === index ? "step" : undefined}
              onClick={() => setIndex(i)}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-control px-1 py-2 text-xs font-medium transition-colors @lg/guide:px-3 @lg/guide:text-sm",
                i === index ? "bg-brand-soft text-brand-text" : "text-muted hover:bg-subtle",
              )}
            >
              <Icon className="hidden size-4 @lg/guide:block" />
              {name}
            </button>
          ))}
        </div>
        <span className="hidden text-xs tabular-nums text-muted @sm/guide:block">
          {index + 1} / {steps.length}
        </span>
      </div>
      <div className="py-6 @xl/guide:py-10">
        <div aria-live="polite">
          <h3 className="text-xl font-semibold tracking-tight @lg/guide:text-2xl">{step.title}</h3>
          <p className="mt-2 min-h-24 max-w-140 leading-6 text-muted @lg/guide:min-h-18">
            {step.text}
          </p>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {index === 0 && actions ? (
            actions
          ) : (
            <Button asChild>
              <Link to={step.path} onClick={finish}>
                {step.action}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-edge pt-3">
        <a
          className="inline-flex items-center gap-1.5 text-xs text-brand-text hover:underline"
          href="/docs/start.html"
          target="_blank"
          rel="noreferrer"
        >
          <BookOpen className="size-4" />
          使用手册
        </a>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={finish}>
            {index === steps.length - 1 ? "完成引导" : "跳过引导"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIndex((index + 1) % steps.length)}
          >
            {index === steps.length - 1 ? "回到开头" : "下一步"}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function FirstVisit({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(() => readPreference(preference) === "true");
  const heading = "还没有录入经历";
  if (hidden)
    return (
      <div className="mt-empty-offset">
        <EmptyState
          icon={LibraryBig}
          heading={heading}
          description="导入旧简历，或手动添加一条工作或项目经历。"
          action={
            <div className="grid justify-items-center gap-3">
              <div className="flex flex-wrap justify-center gap-2">{children}</div>
              <Button variant="ghost" size="sm" onClick={() => setHidden(false)}>
                重看引导
              </Button>
            </div>
          }
        />
      </div>
    );
  return (
    <div className="mx-auto mt-8 max-w-192 @2xl:mt-24">
      <h2 className="sr-only">{heading}</h2>
      <GettingStarted actions={children} onClose={() => setHidden(true)} />
    </div>
  );
}
