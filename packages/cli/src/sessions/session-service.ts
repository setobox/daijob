import { randomUUID } from "node:crypto";
import type { SessionRecord } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";
import { LocalSessionRepository, type SessionRepository } from "./session-repository.js";

export interface CreateSessionInput {
  kind: SessionRecord["kind"];
  title: string;
  profileId?: string;
  jobId?: string;
}

export interface SessionServiceOptions {
  repository?: SessionRepository;
  now?: () => Date;
  createId?: () => string;
}

export interface SessionService {
  create(input: CreateSessionInput): Promise<SessionRecord>;
  get(sessionId: string): Promise<SessionRecord>;
  list(): Promise<SessionRecord[]>;
  getMostRecent(): Promise<SessionRecord | undefined>;
  save(session: SessionRecord): Promise<void>;
}

export function createSessionService(
  store: LocalDataStore,
  options: SessionServiceOptions = {},
): SessionService {
  const repository = options.repository ?? new LocalSessionRepository(store);
  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? randomUUID;

  async function save(session: SessionRecord): Promise<void> {
    await repository.save(session);
    const manifest = await store.readManifest();
    await store.writeManifest({
      ...manifest,
      updatedAt: session.updatedAt,
      lastSessionId: session.id,
    });
  }

  async function list(): Promise<SessionRecord[]> {
    const sessions = await repository.list();
    return sessions.toSorted(
      (left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt) ||
        left.id.localeCompare(right.id),
    );
  }

  return {
    async create(input) {
      const timestamp = now().toISOString();
      const session: SessionRecord = {
        id: createId(),
        kind: input.kind,
        title: input.title,
        ...(input.profileId === undefined ? {} : { profileId: input.profileId }),
        ...(input.jobId === undefined ? {} : { jobId: input.jobId }),
        createdAt: timestamp,
        updatedAt: timestamp,
        turns: [],
        contents: [],
        toolInvocations: [],
      };
      await save(session);
      return session;
    },
    get(sessionId) {
      return repository.get(sessionId);
    },
    list,
    async getMostRecent() {
      return (await list())[0];
    },
    save,
  };
}
