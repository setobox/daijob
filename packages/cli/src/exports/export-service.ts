import type { SessionContentBlock, SessionContentKind } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";

const contentOrder: Record<SessionContentKind, number> = {
  jd: 0,
  greeting: 1,
  "recruiter-reply": 2,
  introduction: 3,
  "interview-preparation": 4,
  resume: 5,
  other: 6,
};

export const contentKindLabels: Record<SessionContentKind, string> = {
  jd: "JD",
  greeting: "沟通话术",
  "recruiter-reply": "HR 回复",
  introduction: "自我介绍",
  "interview-preparation": "面试准备",
  resume: "简历",
  other: "其他内容",
};

export interface ExportDocument {
  absolutePath: string;
  relativePath: string;
  version: number;
  markdown: string;
}

export interface ContentExportService {
  create(input: {
    fileStem: string;
    title: string;
    contents: readonly SessionContentBlock[];
  }): Promise<ExportDocument>;
}

export function sortExportContents(
  contents: readonly SessionContentBlock[],
): SessionContentBlock[] {
  return contents.toSorted(
    (left, right) =>
      contentOrder[left.kind] - contentOrder[right.kind] ||
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function exportMarkdown(title: string, contents: readonly SessionContentBlock[]): string {
  return [
    `# ${title.trim()}`,
    ...sortExportContents(contents).flatMap((content) => [
      "",
      `## ${content.title || contentKindLabels[content.kind]}`,
      "",
      content.markdown.trim(),
    ]),
    "",
  ].join("\n");
}

export function createContentExportService(store: LocalDataStore): ContentExportService {
  return {
    async create(input) {
      if (input.contents.length === 0) {
        throw new Error("没有选择可导出的内容，未创建文件。");
      }
      const markdown = exportMarkdown(input.title, input.contents);
      const result = await store.writeVersionedMarkdown("exports", input.fileStem, markdown);
      return { ...result, markdown };
    },
  };
}
