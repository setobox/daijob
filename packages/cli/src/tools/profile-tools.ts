import { z } from "zod";
import type { FormInteraction, SelectInteraction, SessionRecord } from "../domain/index.js";
import {
  ProfileError,
  profileDraftSchema,
  type CreatedProfile,
  type ProfileDraft,
  type ProfileOrganizer,
  type ProfileService,
  type RefreshedProfile,
  type ResumeDocumentExtractor,
} from "../profiles/index.js";
import type { ToolContext, ToolDefinition } from "./types.js";

const profileAddInputSchema = z.strictObject({
  resumePath: z.string().trim().min(1),
  draft: profileDraftSchema.optional(),
  formValues: z
    .strictObject({
      name: z.string().optional(),
      targetRole: z.string().optional(),
      markdown: z.string().optional(),
    })
    .optional(),
});

const profileRefreshInputSchema = z.strictObject({
  profileId: z.string().trim().min(1).optional(),
});

type ProfileAddInput = z.infer<typeof profileAddInputSchema>;
type ProfileAddOutput = CreatedProfile & { session: SessionRecord };

export interface ProfileToolDependencies {
  profiles: ProfileService;
  extractor: ResumeDocumentExtractor;
  organizer?: ProfileOrganizer;
  readTemplate(): Promise<string>;
}

function fieldValue(interaction: FormInteraction, fieldId: string): string {
  return interaction.fields.find((field) => field.id === fieldId)?.initialValue ?? "";
}

function valueRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function draftFromInteraction(
  input: ProfileAddInput,
  value: unknown,
  interaction: FormInteraction,
): ProfileDraft {
  const values = valueRecord(value);
  const requestedDraft = values.draft;
  if (requestedDraft !== undefined) {
    return profileDraftSchema.parse(requestedDraft);
  }

  const formValues = valueRecord(values.formValues ?? value);
  return profileDraftSchema.parse({
    name: formValues.name ?? fieldValue(interaction, "name"),
    targetRole: formValues.targetRole ?? fieldValue(interaction, "targetRole"),
    markdown: formValues.markdown ?? fieldValue(interaction, "markdown"),
  });
}

function resolveProfileId(
  context: ToolContext,
  inputProfileId: string | undefined,
  profiles: ProfileService,
) {
  const ownerSession = context.sessionSnapshot.find((session) => session.id === context.sessionId);
  return inputProfileId ?? ownerSession?.profileId ?? profiles.currentProfileId;
}

export function createProfileTools(
  dependencies: ProfileToolDependencies,
): [
  ToolDefinition<ProfileAddInput, ProfileAddOutput>,
  ToolDefinition<z.infer<typeof profileRefreshInputSchema>, RefreshedProfile>,
] {
  const addTool: ToolDefinition<ProfileAddInput, ProfileAddOutput> = {
    id: "profile.add",
    title: "新增个人信息",
    description: "导入简历、整理草稿并在确认后创建个人信息。",
    inputSchema: profileAddInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    checkAvailability(_context, input) {
      return input.draft || dependencies.organizer
        ? { available: true }
        : {
            available: false,
            reason: "当前未加载可用于整理简历的模型。",
            suggestion: "请配置 DAIJOB_MODEL 后重新执行 /add。",
          };
    },
    interaction: {
      async create(context, input, toolCallId) {
        let draft = input.draft;
        if (!draft) {
          const organizer = dependencies.organizer;
          if (!organizer) {
            throw new ProfileError(
              "invalid-draft",
              "当前未加载可用于整理简历的模型。",
              "请配置 DAIJOB_MODEL 后重新执行 /add。",
            );
          }
          const [resume, templateMarkdown] = await Promise.all([
            dependencies.extractor.extract(
              input.resumePath,
              context.signal === undefined ? {} : { signal: context.signal },
            ),
            dependencies.readTemplate(),
          ]);
          draft = await organizer.organize({
            resumeText: resume.text,
            templateMarkdown,
            ...(context.signal === undefined ? {} : { signal: context.signal }),
          });
        }

        return {
          id: `${toolCallId}-profile-form`,
          toolCallId,
          kind: "form",
          title: "确认个人信息",
          message: "请检查模型整理的姓名、目标岗位和个人信息；可直接修改后确认。",
          createdAt: new Date().toISOString(),
          fields: [
            {
              id: "name",
              label: "姓名",
              type: "text",
              required: true,
              initialValue: draft.name,
            },
            {
              id: "targetRole",
              label: "目标岗位",
              type: "text",
              required: true,
              initialValue: draft.targetRole,
            },
            {
              id: "markdown",
              label: "个人信息 Markdown",
              type: "textarea",
              required: true,
              initialValue: draft.markdown,
            },
          ],
        } satisfies FormInteraction;
      },
      resolve(input, value, interaction) {
        if (interaction.kind !== "form") {
          throw new Error("个人信息确认必须使用表单交互。");
        }
        return { ...input, draft: draftFromInteraction(input, value, interaction) };
      },
    },
    async execute(context, input) {
      const draft = profileDraftSchema.parse(input.draft);
      const created = await dependencies.profiles.create(draft);
      try {
        const session = await context.sessions.create({
          kind: "profile",
          title: `${created.profile.name} / ${created.profile.targetRole}`,
          profileId: created.profile.id,
        });
        return { ...created, session };
      } catch (error) {
        await dependencies.profiles.remove(created.profile.id);
        throw error;
      }
    },
    present(result) {
      return {
        kind: "profile-created",
        message: `个人信息已保存至 ${result.absolutePath}`,
        profile: result.profile,
        session: result.session,
        markdownPath: result.absolutePath,
      };
    },
  };

  const refreshTool: ToolDefinition<z.infer<typeof profileRefreshInputSchema>, RefreshedProfile> = {
    id: "profile.refresh",
    title: "刷新个人信息",
    description: "重新读取用户手工修改后的个人信息 Markdown。",
    inputSchema: profileRefreshInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    async checkAvailability(context, input) {
      return resolveProfileId(context, input.profileId, dependencies.profiles) ||
        (await dependencies.profiles.list()).length > 0
        ? { available: true }
        : {
            available: false as const,
            reason: "尚未创建个人信息。",
            suggestion: "请先执行 /add 导入简历并确认个人信息。",
          };
    },
    interaction: {
      isRequired(context, input) {
        return resolveProfileId(context, input.profileId, dependencies.profiles) === undefined;
      },
      async create(_context, _input, toolCallId) {
        const profiles = await dependencies.profiles.list();
        return {
          id: `${toolCallId}-profile`,
          toolCallId,
          kind: "select",
          title: "选择个人信息",
          message: "请选择需要重新读取的个人信息。",
          createdAt: new Date().toISOString(),
          options: profiles.map((profile) => ({
            id: profile.id,
            label: `${profile.name} / ${profile.targetRole}`,
          })),
        } satisfies SelectInteraction;
      },
      resolve(input, value) {
        return typeof value === "string" ? { ...input, profileId: value } : input;
      },
    },
    async execute(context, input) {
      const profileId = resolveProfileId(context, input.profileId, dependencies.profiles);
      if (!profileId) {
        throw new Error("尚未选择个人信息。");
      }
      return dependencies.profiles.refresh(profileId);
    },
    present(result) {
      return {
        kind: "profile-refreshed",
        message: `已刷新个人信息：${result.absolutePath}`,
        profile: result.profile,
        markdown: result.markdown,
        markdownPath: result.absolutePath,
      };
    },
  };

  return [addTool, refreshTool];
}
