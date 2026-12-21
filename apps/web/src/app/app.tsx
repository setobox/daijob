import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useMatch } from "react-router";
import { z } from "zod";
import { Page } from "../components/empty-page.tsx";
import { Button } from "../components/ui/button.tsx";
import { Sheet } from "../components/ui/sheet.tsx";
import { ToastViewport } from "../components/ui/toast.tsx";
import { TooltipProvider } from "../components/ui/tooltip.tsx";
import { useFocusSource } from "../design/focus-source.ts";
import { useMotionPreference } from "../design/motion/index.ts";
import { useAgentConnection } from "../features/agent/agent-api.ts";
import { ImportDialog } from "../features/imports/import-dialog.tsx";
import { ImportOverlay } from "../features/imports/import-overlay.tsx";
import { useImportFlow } from "../features/imports/use-import-flow.ts";
import { SettingsPage } from "../features/settings/settings-page.tsx";
import { readPreference, writePreference } from "../lib/preferences.ts";
import { useServiceHealth } from "../lib/use-service-health.ts";
import { useShortcuts } from "../lib/use-shortcuts.ts";
import { AssistantDrawer } from "./assistant-drawer.tsx";
import { CommandPalette } from "./command-palette.tsx";
import { ServiceWarning } from "./service-warning.tsx";
import { Sidebar } from "./sidebar.tsx";
import { useTheme } from "./theme.ts";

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
const JobsPage = lazy(() =>
  import("../features/jobs/jobs-page.tsx").then(({ JobsPage }) => ({ default: JobsPage })),
);
const ResumesPage = lazy(() =>
  import("../features/resumes/resumes-page.tsx").then(({ ResumesPage }) => ({
    default: ResumesPage,
  })),
);
const ResumeStudioPage = lazy(() =>
  import("../features/resumes/resume-studio-page.tsx").then(({ ResumeStudioPage }) => ({
    default: ResumeStudioPage,
  })),
);

const railKey = "daijob.sidebar-expanded";
const lastRouteKey = "daijob.last-route";
const restorableRoutes = new Set(["/facts", "/jobs", "/resumes"]);

function readLastRoute(): string {
  const saved = readPreference(lastRouteKey);
  return saved && restorableRoutes.has(saved) ? saved : "/facts";
}

export function App() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <AppShell />
    </QueryClientProvider>
  );
}

function AppShell() {
  useFocusSource();
  const [isExpanded, setExpanded] = useState(() => readPreference(railKey) === "true");
  const [isAssistantOpen, setAssistantOpen] = useState(false);
  const [dismissedErrorAt, setDismissedErrorAt] = useState(0);
  const health = useServiceHealth();
  const agent = useAgentConnection();
  const { theme, selectTheme } = useTheme();
  const { motionPreference, motionConfigValue, selectMotion } = useMotionPreference();
  const [commandsOpen, setCommandsOpen] = useState(false);
  const imports = useImportFlow();
  const location = useLocation();
  const importMatch = useMatch("/facts/import/:id");
  const resumeMatch = useMatch("/resumes/:id");
  const isWideWorkspace = Boolean(importMatch || resumeMatch);
  const imported = z.object({ imported: z.array(z.string()) }).safeParse(location.state);
  useShortcuts({ isAssistantOpen, setAssistantOpen, commandsOpen, setCommandsOpen });

  useEffect(() => {
    if (restorableRoutes.has(location.pathname)) {
      writePreference(lastRouteKey, location.pathname);
    }
  }, [location.pathname]);

  function toggleSidebar() {
    const expanded = !isExpanded;
    writePreference(railKey, String(expanded));
    setExpanded(expanded);
  }

  const showWarning = health.isError && health.errorUpdatedAt !== dismissedErrorAt;

  return (
    <MotionConfig reducedMotion={motionConfigValue}>
      <TooltipProvider>
        <Sheet open={isAssistantOpen} onOpenChange={setAssistantOpen}>
          <div className="flex min-h-dvh flex-col md:flex-row">
            <Sidebar
              openCommands={() => setCommandsOpen(true)}
              isExpanded={isExpanded}
              onToggle={toggleSidebar}
              serviceStatus={health.status}
              agentReady={Boolean(agent.data?.connected)}
              {...(imports.task && {
                importTask: imports.task.progress,
                openImport: () => imports.setOpen(true),
              })}
            />
            <main className="min-w-0 flex-1 px-gutter pb-8">
              <div className={isWideWorkspace ? "@container" : "@container mx-auto max-w-content"}>
                {showWarning && (
                  <ServiceWarning
                    isRetrying={health.isFetching}
                    onRetry={() => void health.refetch()}
                    onDismiss={() => setDismissedErrorAt(health.errorUpdatedAt)}
                  />
                )}
                {health.isError && !showWarning && (
                  <div className="flex items-center gap-2 border-b border-edge py-2 text-xs text-muted">
                    本地服务未连接
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={health.isFetching}
                      onClick={() => void health.refetch()}
                    >
                      重新连接
                    </Button>
                  </div>
                )}
                <Routes>
                  <Route path="/" element={<Navigate to={readLastRoute()} replace />} />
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
                  <Route
                    path="/jobs"
                    element={
                      <Suspense fallback={<Page title="岗位">{null}</Page>}>
                        <JobsPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/resumes"
                    element={
                      <Suspense fallback={<Page title="简历">{null}</Page>}>
                        <ResumesPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/resumes/:id"
                    element={
                      <Suspense fallback={<Page title="简历工作室">{null}</Page>}>
                        <ResumeStudioPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/settings"
                    element={
                      <SettingsPage
                        theme={theme}
                        onThemeChange={selectTheme}
                        motionPreference={motionPreference}
                        onMotionChange={selectMotion}
                      />
                    }
                  />
                  {DesignPage && (
                    <Route
                      path="/__design"
                      element={
                        <Suspense>
                          <DesignPage
                            theme={theme}
                            onThemeChange={selectTheme}
                            openAssistant={() => setAssistantOpen(true)}
                          />
                        </Suspense>
                      }
                    />
                  )}
                  <Route path="*" element={<Navigate to={readLastRoute()} replace />} />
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
    </MotionConfig>
  );
}
