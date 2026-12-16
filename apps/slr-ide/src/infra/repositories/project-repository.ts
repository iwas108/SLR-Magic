import { desc, eq } from 'drizzle-orm';
import type { ProjectRepositoryPort } from '@/application/ports';
import type { Project } from '@/domain/project/project';
import {
  DEFAULT_PDFISH_CONFIG,
  parseProjectPdfishConfig,
  type ProjectHostingMode,
} from '@/domain/project/project-isolation';
import type { DrizzleDb } from '../db/connection';
import { projectsTable } from '../db/schema';

function mapRowToProject(row: typeof projectsTable.$inferSelect): Project {
  const hostingMode: ProjectHostingMode =
    row.hostingMode === 'lan' ? 'lan' : 'loopback';
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    domainContext: row.domainContext,
    pdfishConfig: parseProjectPdfishConfig(row.pdfishConfigJson),
    hostingMode,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class SqliteProjectRepository implements ProjectRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  listAll(): Project[] {
    const rows = this.db
      .select()
      .from(projectsTable)
      .orderBy(desc(projectsTable.createdAt))
      .all();
    return rows.map(mapRowToProject);
  }

  findById(projectId: string): Project | null {
    const row = this.db
      .select()
      .from(projectsTable)
      .where(eq(projectsTable.id, projectId))
      .get();
    if (!row) {
      return null;
    }
    return mapRowToProject(row);
  }

  insert(project: Project): void {
    this.db
      .insert(projectsTable)
      .values({
        id: project.id,
        name: project.name,
        description: project.description,
        domainContext: project.domainContext ?? 'general',
        pdfishConfigJson: JSON.stringify(
          project.pdfishConfig ?? DEFAULT_PDFISH_CONFIG
        ),
        hostingMode: project.hostingMode ?? 'loopback',
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      })
      .run();
  }

  update(projectId: string, project: Project): void {
    this.db
      .update(projectsTable)
      .set({
        name: project.name,
        description: project.description,
        domainContext: project.domainContext ?? 'general',
        pdfishConfigJson: JSON.stringify(
          project.pdfishConfig ?? DEFAULT_PDFISH_CONFIG
        ),
        hostingMode: project.hostingMode ?? 'loopback',
        updatedAt: project.updatedAt,
      })
      .where(eq(projectsTable.id, projectId))
      .run();
  }

  delete(projectId: string): boolean {
    const result = this.db
      .delete(projectsTable)
      .where(eq(projectsTable.id, projectId))
      .run();
    return result.changes > 0;
  }
}
