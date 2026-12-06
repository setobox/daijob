import {
  contentFromDraft,
  draftFromFact,
  IdSchema,
  personalNames,
  personalNamesLabels,
  ProfileRevisionConflict,
  ProfileSearchSchema,
  profileFields,
  profileTypeLabels,
  RevisionSchema,
  searchChunks,
  skillLevelLabels,
  skillLevels,
  technologyAliases,
  validateProfileDraft,
  type ConfirmedFact,
  type ProfileStore,
} from "@daijob/core";
import { FactDraftSchema, type FactEntry, type FactLibrary } from "@daijob/core/schema";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { errorResponse, methodNotAllowed } from "../errors.ts";

const editor: Omit<FactLibrary, "entries"> = {
  types: FactDraftSchema.shape.type.options.map((type) => ({
    type,
    label: profileTypeLabels[type],
    fields: profileFields[type],
  })),
  personalFields: personalNames.map((value) => ({ value, label: personalNamesLabels[value] })),
  skillLevels: skillLevels.map((value) => ({ value, label: skillLevelLabels[value] })),
};
const revisionParam = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(RevisionSchema);
const revisionQuery = z.strictObject({ revision: revisionParam.optional() });
const searchQuery = z.strictObject({
  q: ProfileSearchSchema.shape.query,
  offset: z.string().regex(/^\d+$/).transform(Number).optional(),
});
const sourceQuery = revisionQuery.extend({
  factId: IdSchema.optional(),
  factRevision: revisionParam.optional(),
  citation: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative()).optional(),
});
const change = z.strictObject({ expectedRevision: RevisionSchema });
const create = change.extend({
  id: IdSchema,
  expectedRevision: z.null(),
  draft: FactDraftSchema,
});
const update = change.extend({ draft: FactDraftSchema });
const restore = change.extend({ targetRevision: RevisionSchema });

function entry(fact: ConfirmedFact): FactEntry {
  const { type, fields, items } = draftFromFact(fact);
  return { fact, draft: { type, fields, items } };
}

async function jsonInput(context: Context): Promise<unknown> {
  const type = context.req.header("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") return undefined;
  return context.req.json<unknown>().catch(() => undefined);
}

function write(context: Context, operation: () => ConfirmedFact, status: 200 | 201 = 200) {
  try {
    return context.json(entry(operation()), status);
  } catch (error) {
    if (error instanceof ProfileRevisionConflict) return errorResponse(context, error.code);
    throw error;
  }
}

function save(
  context: Context,
  store: ProfileStore,
  id: string,
  { expectedRevision, draft }: { expectedRevision: number | null; draft: FactEntry["draft"] },
) {
  const current = store.getFact(id);
  if ((current?.revision ?? null) !== expectedRevision)
    return errorResponse(context, !current ? "FACT_NOT_FOUND" : "REVISION_CONFLICT");
  if (current?.status === "archived") return errorResponse(context, "FACT_NOT_FOUND");
  if (current && current.content.type !== draft.type)
    return errorResponse(context, "INVALID_PROFILE_REQUEST", "编辑时不能改变事实类型");
  let content;
  try {
    content = contentFromDraft(validateProfileDraft({ id, revision: 1, ...draft }));
  } catch (error) {
    return errorResponse(
      context,
      "INVALID_PROFILE_REQUEST",
      error instanceof z.ZodError || !(error instanceof Error) ? undefined : error.message,
    );
  }
  if (current && JSON.stringify(current.content) === JSON.stringify(content))
    return context.json(entry(current));
  return write(
    context,
    () =>
      store.applyProfileChange({
        id,
        expectedRevision,
        status: "active",
        content,
        retainImportedSources: true,
      }),
    expectedRevision === null ? 201 : 200,
  );
}

