import { createHmac, timingSafeEqual } from "crypto";
import { Router } from "express";
import { createReadStream, createWriteStream, promises as fs } from "fs";
import path from "path";
import { Transform } from "stream";
import { pipeline } from "stream/promises";
import {
  FileStorage,
  LINK_LIFETIME_MS,
  LinkOptions,
  StorageOperation,
} from "./types";

export interface LocalStorageConfig {
  directory: string;
  secret: string;
  appUrl: string;
  servicesUrl: string;
}

class FileTooLargeError extends Error {}

/**
 * Stand-in for Vercel Blob when running locally: files in a folder, reached through
 * links that are signed and expire just like the real ones.
 */
export default class LocalStorage implements FileStorage {
  constructor(private readonly config: LocalStorageConfig) {}

  async createLink(
    operation: StorageOperation,
    filePath: string,
    { audience, maxBytes }: LinkOptions
  ): Promise<string> {
    const { appUrl, servicesUrl } = this.config;
    const expires = String(Date.now() + LINK_LIFETIME_MS);
    const limit = String(maxBytes ?? 0);
    const query = new URLSearchParams({
      operation,
      expires,
      limit,
      signature: this.sign(operation, filePath, expires, limit),
    });
    const base = audience === "app" ? appUrl : servicesUrl;
    return `${base}/storage/${filePath}?${query}`;
  }

  async remove(paths: string[]): Promise<void> {
    await Promise.all(
      paths.map((file) => fs.rm(this.locate(file), { force: true }))
    );
  }

  router(): Router {
    const router = Router();

    router.use((req, res, next) => {
      res.set({
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Cache-Control": "no-store",
      });
      if (req.method === "OPTIONS") {
        res.sendStatus(204);
        return;
      }
      if (!this.isAllowed(req.method, req.path.slice(1), req.query)) {
        res.status(403).json({ error: "Invalid or expired link" });
        return;
      }
      next();
    });

    router.get("/*", (req, res) => {
      res.type(req.path.endsWith(".gz") ? "application/gzip" : "json");
      createReadStream(this.locate(req.path.slice(1)))
        .on("error", () => res.status(404).json({ error: "File not found" }))
        .pipe(res);
    });

    router.put("/*", async (req, res) => {
      const target = this.locate(req.path.slice(1));
      const partial = `${target}.${process.hrtime.bigint()}.partial`;
      const limit = Number(req.query.limit) || Infinity;
      try {
        await fs.mkdir(path.dirname(target), { recursive: true });
        await pipeline(req, limitSize(limit), createWriteStream(partial));
        await fs.rename(partial, target);
        res.json({ pathname: req.path.slice(1) });
      } catch (error) {
        await fs.rm(partial, { force: true });
        if (error instanceof FileTooLargeError) {
          res.status(413).json({ error: "File is too large" });
          return;
        }
        console.error("[LocalStorage] Could not save file", error);
        res.status(500).json({ error: "Could not save file" });
      }
    });

    return router;
  }

  private isAllowed(
    method: string,
    filePath: string,
    query: Record<string, unknown>
  ): boolean {
    const { operation, expires, limit, signature } = query;
    if (
      typeof operation !== "string" ||
      typeof expires !== "string" ||
      typeof limit !== "string" ||
      typeof signature !== "string" ||
      operation.toUpperCase() !== method ||
      Number(expires) < Date.now()
    ) {
      return false;
    }
    const expected = Buffer.from(this.sign(operation, filePath, expires, limit));
    const received = Buffer.from(signature);
    return (
      expected.length === received.length && timingSafeEqual(expected, received)
    );
  }

  private sign(...parts: string[]): string {
    return createHmac("sha256", this.config.secret)
      .update(parts.join("\n"))
      .digest("hex");
  }

  private locate(filePath: string): string {
    const root = path.resolve(this.config.directory);
    const target = path.resolve(root, filePath);
    if (!target.startsWith(root + path.sep)) {
      throw new Error("Path is outside of the storage folder");
    }
    return target;
  }
}

function limitSize(limit: number): Transform {
  let size = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      size += chunk.length;
      callback(size > limit ? new FileTooLargeError() : null, chunk);
    },
  });
}
