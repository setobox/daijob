import { Sheet } from "../components/ui/sheet.tsx";
import { CommandPalette } from "./command-palette.tsx";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BriefcaseBusiness, Files, Plus } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes, useLocation, useMatch } from "react-router";
import { z } from "zod";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Page } from "../components/empty-page.tsx";
import { Button } from "../components/ui/button.tsx";
import { showComingSoon, ToastViewport } from "../components/ui/toast.tsx";
import { TooltipProvider } from "../components/ui/tooltip.tsx";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { ServiceWarning, WorkbenchPage } from "../features/workbench/workbench-page.tsx";
import { readPreference, writePreference } from "../lib/preferences.ts";
import { useServiceHealth } from "../lib/use-service-health.ts";
import { useShortcuts } from "../lib/use-shortcuts.ts";
import { AssistantDrawer } from "./assistant-drawer.tsx";
import { Sidebar } from "./sidebar.tsx";
import { useTheme } from "./theme.ts";
import { ImportDialog } from "../features/imports/import-dialog.tsx";
import { ImportOverlay } from "../features/imports/import-overlay.tsx";
import { useImportFlow } from "../features/imports/use-import-flow.ts";

const DesignPage = import.meta.env.DEV
  ? lazy(() => import("../features/design/design-page.tsx"))
  : undefined;
const FactsPage = lazy(() =>
  import("../features/facts/facts-page.tsx").then(({ FactsPage }) => ({ default: FactsPage })),
);
const ImportReviewPage = lazy(() =>
  import("../features/imports/review-page.tsx").then(({ ImportReviewPage }) => ({
    default: ImportReviewPage,
  })),
);
const railKey = "daijob.sidebar-expanded";
const emptyPages = [
  {
    path: "/jobs",
    title: "岗位",
    icon: BriefcaseBusiness,
    heading: "还没有保存的岗位",
    description: "保存岗位描述，对照岗位要求和你的经历。",
    action: "添加岗位",
    actionIcon: Plus,
  },
  {
    path: "/resumes",
    title: "简历",
    icon: Files,
    heading: "还没有简历",
    description: "挑选相关经历，为目标岗位制作可投递的简历。",
    action: "新建简历",
    actionIcon: Plus,
  },
];

export function App() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <AppShell />
    </QueryClientProvider>
  );
}

function AppShell() {
  const [isExpanded, setExpanded] = useState(() => readPreference(railKey) === "true");
  const [isAssistantOpen, setAssistantOpen] = useState(false);
  const [dismissedErrorAt, setDismissedErrorAt] = useState(0);
  const health = useServiceHealth();
  const { theme, selectTheme } = useTheme();
  const [commandsOpen, setCommandsOpen] = useState(false);
  const imports = useImportFlow();
  const isReview = useMatch("/facts/import/:id");
  const imported = z.object({ imported: z.array(z.string()) }).safeParse(useLocation().state);
  useShortcuts({ isAssistantOpen, setAssistantOpen, commandsOpen, setCommandsOpen });

  function toggleSidebar() {
    const expanded = !isExpanded;
    writePreference(railKey, String(expanded));
    setExpanded(expanded);
  }

  return (
    <TooltipProvider>
      <Sheet open={isAssistantOpen} onOpenChange={setAssistantOpen}>
        <div className="flex min-h-dvh">
          <Sidebar
            openCommands={() => setCommandsOpen(true)}
            isExpanded={isExpanded}
            onToggle={toggleSidebar}
            serviceStatus={health.status}
            {...(imports.task && {
              importTask: imports.task.progress,
              openImport: () => imports.setOpen(true),
            })}
          />
          <main className="min-w-0 flex-1 px-gutter pb-8">
            <div className={isReview ? undefined : "mx-auto max-w-content"}>
              <Routes>
                <Route
                  path="/"
                  element={
                    <WorkbenchPage
                      warning={
                        health.isError &&
                        health.errorUpdatedAt !== dismissedErrorAt && (
                          <ServiceWarning
                            isRetrying={health.isFetching}
                            onRetry={() => void health.refetch()}
                            onDismiss={() => setDismissedErrorAt(health.errorUpdatedAt)}
                          />
                        )
                      }
                    />
                  }
                />
                <Route
                  path="/facts"
                  element={
                    <Suspense fallback={<Page title="事实库">{null}</Page>}>
                      <FactsPage
                        openImport={() => imports.setOpen(true)}
                        {...(imported.success && { importedIds: imported.data.imported })}
                      />
                    </Suspense>
                  }
                />
                <Route
                  path="/facts/import/:id"
                  element={
                    <Suspense fallback={<Page title="核对导入事实">{null}</Page>}>
                      <ImportReviewPage onSubmitted={imports.finish} />
                    </Suspense>
                  }
                />
                {emptyPages.map(
                  ({ path, title, icon, heading, description, action, actionIcon: ActionIcon }) => (
                    <Route
                      key={path}
                      path={path}
                      element={
                        <Page title={title}>
                          <div className="mt-empty-offset">
                            <EmptyState
                              icon={icon}
                              heading={heading}
                              description={<p>{description}</p>}
                              action={
                                <Button onClick={showComingSoon}>
                                  <ActionIcon aria-hidden="true" className="size-4" />
                                  {action}
                                </Button>
                              }
                            />
                          </div>
                        </Page>
                      }
                    />
                  ),
                )}
                <Route
                  path="/settings"
                  element={<SettingsPage theme={theme} onThemeChange={selectTheme} />}
                />
                {DesignPage && (
                  <Route
                    path="/__design"
                    element={
                      <Suspense>
                        <DesignPage
                          theme={theme}
                          onThemeChange={selectTheme}
                          openCommands={() => setCommandsOpen(true)}
                          openAssistant={() => setAssistantOpen(true)}
                        />
                      </Suspense>
                    }
                  />
                )}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </main>
        </div>
        <AssistantDrawer />
      </Sheet>
      <CommandPalette
        open={commandsOpen}
        onOpenChange={setCommandsOpen}
        selectTheme={selectTheme}
        openAssistant={() => setAssistantOpen(true)}
        openImport={() => imports.setOpen(true)}
      />
      <ImportDialog
        {...imports}
        onOpenChange={imports.setOpen}
        onStart={imports.start}
        onCancel={imports.cancel}
        onReset={imports.reset}
      />
      {imports.isDropping && <ImportOverlay />}
      <ToastViewport />
    </TooltipProvider>
  );
}
