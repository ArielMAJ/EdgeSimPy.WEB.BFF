import express from "express";
import { mkdtempSync, rmSync } from "fs";
import { Server } from "http";
import { AddressInfo } from "net";
import { tmpdir } from "os";
import path from "path";
import LocalStorage from "../../src/services/storage/local.storage";

const FILE = "accounts/1/scenarios/a.json";

describe("Local storage", () => {
  let server: Server;
  let storage: LocalStorage;
  let directory: string;

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "storage-"));
    const app = express();
    server = app.listen(0);
    const url = `http://localhost:${(server.address() as AddressInfo).port}`;
    storage = new LocalStorage({
      directory,
      secret: "a-secret-for-the-tests",
      appUrl: url,
      servicesUrl: url,
    });
    app.use("/storage", storage.router());
  });

  afterAll(() => {
    server.close();
    rmSync(directory, { recursive: true });
  });

  const put = async (body: string, maxBytes?: number) => {
    const link = await storage.createLink("put", FILE, {
      audience: "app",
      maxBytes,
    });
    return fetch(link, { method: "PUT", body });
  };
  const get = async () =>
    fetch(await storage.createLink("get", FILE, { audience: "app" }));

  it("saves, reads and removes a file", async () => {
    expect((await put('{"a":1}')).status).toBe(200);
    expect(await (await get()).json()).toEqual({ a: 1 });
    await storage.remove([FILE]);
    expect((await get()).status).toBe(404);
  });

  it("keeps the previous file when the new one is too large", async () => {
    await put('"old"');
    expect((await put('"a much larger file"', 5)).status).toBe(413);
    expect(await (await get()).json()).toBe("old");
  });

  it("refuses links used for something else", async () => {
    const link = await storage.createLink("get", FILE, { audience: "app" });
    expect((await fetch(link, { method: "PUT", body: "x" })).status).toBe(403);
    expect((await fetch(link.replace("/1/", "/2/"))).status).toBe(403);
    expect(
      (await fetch(link.replace(/expires=\d+/, "expires=9999999999999"))).status
    ).toBe(403);
  });

  it("refuses expired links", async () => {
    const link = await storage.createLink("get", FILE, { audience: "app" });
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now + 2 * 3600_000);
    expect((await fetch(link)).status).toBe(403);
    clock.mockRestore();
  });

  it("never leaves its folder", async () => {
    await expect(storage.remove(["../outside.json"])).rejects.toThrow();
  });
});
