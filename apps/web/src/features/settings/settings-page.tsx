import { BookOpen, History, Route } from "lucide-react";
import { useState } from "react";
import packageInfo from "../../../package.json";
import { Dialog } from "../../components/ui/dialog.tsx";
import { GettingStarted } from "../guide/getting-started.tsx";
import { ImportConnection } from "./import-connection.tsx";
import { useSearchParams, Link } from "react-router";
import { z } from "zod";
import type { Theme } from "../../app/theme.ts";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import type { MotionPreference } from "../../design/motion/index.ts";
import { AgentConnection } from "../agent/agent-connection.tsx";
import { MotionControl } from "./motion-control.tsx";
import { ThemeControl } from "./theme-control.tsx";

export function SettingsPage({
  theme,
  onThemeChange,
  motionPreference,
  onMotionChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  motionPreference: MotionPreference;
  onMotionChange: (next: MotionPreference) => void;
}) {
  const [params] = useSearchParams();
  const [guideOpen, setGuideOpen] = useState(false);
  const importId = z.uuid().safeParse(params.get("import"));
  const returnPath = importId.success ? `/facts/import/${encodeURIComponent(importId.data)}` : null;

  return (
    <Page
      title="设置"
      action={
        returnPath ? (
          <Button asChild variant="secondary">
            <Link to={returnPath}>返回导入核对</Link>
          </Button>
        ) : (
          <span className="text-xs font-medium text-muted">Daijob v{packageInfo.version}</span>
        )
      }
    >
      <div className="grid max-w-208 grid-cols-1 gap-6 pt-4">
        <nav
          aria-label="使用帮助"
          className="grid grid-cols-3 items-center gap-1 @sm:flex @sm:gap-2 [&>*]:min-w-0 [&>*]:flex-col [&>*]:gap-1.5 [&>*]:px-1 [&>*]:py-2 [&>*]:text-xs @sm:[&>*]:flex-row @sm:[&>*]:gap-2 @sm:[&>*]:px-3 @sm:[&>*]:text-sm"
        >
          <Dialog
            open={guideOpen}
            onOpenChange={setGuideOpen}
            title="入门引导"
            width="wide"
            trigger={
              <Button variant="ghost" className="[&>span]:flex-col @sm:[&>span]:flex-row">
                <Route className="size-4" />
                重看引导
              </Button>
            }
          >
            <GettingStarted onClose={() => setGuideOpen(false)} />
          </Dialog>
          <Button variant="ghost" asChild>
            <a href="/docs/index.html" target="_blank" rel="noreferrer">
              <BookOpen className="size-4" />
              使用手册
            </a>
          </Button>
          <Button variant="ghost" asChild>
            <a href="/docs/changelog.html" target="_blank" rel="noreferrer">
              <History className="size-4" />
              更新记录
            </a>
          </Button>
        </nav>
        {returnPath && <ImportConnection initiallyOpen />}
        <section aria-labelledby="appearance" className="grid gap-1">
          <h2 id="appearance" className="text-base font-semibold">
            外观与动效
          </h2>
          <div className="mt-1 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-edge py-3">
            <span id="theme-label" className="font-medium">
              主题
            </span>
            <ThemeControl theme={theme} onThemeChange={onThemeChange} />
          </div>
          <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-edge py-3">
            <div>
              <span className="font-medium">界面动效</span>
              <p className="text-xs text-muted">减弱模式下保留加载指示器，关闭位移与展开过渡</p>
            </div>
            <MotionControl value={motionPreference} onChange={onMotionChange} />
          </div>
        </section>

        <section aria-labelledby="agent-section" className="grid gap-3">
          <div>
            <h2 id="agent-section" className="text-base font-semibold">
              智能体
            </h2>
            <p className="mt-0.5 text-xs text-muted">用于助手对话、拆解岗位和定制简历。</p>
          </div>
          <div className="rounded-panel border border-edge bg-panel p-4">
            <AgentConnection />
          </div>
        </section>

        {!returnPath && <ImportConnection initiallyOpen={false} />}
        <section aria-labelledby="local-data" className="grid gap-2">
          <h2 id="local-data" className="text-base font-semibold">
            本机数据与隐私
          </h2>
          <div className="rounded-panel border border-edge bg-subtle/60 p-4 text-xs leading-relaxed text-muted">
            <p>
              经历、岗位和简历保存在本机（默认
              ~/.daijob）。备份时请保留数据库、附件、岗位与简历文件。
            </p>
            <p className="mt-1">
              助手密钥在本机加密保存。调用模型时，请求内容会发送到所选服务。
              <a
                className="text-brand-text hover:underline"
                href="/docs/privacy.html"
                target="_blank"
                rel="noreferrer"
              >
                查看数据与备份说明
              </a>
            </p>
          </div>
        </section>
      </div>
    </Page>
  );
}
