import { randomUUID } from "node:crypto";
import type { Manifest, ProfileRecord } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";
import { ProfileError } from "./errors.js";
import { LocalProfileRepository, type ProfileRepository } from "./profile-repository.js";
import { profileDraftSchema, type ProfileDraft } from "./types.js";

export interface CreatedProfile {
  profile: ProfileRecord;
  markdown: string;
  absolutePath: string;
}

export interface RefreshedProfile {
  profile: ProfileRecord;
  markdown: string;
  absolutePath: string;
}

export interface ProfileServiceOptions {
  repository?: ProfileRepository;
  manifest: Manifest;
  now?: () => Date;
  createId?: () => string;
}

export interface ProfileService {
  readonly currentProfileId: string | undefined;
  create(draft: ProfileDraft): Promise<CreatedProfile>;
  get(profileId: string): Promise<ProfileRecord>;
  list(): Promise<ProfileRecord[]>;
  readMarkdown(profileId: string): Promise<string>;
  remove(profileId: string): Promise<void>;
  refresh(profileId?: string): Promise<RefreshedProfile>;
}

function safeFilePart(value: string, fallback: string): string {
  const withoutControlCharacters = Array.from(value, (character) =>
    character.codePointAt(0)! < 32 ? "-" : character,
  ).join("");
  const sanitized = withoutControlCharacters
    .trim()
    .replaceAll(/[<>:"/\\|?*]/gu, "-")
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/-+/gu, "-")
    .replaceAll(/^[. -]+|[. -]+$/gu, "");
  return sanitized || fallback;
}

function normalizeMarkdown(markdown: string): string {
  return `${markdown.trim()}\n`;
}

export function createProfileService(
  store: LocalDataStore,
  options: ProfileServiceOptions,
): ProfileService {
  const repository = options.repository ?? new LocalProfileRepository(store);
  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? randomUUID;
  let currentProfileId = options.manifest.currentProfileId;

  async function selectProfile(profileId: string, updatedAt: string): Promise<void> {
    const manifest = await store.readManifest();
    await store.writeManifest({
      ...manifest,
      currentProfileId: profileId,
      updatedAt,
    });
    currentProfileId = profileId;
  }

  return {
    get currentProfileId() {
      return currentProfileId;
    },
    async create(input) {
      const draft = profileDraftSchema.parse(input);
      const id = createId();
      const timestamp = now().toISOString();
      const markdown = normalizeMarkdown(draft.markdown);
      const fileStem = `${safeFilePart(draft.name, "个人")}-${safeFilePart(
        draft.targetRole,
        "目标岗位",
      )}`;
      const versionedFile = await store.writeVersionedMarkdown(
        `profiles/${id}`,
        fileStem,
        markdown,
      );
      const profile: ProfileRecord = {
        id,
        name: draft.name,
        targetRole: draft.targetRole,
        markdownPath: versionedFile.relativePath,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      try {
        await repository.save(profile);
        await selectProfile(profile.id, timestamp);
      } catch (error) {
        await store.removeFile(versionedFile.relativePath);
        throw error;
      }
      return { profile, markdown, absolutePath: versionedFile.absolutePath };
    },
    get(profileId) {
      return repository.get(profileId);
    },
    async list() {
      const profiles = await repository.list();
      return profiles.toSorted(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id),
      );
    },
    async readMarkdown(profileId) {
      const profile = await repository.get(profileId);
      const markdown = await store.readText(profile.markdownPath);
      if (!markdown.trim()) {
        throw new ProfileError(
          "empty-document",
          `个人信息文件为空：${store.resolvePath(profile.markdownPath)}`,
          "请补充该 Markdown 文件后重新执行 /refresh。",
        );
      }
      return markdown;
    },
    async remove(profileId) {
      await repository.get(profileId);
      await store.removeDirectory(`profiles/${profileId}`);
      const remainingProfiles = await repository.list();
      const manifest = await store.readManifest();
      const { currentProfileId: _currentProfileId, ...manifestWithoutProfile } = manifest;
      const nextProfileId = remainingProfiles.toSorted((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt),
      )[0]?.id;
      const updatedAt = now().toISOString();
      await store.writeManifest({
        ...manifestWithoutProfile,
        updatedAt,
        ...(nextProfileId === undefined ? {} : { currentProfileId: nextProfileId }),
      });
      currentProfileId = nextProfileId;
    },
    async refresh(requestedProfileId) {
      const profileId = requestedProfileId ?? currentProfileId;
      if (!profileId) {
        throw new ProfileError(
          "profile-not-selected",
          "尚未选择个人信息。",
          "请先执行 /add，或从会话列表选择一个个人信息会话。",
        );
      }
      const existingProfile = await repository.get(profileId);
      const markdown = await store.readText(existingProfile.markdownPath);
      if (!markdown.trim()) {
        throw new ProfileError(
          "empty-document",
          `个人信息文件为空：${store.resolvePath(existingProfile.markdownPath)}`,
          "请补充该 Markdown 文件后重新执行 /refresh。",
        );
      }
      const timestamp = now().toISOString();
      const profile = { ...existingProfile, updatedAt: timestamp };
      await repository.save(profile);
      await selectProfile(profile.id, timestamp);
      return {
        profile,
        markdown,
        absolutePath: store.resolvePath(profile.markdownPath),
      };
    },
  };
}
