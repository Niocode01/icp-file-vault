/**
 * Shared file/path utility functions for CloudVaultX.
 * Single source of truth — import from here, never duplicate locally.
 */

/**
 * Normalizes a folder path to the canonical form used by the backend.
 * Root is always represented as an empty string "".
 */
export function normalizePath(path: string): string {
  if (!path || path === "/" || path === "") return "";
  return path.replace(/^\/+|\/+$/g, "");
}

/**
 * Builds the full blob-storage path for a file inside a folder.
 * Root files → just the filename; nested files → "folder/filename".
 */
export function buildBlobPath(folderPath: string, fileName: string): string {
  const normalized = normalizePath(folderPath);
  return normalized ? `${normalized}/${fileName}` : fileName;
}

/**
 * Returns the parent folder path of a given path.
 * Direct children of root return ""; root itself returns "".
 */
export function getParentPath(path: string): string {
  const normalized = normalizePath(path);
  if (!normalized) return "";
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash === -1 ? "" : normalized.substring(0, lastSlash);
}

export type FileType = "image" | "video" | "pdf" | "document" | "file";

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "avi", "mkv", "wmv"]);
const DOC_EXTS = new Set(["doc", "docx", "txt", "rtf"]);

/**
 * Infers the file type from a filename / extension.
 */
export function getFileType(filename: string): FileType {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (ext === "pdf") return "pdf";
  if (DOC_EXTS.has(ext)) return "document";
  return "file";
}
