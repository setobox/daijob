import { profileRecordSchema, type ProfileRecord } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";

export interface ProfileRepository {
  get(profileId: string): Promise<ProfileRecord>;
  list(): Promise<ProfileRecord[]>;
  save(profile: ProfileRecord): Promise<void>;
}

export class LocalProfileRepository implements ProfileRepository {
  readonly #store: LocalDataStore;

  constructor(store: LocalDataStore) {
    this.#store = store;
  }

  get(profileId: string): Promise<ProfileRecord> {
    const parsedId = profileRecordSchema.shape.id.parse(profileId);
    return this.#store.readJson(`profiles/${parsedId}/profile.json`, profileRecordSchema);
  }

  async list(): Promise<ProfileRecord[]> {
    const entries = await this.#store.listEntries("profiles");
    const profileIds = entries.filter(
      (entry) => profileRecordSchema.shape.id.safeParse(entry).success,
    );
    return Promise.all(profileIds.map((profileId) => this.get(profileId)));
  }

  save(profile: ProfileRecord): Promise<void> {
    return this.#store.writeJson(
      `profiles/${profile.id}/profile.json`,
      profile,
      profileRecordSchema,
    );
  }
}
