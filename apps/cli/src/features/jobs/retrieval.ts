import { z } from "zod";
import type { RevisionRef } from "../../domain/revisions.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";
import { searchChunks, searchableFields, technologyAliases } from "../profile-search/search.ts";
import type { Requirement } from "./requirements.ts";

export const RetrievalOptionsSchema = z.strictObject({
  contextBytes: z.int().min(512).max(128_000).default(20_000),
  perRequirement: z.int().min(1).max(50).default(10),
});
export type RetrievalOptions = z.infer<typeof RetrievalOptionsSchema>;
export type Hit = {
  fact: ConfirmedFact;
  matches: { term: string; via: string; field: string; alias: boolean }[];
  reasons: string[];
};
export type RequirementMatch = {
  requirement: Requirement;
  terms: string[];
  hits: Hit[];
  total: number;
  support: string[];
  gaps: string[];
  unknowns: string[];
};
export type RetrievalReport = {
  job: RevisionRef;
  review: RevisionRef;
  profile: RevisionRef[];
  items: RequirementMatch[];
  context: string;
  contextBytes: number;
  omittedFacts: number;
};

// Deliberately small, inspectable lexical rules, not a semantic model or a proficiency judge.
const boilerplate =
  /(?:必须|至少|以上|以下|优先|加分|熟悉|熟练|掌握|了解|精通|具备|具有|拥有|使用|负责|能够|需要|要求|相关|工作经验|项目经验|使用经验|开发经验|经验|能力|技术|以及|或者|并且|和|与|及|的|等)/gu;
