import express, { Request } from "express";
import { Server } from "http";
import { AddressInfo } from "net";
import { buildSchema } from "graphql/utilities";
import { parse } from "graphql/language";
import { validate } from "graphql/validation";
import {
  addressOf,
  acceptOnlyQueries,
  allowOnlyTheApp,
  answerNotFound,
  answerWrongRequests,
  limitAddress,
  protect,
  refuseStrangeText,
} from "../../src/services/protection/middlewares";
import { limitQuerySize } from "../../src/services/protection/query-size";
import { idIn } from "../../src/services/simulation/ids";
import { consume } from "../../src/services/protection/rate-limits";

const APP = "http://localhost:5173";

describe("Requests", () => {
  let server: Server;
  let url: string;

  beforeAll(() => {
    const app = express();
    app.use(allowOnlyTheApp, limitAddress);
    app.get("/", (_req, res) => res.json({ ok: true }));
    server = app.listen(0);
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => server.close());

  const get = (origin?: string, method = "GET") =>
    fetch(url, { method, headers: origin ? { origin } : {} });

  it("lets the app in, and no other site", async () => {
    const allowed = await get(APP);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(APP);
    expect((await get(APP, "OPTIONS")).status).toBe(204);

    for (const origin of [
      "https://example.com",
      `${APP}.example.com`,
      "null",
    ]) {
      const refused = await get(origin);
      expect(refused.status).toBe(403);
      expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("lets phones in, which send no origin", async () => {
    expect((await get()).status).toBe(200);
  });

  it("stops an address that asks too much", async () => {
    const answers = await Promise.all(Array.from({ length: 700 }, () => get()));
    const refused = answers.filter(({ status }) => status === 429);
    expect(refused.length).toBeGreaterThanOrEqual(100);
    expect(Number(refused[0].headers.get("retry-after"))).toBeGreaterThan(0);
    const { errors } = (await refused[0].json()) as any;
    expect(errors[0].code).toBe("TOO_MANY_REQUESTS");
  });
});

describe("Limits", () => {
  it("counts simultaneous tries one by one", async () => {
    const tries = await Promise.allSettled(
      Array.from({ length: 1000 }, () => consume("login", "1.2.3.4 ana"))
    );
    expect(tries.filter(({ status }) => status === "fulfilled")).toHaveLength(
      10
    );
    await expect(consume("login", "1.2.3.4 bruno")).resolves.toBeUndefined();
  });

  it("doesn't believe an address the client writes", () => {
    const request = (remoteAddress: string) =>
      ({
        headers: { "x-real-ip": "9.9.9.9", "x-forwarded-for": "9.9.9.9" },
        socket: { remoteAddress },
      }) as unknown as Request;
    expect(addressOf(request("1.2.3.4"))).toBe("1.2.3.4");
    expect(addressOf(request("2001:db8:1:2:aaaa::1"))).toBe(
      addressOf(request("2001:db8:1:2:bbbb::9"))
    );
  });
});

describe("Size of queries", () => {
  const schema = buildSchema("type Query { a: Query, b: Int }");
  const errors = (query: string) =>
    validate(schema, parse(query), [limitQuerySize]).length;
  const repeat = (count: number, field: string) =>
    Array.from({ length: count }, (_, i) => `x${i}: ${field}`).join(" ");

  it("accepts what the app asks", () => {
    expect(errors(`{ a { ${repeat(40, "b")} } }`)).toBe(0);
  });

  it("refuses the same thing many times in one request", () => {
    expect(errors(`{ ${repeat(6, "b")} }`)).toBe(1);
    expect(errors(`{ a { ${repeat(201, "b")} } }`)).toBe(1);
  });

  it("isn't fooled by fragments", () => {
    const fragment = `fragment F on Query { ${repeat(3, "b")} }`;
    expect(errors(`{ ...F ...F } ${fragment}`)).toBe(1);
    const bomb = Array.from(
      { length: 20 },
      (_, i) => `fragment F${i} on Query { ${repeat(9, `a { ...F${i + 1} }`)} }`
    ).join(" ");
    expect(errors(`{ a { ...F0 } } ${bomb} fragment F20 on Query { b }`)).toBe(
      1
    );
    expect(errors("{ a { ...L } } fragment L on Query { a { ...L } }")).toBe(0);
  });
});

describe("What arrives", () => {
  let server: Server;
  let url: string;

  beforeAll(() => {
    const app = express();
    app.use(protect, express.json({ limit: "1kb" }), refuseStrangeText);
    app.use("/graphql", acceptOnlyQueries);
    app.post(["/", "/graphql"], (_req, res) => res.json({ ok: true }));
    app.use(answerNotFound);
    app.use(answerWrongRequests);
    server = app.listen(0);
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => server.close());

  const post = (body: string) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

  it("can have any language and emojis", async () => {
    const body = JSON.stringify({ name: "São João 😀 東京\n\ttab" });
    expect((await post(body)).status).toBe(200);
  });

  it("can't have what a database refuses", async () => {
    for (const body of [
      '{"a":{"b":["x\\u0000"]}}',
      '{"a\\u0000":1}',
      '{"a":"\\ud800"}',
    ]) {
      expect((await post(body)).status).toBe(400);
    }
  });

  it("is only a query sent as JSON", async () => {
    const send = async (path: string, method: string, type = "", body = "") => {
      const response = await fetch(url + path, {
        method,
        ...(type && { headers: { "Content-Type": type }, body }),
      });
      expect(response.headers.get("content-type")).toMatch(/json/);
      expect(await response.text()).not.toMatch(/apollo|graphql|cannot/i);
      return response.status;
    };
    const json = "application/json";
    expect(await send("graphql", "POST", json, '{"query":"{ a }"}')).toBe(200);
    expect(await send("graphql?query={a}", "GET")).toBe(400);
    expect(await send("graphql", "POST", "text/plain", "{ a }")).toBe(400);
    for (const body of ["[]", "{}", '{"query":1}']) {
      expect(await send("graphql", "POST", json, body)).toBe(400);
    }
    expect(await send(".env", "GET")).toBe(404);
  });

  it("is refused without showing how this works", async () => {
    for (const [body, status] of [
      ["{", 400],
      [JSON.stringify("x".repeat(2000)), 413],
    ] as const) {
      const response = await post(body);
      expect(response.status).toBe(status);
      expect(await response.text()).not.toMatch(/ at |node_modules|JSON/);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
});

describe("Ids", () => {
  it("don't lead to another address", () => {
    const uuid = "0a9f3b52-8f0e-4b6e-9d5c-0a4f7f6f3c11";
    expect(idIn(uuid)).toBe(uuid);
    for (const id of ["", ".", "..", "../people", "%2e%2e", "a?b", "a b"]) {
      expect(() => idIn(id)).toThrow("It was not found");
    }
  });
});
