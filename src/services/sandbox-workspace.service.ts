import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

export interface SandboxSession {
  runId: string;
  sourcePath: string;
  runRoot: string;
  workspacePath: string;
}

@Injectable()
export class SandboxWorkspaceService {
  private static readonly EXCLUDE_DIRS = new Set([".git", "node_modules", ".tdai", "dist"]);

  public async createSession(sourcePath: string, runId: string): Promise<SandboxSession> {
    const absoluteSource = path.resolve(sourcePath);
    const runRoot = path.join(absoluteSource, ".tdai", "runs", runId);
    const workspacePath = path.join(runRoot, "workspace");

    await mkdir(workspacePath, { recursive: true });
    await this.copySourceEntries(absoluteSource, workspacePath);

    await this.linkNodeModules(absoluteSource, workspacePath);

    return {
      runId,
      sourcePath: absoluteSource,
      runRoot,
      workspacePath,
    };
  }

  private async copySourceEntries(sourcePath: string, workspacePath: string): Promise<void> {
    const entries = await readdir(sourcePath, { withFileTypes: true });

    for (const entry of entries) {
      if (SandboxWorkspaceService.EXCLUDE_DIRS.has(entry.name)) {
        continue;
      }

      const sourceEntry = path.join(sourcePath, entry.name);
      const workspaceEntry = path.join(workspacePath, entry.name);

      await cp(sourceEntry, workspaceEntry, {
        recursive: true,
        filter: (currentPath) => this.shouldCopy(currentPath, sourcePath),
      });
    }
  }

  public async applyChanges(session: SandboxSession): Promise<string[]> {
    const changedFiles: string[] = [];
    const workspaceFiles = await this.listFiles(session.workspacePath, session.workspacePath);

    for (const relativeFile of workspaceFiles) {
      const sourceFile = path.join(session.sourcePath, relativeFile);
      const sandboxFile = path.join(session.workspacePath, relativeFile);

      const changed = await this.fileChanged(sourceFile, sandboxFile);
      if (!changed) {
        continue;
      }

      await mkdir(path.dirname(sourceFile), { recursive: true });
      const content = await readFile(sandboxFile);
      await writeFile(sourceFile, content);
      changedFiles.push(relativeFile);
    }

    return changedFiles;
  }

  public async captureFiles(basePath: string, files: string[]): Promise<Map<string, string>> {
    const snapshots = new Map<string, string>();

    for (const file of files) {
      const absolute = path.resolve(basePath, file);
      try {
        const content = await readFile(absolute, "utf8");
        snapshots.set(this.normalizeRelative(file), content);
      } catch {
        // Ignore files that do not exist yet.
      }
    }

    return snapshots;
  }

  public async enforceSnapshots(
    basePath: string,
    snapshots: Map<string, string>,
  ): Promise<string[]> {
    const restored: string[] = [];

    for (const [file, expectedContent] of snapshots.entries()) {
      const absolute = path.resolve(basePath, file);
      let currentContent: string;

      try {
        currentContent = await readFile(absolute, "utf8");
      } catch {
        await mkdir(path.dirname(absolute), { recursive: true });
        await writeFile(absolute, expectedContent, "utf8");
        restored.push(file);
        continue;
      }

      if (currentContent === expectedContent) {
        continue;
      }

      await writeFile(absolute, expectedContent, "utf8");
      restored.push(file);
    }

    return restored;
  }

  public async removeSession(session: SandboxSession): Promise<void> {
    await rm(session.runRoot, { recursive: true, force: true });
  }

  private shouldCopy(entry: string, sourcePath: string): boolean {
    const relative = path.relative(sourcePath, entry);
    if (!relative) {
      return true;
    }

    const segments = relative.split(path.sep);
    return !segments.some((segment) => SandboxWorkspaceService.EXCLUDE_DIRS.has(segment));
  }

  private async linkNodeModules(sourcePath: string, workspacePath: string): Promise<void> {
    const sourceNodeModules = path.join(sourcePath, "node_modules");
    const workspaceNodeModules = path.join(workspacePath, "node_modules");

    try {
      await access(sourceNodeModules, constants.F_OK);
    } catch {
      return;
    }

    try {
      await symlink(sourceNodeModules, workspaceNodeModules, "junction");
    } catch {
      // Fallback to no symlink if filesystem disallows it.
    }
  }

  private async listFiles(root: string, current: string): Promise<string[]> {
    const output: string[] = [];
    const entries = await readdir(current, { withFileTypes: true });

    for (const entry of entries) {
      if (SandboxWorkspaceService.EXCLUDE_DIRS.has(entry.name)) {
        continue;
      }

      const absolute = path.join(current, entry.name);
      const relative = path.relative(root, absolute);

      if (entry.isDirectory()) {
        const nested = await this.listFiles(root, absolute);
        output.push(...nested);
        continue;
      }

      if (entry.isFile()) {
        output.push(this.normalizeRelative(relative));
      }
    }

    return output;
  }

  private async fileChanged(sourceFile: string, sandboxFile: string): Promise<boolean> {
    try {
      await access(sourceFile, constants.F_OK);
    } catch {
      return true;
    }

    const [sourceHash, sandboxHash] = await Promise.all([
      this.hashFile(sourceFile),
      this.hashFile(sandboxFile),
    ]);

    return sourceHash !== sandboxHash;
  }

  private async hashFile(filePath: string): Promise<string> {
    const content = await readFile(filePath);
    return createHash("sha256").update(content).digest("hex");
  }

  private normalizeRelative(filePath: string): string {
    return filePath.split(path.sep).join("/");
  }
}
