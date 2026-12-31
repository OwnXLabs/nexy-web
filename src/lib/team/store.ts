// Each person's projects: one file per project under their own folder, written one change at a time.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { Project } from "./model.ts";

const DIR = path.join(process.env.NEXY_DATA_DIR ?? "/var/lib/nexy", "projects");
const ID = /^[a-f0-9]{32}$/, OWNER = /^o_[a-z0-9_]{1,60}$/;
export const MAX_PROJECTS = 30;

const folder = (owner: string) => { if (!OWNER.test(owner)) throw new Error("no such person"); return path.join(DIR, owner); };
const missing = (e: any) => { if (e?.code !== "ENOENT") throw e; return null; };

export async function get(owner: string, id: string): Promise<Project | null> {
  if (!ID.test(id)) return null;
  const raw = await fs.readFile(path.join(folder(owner), `${id}.json`), "utf8").catch(missing);
  return raw === null ? null : JSON.parse(raw) as Project;
}

export async function save(owner: string, p: Project): Promise<void> {
  p.updatedAt = Date.now();
  await fs.mkdir(folder(owner), { recursive: true, mode: 0o700 });
  const file = path.join(folder(owner), `${p.id}.json`), tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(p), { mode: 0o600 });
  await fs.rename(tmp, file);
}

export async function list(owner: string): Promise<Project[]> {
  const names = await fs.readdir(folder(owner)).catch(missing) ?? [];
  const all = await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => get(owner, n.slice(0, -5)).catch((e) => {
    console.warn(`[nexy] project ${n} unreadable: ${(e as Error).message}`);
    return null;
  })));
  return all.filter((p): p is Project => !!p).sort((a, b) => b.updatedAt - a.updatedAt);
}

const writes = new Map<string, Promise<unknown>>();
/** Read, change and save, after any change already under way: teammates finish together and nobody's work is lost. */
export function update<T>(owner: string, id: string, fn: (p: Project) => T): Promise<{ project: Project; out: T } | null> {
  const key = `${owner}/${id}`;
  const run = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const project = await get(owner, id);
    if (!project) return null;
    const out = fn(project);
    await save(owner, project);
    return { project, out };
  });
  writes.set(key, run);
  void run.finally(() => { if (writes.get(key) === run) writes.delete(key); }).catch(() => {});
  return run;
}

export async function remove(owner: string, id: string): Promise<boolean> {
  if (!ID.test(id)) return false;
  return (await fs.rm(path.join(folder(owner), `${id}.json`)).then(() => true, missing)) ?? false;
}
