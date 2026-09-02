import { sessionRecordSchema, type SessionRecord } from "../domain/index.js";
import { DataStoreError, type LocalDataStore } from "../storage/index.js";

export interface SessionRepository {
  delete(sessionId: string): Promise<void>;
  get(sessionId: string): Promise<SessionRecord>;
  list(): Promise<SessionRecord[]>;
  save(session: SessionRecord): Promise<void>;
}

function assertSessionId(sessionId: string): void {
  const result = sessionRecordSchema.shape.id.safeParse(sessionId);

  if (!result.success) {
    throw new DataStoreError({
      code: "invalid-data",
      message: "会话 ID 格式不正确。",
      path: sessionId,
      cause: result.error,
    });
  }
}

export class LocalSessionRepository implements SessionRepository {
  readonly #store: LocalDataStore;

  constructor(store: LocalDataStore) {
    this.#store = store;
  }

  async delete(sessionId: string): Promise<void> {
    assertSessionId(sessionId);
    await this.#store.removeFile(`sessions/${sessionId}.json`);
  }

  async get(sessionId: string): Promise<SessionRecord> {
    assertSessionId(sessionId);
    return this.#store.readJson(`sessions/${sessionId}.json`, sessionRecordSchema);
  }

  async list(): Promise<SessionRecord[]> {
    return this.#store.listJson("sessions", sessionRecordSchema);
  }

  async save(session: SessionRecord): Promise<void> {
    await this.#store.writeJson(`sessions/${session.id}.json`, session, sessionRecordSchema);
  }
}
