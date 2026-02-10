import { BaseSandbox } from "deepagents";
import type { ExecuteResponse, FileDownloadResponse, FileUploadResponse } from "deepagents";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ShellExecutorService } from "./shell-executor.service.js";

export class LocalShellSandbox extends BaseSandbox {
  public readonly id: string;

  public constructor(
    private readonly rootDir: string,
    private readonly shellExecutor: ShellExecutorService,
    private readonly timeoutMs: number,
    private readonly signal?: AbortSignal,
  ) {
    super();
    this.id = `local-shell:${Date.now()}`;
  }

  public override async execute(command: string): Promise<ExecuteResponse> {
    return this.shellExecutor.run(command, {
      cwd: this.rootDir,
      timeoutMs: this.timeoutMs,
      maxOutputChars: 50_000,
      signal: this.signal,
    });
  }

  public override async uploadFiles(
    files: Array<[string, Uint8Array]>,
  ): Promise<FileUploadResponse[]> {
    const responses: FileUploadResponse[] = [];

    for (const [targetPath, content] of files) {
      try {
        const resolved = this.resolvePath(targetPath);
        await mkdir(path.dirname(resolved), { recursive: true });
        await writeFile(resolved, content);
        responses.push({ path: targetPath, error: null });
      } catch (error) {
        responses.push({
          path: targetPath,
          error: this.mapPathError(error),
        });
      }
    }

    return responses;
  }

  public override async downloadFiles(paths: string[]): Promise<FileDownloadResponse[]> {
    const responses: FileDownloadResponse[] = [];

    for (const targetPath of paths) {
      try {
        const resolved = this.resolvePath(targetPath);
        const content = await readFile(resolved);
        responses.push({ path: targetPath, content: new Uint8Array(content), error: null });
      } catch (error) {
        responses.push({
          path: targetPath,
          content: null,
          error: this.mapPathError(error),
        });
      }
    }

    return responses;
  }

  private resolvePath(rawPath: string): string {
    const sanitized = rawPath.replaceAll("\\", "/");
    const relative = sanitized.startsWith("/") ? sanitized.slice(1) : sanitized;
    const resolved = path.resolve(this.rootDir, relative);
    const rootWithSeparator = `${this.rootDir}${path.sep}`;

    if (resolved !== this.rootDir && !resolved.startsWith(rootWithSeparator)) {
      throw Object.assign(new Error("Path escapes sandbox"), { code: "EACCES" });
    }

    return resolved;
  }

  private mapPathError(error: unknown): "file_not_found" | "permission_denied" | "is_directory" | "invalid_path" {
    if (error && typeof error === "object" && "code" in error) {
      const code = String(error.code);
      if (code === "ENOENT") {
        return "file_not_found";
      }

      if (code === "EACCES" || code === "EPERM") {
        return "permission_denied";
      }

      if (code === "EISDIR") {
        return "is_directory";
      }
    }

    return "invalid_path";
  }
}
