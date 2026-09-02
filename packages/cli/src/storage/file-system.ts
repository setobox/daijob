import { access, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";

export interface WriteTextOptions {
  exclusive?: boolean;
}

export interface DataFileSystem {
  access(path: string): Promise<void>;
  createDirectory(path: string): Promise<void>;
  readDirectory(path: string): Promise<string[]>;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string, options?: WriteTextOptions): Promise<void>;
  rename(source: string, destination: string): Promise<void>;
  remove(path: string): Promise<void>;
  removeDirectory(path: string): Promise<void>;
}

export const nodeDataFileSystem: DataFileSystem = {
  access,
  async createDirectory(path) {
    await mkdir(path, { recursive: true });
  },
  readDirectory: readdir,
  async readText(path) {
    return readFile(path, "utf8");
  },
  async writeText(path, content, options) {
    await writeFile(path, content, {
      encoding: "utf8",
      flag: options?.exclusive ? "wx" : "w",
    });
  },
  rename,
  async remove(path) {
    await rm(path, { force: true });
  },
  async removeDirectory(path) {
    await rm(path, { force: true, recursive: true });
  },
};
