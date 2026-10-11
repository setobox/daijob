import { z } from "zod";
import type { ConfirmedFact, ProfileContent } from "../profile/contracts.ts";
import { skillLevels, skillLevelLabels, type PeriodSchema } from "../profile/modern.ts";

export const ProfileSearchSchema = z.strictObject({
  query: z.string().max(500).default(""),
  types: z
    .array(z.enum(["personal", "employment", "project", "skill", "education", "certificate"]))
    .max(6)
    .default([]),
  skillLevels: z.array(z.enum(skillLevels)).max(5).default([]),
  employer: z.string().trim().min(1).max(200).optional(),
  limit: z.int().min(1).max(100).default(20),
  offset: z.int().min(0).max(10000).default(0),
});
export type ProfileSearch = z.infer<typeof ProfileSearchSchema>;
export type ProfileSearchPage = {
  items: ConfirmedFact[];
  total: number;
  limit: number;
  offset: number;
};
export const searchIndexVersion = 1;
export const normalizeSearch = (text: string): string =>
  text.normalize("NFKC").toLowerCase().trim();

// Equivalence only: SQL is not SQLite, Java is not JavaScript, and C is not C++/C#.
export const technologyAliases = [
  ["javascript", "js"],
  ["typescript", "ts"],
  ["node.js", "nodejs"],
  ["vue", "vue.js", "vuejs"],
  ["react", "react.js", "reactjs"],
  ["postgresql", "postgres"],
  ["kubernetes", "k8s"],
  ["ai", "人工智能"],
  ["ml", "机器学习"],
  ["nlp", "自然语言处理"],
  [".net", "dotnet"],
] as const;
export function searchChunks(text: string): string[] {
  return (
    normalizeSearch(text)
      .replace(/(\p{Script=Han}+)/gu, " $1 ")
      .match(/\p{Script=Han}+|\.?[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*[+#]*/gu) ?? []
  );
}
const isHan = (text: string) => /^\p{Script=Han}+$/u.test(text);
const tokens = (text: string): string[] =>
  searchChunks(text).flatMap((chunk) => (isHan(chunk) ? Array.from(chunk) : [chunk]));
// Encode punctuation-bearing technology names as one FTS token, without losing C++/C# distinctions.
const encode = (text: string): string =>
  `t${Array.from(text)
    .map((char) => char.codePointAt(0)!.toString(16).padStart(6, "0"))
    .join("")}`;
const aliases = technologyAliases
  .flatMap(([canonical, ...variants]) =>
    [canonical, ...variants].map((variant) => ({
      canonical: encode(canonical),
      tokens: tokens(variant),
    })),
  )
  .sort((a, b) => b.tokens.length - a.tokens.length);
const matchesAt = (haystack: string[], needle: string[], index: number) =>
  needle.every((token, i) => haystack[index + i] === token);
function periodText(period: z.infer<typeof PeriodSchema> | undefined): string[] {
  return [period?.start, period?.end, period?.current ? "至今" : undefined].filter(
    (value) => value !== undefined,
  );
}
/** Only confirmed content fields; never source text, record IDs, drafts or model prose. */
export function searchableFields(content: ProfileContent): string[] {
  switch (content.type) {
    case "personal":
      return [content.value];
    case "employment":
      return [
        content.employer,
        content.role,
        content.description,
        ...("formatVersion" in content
          ? [
              content.industry,
              content.department,
              content.internship ? "实习" : undefined,
              ...periodText(content.period),
              ...(content.responsibilities ?? []).map((item) => item.text),
              ...(content.achievements ?? []).map((item) => item.text),
            ]
          : []),
      ].filter((value) => value !== undefined);
    case "project":
      return [
        content.name,
        content.role,
        content.contribution,
        content.teamOutcome,
        ...("formatVersion" in content
          ? [
              ...periodText(content.period),
              ...(content.descriptions ?? []).map((item) => item.text),
              ...(content.achievements ?? []).map((item) => item.text),
            ]
          : []),
      ].filter((value) => value !== undefined);
    case "skill":
      return [
        content.name,
        content.selfAssessment,
        "level" in content && content.level ? skillLevelLabels[content.level] : undefined,
      ].filter((value) => value !== undefined);
    case "education":
      return [
        content.name,
        content.degree,
        content.major,
        content.fullTime === undefined ? undefined : content.fullTime ? "全日制" : "非全日制",
        ...periodText(content.period),
        ...(content.experiences ?? []).map((item) => item.text),
      ].filter((value) => value !== undefined);
    case "certificate":
      return [content.name, content.awardedAt].filter((value) => value !== undefined);
  }
}
export function indexText(content: ProfileContent): { body: string; aliases: string } {
  const fields = searchableFields(content).map(tokens);
  const found = new Set<string>();
  for (const field of fields)
    for (let i = 0; i < field.length; i++)
      for (const alias of aliases)
        if (matchesAt(field, alias.tokens, i)) found.add(alias.canonical);
  return {
    body: fields.map((field) => field.map(encode).join(" ")).join(" boundary "),
    aliases: [...found].sort().join(" "),
  };
}
const phrase = (values: string[]) => `body:"${values.map(encode).join(" ")}"`;
/** All user syntax is literal text. Only generated, encoded tokens enter the MATCH grammar. */
export function matchExpression(query: string): string | null {
  const groups: string[] = [];
  for (const chunk of searchChunks(query)) {
    const values = isHan(chunk) ? Array.from(chunk) : [chunk];
    let pending: string[] = [];
    const flush = () => {
      if (pending.length) groups.push(phrase(pending));
      pending = [];
    };
    for (let i = 0; i < values.length;) {
      const alias = aliases.find((alias) => matchesAt(values, alias.tokens, i));
      if (alias) {
        flush();
        groups.push(`(${phrase(alias.tokens)} OR aliases:"${alias.canonical}")`);
        i += alias.tokens.length;
      } else {
        pending.push(values[i]!);
        i++;
      }
    }
    flush();
  }
  return groups.length ? [...new Set(groups)].join(" AND ") : null;
}
