/**
 * Persistence boundary. Phase 1 keeps a single project in localStorage; the
 * async interface is the one a future HTTP API (with auth and a database on
 * the server) will implement, so the UI will not need to change.
 */
export interface Project {
  id: string;
  title: string;
  /** Pattern source, one round per line. */
  pattern: string;
  updatedAt: string;
}

export interface ProjectStore {
  load(id: string): Promise<Project | null>;
  save(project: Project): Promise<void>;
}

export class LocalProjectStore implements ProjectStore {
  // "v2": the pattern syntax gained round numbers and explicit starts in
  // phase 1 review, so earlier local drafts are not reloaded.
  constructor(private readonly prefix = "crochet-ide:v2:project:") {}

  async load(id: string): Promise<Project | null> {
    const raw = localStorage.getItem(this.prefix + id);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Project;
    } catch {
      return null;
    }
  }

  async save(project: Project): Promise<void> {
    localStorage.setItem(this.prefix + project.id, JSON.stringify(project));
  }
}
