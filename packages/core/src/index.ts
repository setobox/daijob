// 唯一公共入口：按功能分组导出。

// domain
export * from "./domain/revisions.ts";

// interaction
export * from "./interaction/editor.ts";
export * from "./interaction/plan.ts";

// jobs
export * from "./jobs/contracts.ts";
export * from "./jobs/evidence.ts";
export * from "./jobs/followup.ts";
export * from "./jobs/requirements.ts";
export * from "./jobs/retrieval.ts";
export * from "./jobs/suggestions.ts";
export * from "./jobs/web-contracts.ts";

// output-plans
export * from "./output-plans/application-contracts.ts";
export * from "./output-plans/application.ts";
export * from "./output-plans/confirmation.ts";
export * from "./output-plans/contracts.ts";
export * from "./output-plans/export.ts";
export * from "./output-plans/lifecycle.ts";
export * from "./output-plans/markdown.ts";
export * from "./output-plans/resume.ts";
export * from "./output-plans/web-contracts.ts";

// profile
export * from "./profile/contracts.ts";
export * from "./profile/document.ts";
export * from "./profile/editing.ts";
export * from "./profile/forms.ts";
export * from "./profile/modern.ts";
export * from "./profile/store.ts";

// profile-search
export * from "./profile-search/search.ts";
export * from "./profile-search/sqlite-index.ts";

// proposals
export * from "./proposals/contracts.ts";
export * from "./proposals/imports.ts";
export * from "./proposals/lifecycle.ts";
export * from "./proposals/review.ts";

// providers
export * from "./providers/agent-settings.ts";
export * from "./providers/catalog.ts";
export * from "./providers/compatible.ts";
export * from "./providers/contracts.ts";
export * from "./providers/detect.ts";
export * from "./providers/result.ts";
export * from "./providers/settings.ts";

// sessions
export * from "./sessions/contracts.ts";

// sources
export * from "./sources/assets.ts";
export * from "./sources/contracts.ts";
export * from "./sources/extraction.ts";
export * from "./sources/import.ts";

// tasks
export * from "./tasks/contracts.ts";
export * from "./tasks/execution.ts";
export * from "./tasks/lifecycle.ts";