function sourceDetail(context: Context, store: ProfileStore, rawId: string) {
  const id = IdSchema.safeParse(rawId);
  const query = sourceQuery.safeParse(context.req.query());
  if (!id.success || !query.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
  const { revision, factId, factRevision, citation } = query.data;
  const hasLocation = factId !== undefined || factRevision !== undefined || citation !== undefined;
  let location;
  let sourceRevision = revision;
  if (hasLocation) {
    if (factId === undefined || factRevision === undefined || citation === undefined)
      return errorResponse(context, "INVALID_PROFILE_REQUEST");
    const ref = { id: factId, revision: factRevision };
    const reference = store.getFact(ref.id, ref.revision)?.sources[citation];
    if (
      !reference ||
      reference.source.id !== id.data ||
      (revision !== undefined && reference.source.revision !== revision)
    )
      return errorResponse(context, "SOURCE_NOT_FOUND");
    sourceRevision = reference.source.revision;
    const { start, end, quote } = store.locateFactSource(ref, citation);
    location = { start, end, quote };
  }
  const source = store.getSource(id.data, sourceRevision);
  if (!source) return errorResponse(context, "SOURCE_NOT_FOUND");
  return context.json({
    source,
    recordedAt: store.getSourceRecordedAt(source.id, source.revision),
    location,
  });
}

export function profileRoutes(getStore: () => ProfileStore) {
  return new Hono()
    .use("/profile/*", async (context, next) => {
      context.header("Cache-Control", "no-store");
      await next();
    })
    .get("/profile", (context) => {
      context.header("Cache-Control", "no-store");
      const view = z
        .strictObject({ view: z.literal("editor").optional() })
        .safeParse(context.req.query());
      if (!view.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const facts = getStore()
        .listFacts()
        .filter((fact) => fact.status === "active");
      return context.json(view.data.view ? { entries: facts.map(entry), ...editor } : facts);
    })
    .get("/profile/search", (context) => {
      const search = searchQuery.safeParse(context.req.query());
      if (!search.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const input = ProfileSearchSchema.safeParse({
        query: search.data.q,
        offset: search.data.offset,
        limit: 100,
      });
      if (!input.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const { items, total } = getStore().searchFacts(input.data);
      const chunks = searchChunks(input.data.query);
      const terms = [
        ...new Set(
          chunks.flatMap(
            (chunk) =>
              technologyAliases.find((aliases) => aliases.some((alias) => alias === chunk)) ?? [
                chunk,
              ],
          ),
        ),
      ];
      return context.json({ entries: items.map(entry), total, terms });
    })
    .get("/profile/facts/:id", (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      const query = revisionQuery.safeParse(context.req.query());
      if (!id.success || !query.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const fact = getStore().getFact(id.data, query.data.revision);
      return fact ? context.json(entry(fact)) : errorResponse(context, "FACT_NOT_FOUND");
    })
    .get("/sources/:id", (context) => {
      context.header("Cache-Control", "no-store");
      return sourceDetail(context, getStore(), context.req.param("id"));
    })
    .get("/sources/:id/original", (context) => {
      const query = revisionQuery.safeParse(context.req.query());
      if (!query.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const store = getStore();
      const source = store.getSource(context.req.param("id"), query.data.revision);
      const bytes = source && store.readSourceFile(source);
      if (!source || !bytes) return errorResponse(context, "SOURCE_NOT_FOUND");
      context.header("Cache-Control", "no-store");
      context.header("X-Content-Type-Options", "nosniff");
      const origin = source.origin;
      if (origin.kind === "file") {
        const filename = encodeURIComponent(origin.filename).replace(
          /[!'()*]/g,
          (char) => `%${char.charCodeAt(0).toString(16)}`,
        );
        context.header("Content-Type", "application/octet-stream");
        context.header("Content-Disposition", `attachment; filename*=UTF-8''${filename}`);
      } else if (origin.kind === "image-file" || origin.kind === "image-transcription") {
        context.header(
          "Content-Type",
          store.getAsset(origin.asset.id, origin.asset.revision)?.mediaType ??
            "application/octet-stream",
        );
      }
      return context.body(new Uint8Array(bytes));
    })
    .post("/profile/facts", async (context) => {
      const parsed = create.safeParse(await jsonInput(context));
      if (!parsed.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      return save(context, getStore(), parsed.data.id, parsed.data);
    })
    .patch("/profile/facts/:id", async (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      const parsed = update.safeParse(await jsonInput(context));
      if (!id.success || !parsed.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      return save(context, getStore(), id.data, parsed.data);
    })
    .post("/profile/facts/:id/archive", async (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      const parsed = change.safeParse(await jsonInput(context));
      if (!id.success || !parsed.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const store = getStore();
      const current = store.getFact(id.data);
      if (!current) return errorResponse(context, "FACT_NOT_FOUND");
      const { expectedRevision } = parsed.data;
      if (current.revision !== expectedRevision) return errorResponse(context, "REVISION_CONFLICT");
      if (current.status === "archived") return context.json(entry(current));
      return write(context, () =>
        store.applyProfileChange({ ...current, expectedRevision, status: "archived" }),
      );
    })
    .post("/profile/facts/:id/undo", async (context) => {
      const id = IdSchema.safeParse(context.req.param("id"));
      const parsed = restore.safeParse(await jsonInput(context));
      if (!id.success || !parsed.success) return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const store = getStore();
      const { expectedRevision, targetRevision } = parsed.data;
      const current = store.getFact(id.data);
      if (!current) return errorResponse(context, "FACT_NOT_FOUND");
      if (current.revision !== expectedRevision) return errorResponse(context, "REVISION_CONFLICT");
      if (targetRevision >= expectedRevision)
        return errorResponse(context, "INVALID_PROFILE_REQUEST");
      const target = store.getFact(id.data, targetRevision);
      if (!target) return errorResponse(context, "FACT_NOT_FOUND");
      return write(context, () => store.applyProfileChange({ ...target, expectedRevision }));
    })
    .all("/profile", methodNotAllowed);
}
