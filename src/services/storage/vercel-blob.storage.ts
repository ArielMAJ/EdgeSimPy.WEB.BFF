import { del, issueSignedToken, presignUrl } from "@vercel/blob";
import {
  FileStorage,
  LINK_LIFETIME_MS,
  LinkOptions,
  StorageOperation,
} from "./types";

/** Private Vercel Blob store. Credentials come from the connected store. */
export default class VercelBlobStorage implements FileStorage {
  async createLink(
    operation: StorageOperation,
    path: string,
    { maxBytes, fresh, lifetimeMs = LINK_LIFETIME_MS }: LinkOptions
  ): Promise<string> {
    const validUntil = Date.now() + lifetimeMs;
    const token = await issueSignedToken({
      pathname: path,
      operations: [operation],
      validUntil,
      ...(operation === "put" && maxBytes
        ? { maximumSizeInBytes: maxBytes }
        : {}),
    });
    const { presignedUrl } = await presignUrl(
      token,
      operation === "put"
        ? {
            access: "private",
            operation,
            pathname: path,
            validUntil,
            allowOverwrite: true,
            maximumSizeInBytes: maxBytes,
          }
        : {
            access: "private",
            operation,
            pathname: path,
            validUntil,
            useCache: !fresh,
          }
    );
    return presignedUrl;
  }

  async remove(paths: string[]): Promise<void> {
    await del(paths);
  }
}
