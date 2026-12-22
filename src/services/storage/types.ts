export type StorageOperation = "get" | "put";

/** Who will open the link. Matters locally, where containers use other hosts. */
export type LinkAudience = "app" | "services";

export interface LinkOptions {
  audience: LinkAudience;
  maxBytes?: number;
  /** For files that can be replaced: always read the latest version. */
  fresh?: boolean;
}

export interface FileStorage {
  /** Creates a short-lived link that allows one operation on one file. */
  createLink(
    operation: StorageOperation,
    path: string,
    options: LinkOptions
  ): Promise<string>;
  remove(paths: string[]): Promise<void>;
}

export const LINK_LIFETIME_MS = 60 * 60 * 1000;
