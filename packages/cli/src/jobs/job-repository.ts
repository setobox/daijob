import { jobRecordSchema, type JobRecord } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";

export interface JobRepository {
  get(jobId: string): Promise<JobRecord>;
  list(): Promise<JobRecord[]>;
  save(job: JobRecord): Promise<void>;
}

export class LocalJobRepository implements JobRepository {
  readonly #store: LocalDataStore;

  constructor(store: LocalDataStore) {
    this.#store = store;
  }

  get(jobId: string): Promise<JobRecord> {
    const parsedId = jobRecordSchema.shape.id.parse(jobId);
    return this.#store.readJson(`jobs/${parsedId}/job.json`, jobRecordSchema);
  }

  async list(): Promise<JobRecord[]> {
    const entries = await this.#store.listEntries("jobs");
    const ids = entries.filter((entry) => jobRecordSchema.shape.id.safeParse(entry).success);
    return Promise.all(ids.map((id) => this.get(id)));
  }

  save(job: JobRecord): Promise<void> {
    return this.#store.writeJson(`jobs/${job.id}/job.json`, job, jobRecordSchema);
  }
}