export function requirementTerms(text: string): string[] {
  // Keep Chinese aliases separate inside mixed phrases (人工智能开发 → 人工智能 + 开发).
  for (const alias of technologyAliases.flat().filter((value) => /^\p{Script=Han}+$/u.test(value)))
    text = text.replaceAll(alias, ` ${alias} `);
  return [
    ...new Set(
      searchChunks(text).flatMap((chunk) => {
        if (!/^\p{Script=Han}+$/u.test(chunk)) return /^\d+$/.test(chunk) ? [] : [chunk];
        return chunk
          .replace(boilerplate, " ")
          .split(/\s+/u)
          .filter((term) => Array.from(term).length >= 2);
      }),
    ),
  ];
}
function variants(term: string): readonly string[] {
  return technologyAliases.find((group) => (group as readonly string[]).includes(term)) ?? [term];
}
function contains(field: string, term: string): boolean {
  return /^\p{Script=Han}+$/u.test(term)
    ? searchChunks(field).some((chunk) => chunk.includes(term))
    : searchChunks(field).includes(term);
}
function practiceFields(fact: ConfirmedFact): string[] {
  const c = fact.content;
  if (c.type === "project")
    return [
      c.contribution ?? "",
      ...("formatVersion" in c
        ? [...(c.descriptions ?? []), ...(c.achievements ?? [])]
            .filter((v) => v.attribution === "personal")
            .map((v) => v.text)
        : []),
    ];
  if (c.type === "employment")
    return [
      c.description ?? "",
      ...("formatVersion" in c
        ? [
            ...(c.responsibilities ?? []).filter((v) => v.attribution !== "team"),
            ...(c.achievements ?? []).filter((v) => v.attribution === "personal"),
          ].map((v) => v.text)
        : []),
    ];
  return [];
}
const negative = /未|没有|暂无|不熟|不了解|不会|无经验|仅团队|尚未|\b(?:no|not|never|without)\b/iu;
function practiceHit(hit: Hit): boolean {
  return hit.matches.some(
    (match) => practiceFields(hit.fact).includes(match.field) && !negative.test(match.field),
  );
}
export function matchRequirement(
  requirement: Requirement,
  candidates: ConfirmedFact[],
  limit: number,
): RequirementMatch {
  const terms = requirementTerms(requirement.text);
  const unique = new Map(
    candidates.filter((fact) => fact.status === "active").map((fact) => [fact.id, fact]),
  );
  const ranked = [...unique.values()]
    .flatMap((fact): Hit[] => {
      const matches = terms.flatMap((term) =>
        searchableFields(fact.content).flatMap((field) => {
          const via = [term, ...variants(term)].find((variant) => contains(field, variant));
          return via ? [{ term, via, field, alias: via !== term }] : [];
        }),
      );
      if (!matches.length) return [];
      return [
        {
          fact,
          matches,
          reasons: [
            ...new Set(
              matches.map((m) =>
                m.alias ? `同义别名：${m.term} → ${m.via}` : `原词命中：${m.term}`,
              ),
            ),
            fact.content.type === "skill"
              ? "技能自评；不等于项目实践或熟练程度证明"
              : "命中已确认资料；须结合原文判断个人贡献",
            ...(matches.some((m) => negative.test(m.field))
              ? ["片段包含否定或限制表述，不作为正向能力证明"]
              : []),
          ],
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(practiceHit(b)) - Number(practiceHit(a)) ||
        new Set(b.matches.map((m) => m.term)).size - new Set(a.matches.map((m) => m.term)).size ||
        a.matches.filter((m) => m.alias).length - b.matches.filter((m) => m.alias).length ||
        a.fact.id.localeCompare(b.fact.id, "en"),
    );
  const hits = ranked.slice(0, limit);
  const missing = terms.filter(
    (term) =>
      !ranked.some((hit) => hit.matches.some((m) => m.term === term && !negative.test(m.field))),
  );
  const needsPractice = /项目|实践|经验|部署|负责|开发/iu.test(requirement.text);
  const support = [
    ...new Set(
      ranked.flatMap((hit) =>
        hit.matches
          .filter((m) => !negative.test(m.field))
          .map((m) => `有「${m.term}」相关确认片段`),
      ),
    ),
  ];
  const gaps = [
    ...(!ranked.length ? ["资料不足：未找到相关已确认资料，可补充事实后重新分析"] : []),
    ...missing.map((term) => `缺少「${term}」的正向依据`),
    ...(needsPractice && !ranked.some(practiceHit)
      ? ["缺少个人实践依据；技能自评、项目名称或团队成果不能替代个人贡献"]
      : []),
    ...(needsPractice
      ? terms
          .filter(
            (term) =>
              !ranked.some((hit) =>
                hit.matches.some(
                  (m) =>
                    m.term === term &&
                    practiceFields(hit.fact).includes(m.field) &&
                    !negative.test(m.field),
                ),
              ),
          )
          .map((term) => `「${term}」尚无对应个人实践片段`)
      : []),
  ];
  const unknowns = [
    "词语命中不代表满足整项要求；不计算匹配分数",
    ...(/或|任一|之一|\/|\bor\b/iu.test(requirement.text)
      ? ["替代条件需人工核对；缺口仅表示对应词语暂无依据，不表示整项不符合"]
      : []),
    ...(requirement.basis === "inferred" ? ["该要求为模型推断，非 JD 明示条件"] : []),
    ...(!terms.length ? ["无法提取可靠检索词，请核对要求或补充具体技术／事项"] : []),
    ...(/\d|[一二三四五六七八九十]+年|熟练|精通|以上|至少|本科|硕士|博士|必须|不得|无需|不要求/u.test(
      requirement.text,
    )
      ? ["年限、程度、学历及逻辑条件需人工核对，未据词语命中推断达标"]
      : []),
    ...(ranked.some((h) => h.matches.some((m) => negative.test(m.field)))
      ? ["存在否定或限制片段，请打开来源核对"]
      : []),
    ...(ranked.length > hits.length
      ? [`展示前 ${hits.length} 条，共 ${ranked.length} 条；未展示不等于无依据`]
      : []),
  ];
  return { requirement, terms, hits, total: ranked.length, support, gaps, unknowns };
}

/** Round-robin across requirements; a fact body appears once and is never truncated. */
export function buildRetrievalReport(
  job: RevisionRef,
  review: RevisionRef,
  items: RequirementMatch[],
  budget: number,
  profile: RevisionRef[],
): RetrievalReport {
  const all = new Map<string, { fact: ConfirmedFact; requirementIds: string[] }>();
  const depth = Math.max(0, ...items.map((item) => item.hits.length));
  for (let i = 0; i < depth; i++)
    for (const item of items) {
      const hit = item.hits[i];
      if (!hit) continue;
      const key = JSON.stringify([hit.fact.id, hit.fact.revision]);
      const entry = all.get(key) ?? { fact: hit.fact, requirementIds: [] };
      entry.requirementIds.push(item.requirement.id);
      all.set(key, entry);
    }
  const included: Array<{ fact: ConfirmedFact; requirementIds: string[] }> = [];
  const serialize = () => JSON.stringify({ job, review, evidence: included });
  if (Buffer.byteLength(serialize(), "utf8") > budget)
    throw new Error("上下文预算不足以容纳岗位引用");
  for (const entry of all.values()) {
    included.push(entry);
    if (Buffer.byteLength(serialize(), "utf8") > budget) included.pop();
  }
  const context = serialize();
  return {
    job,
    review,
    profile,
    items,
    context,
    contextBytes: Buffer.byteLength(context, "utf8"),
    omittedFacts: all.size - included.length,
  };
}
