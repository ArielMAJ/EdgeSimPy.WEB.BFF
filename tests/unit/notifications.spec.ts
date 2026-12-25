import "reflect-metadata";

const work: Promise<unknown>[] = [];
jest.mock("@vercel/functions", () => ({
  waitUntil: (promise: Promise<unknown>) => work.push(promise),
}));
jest.mock("../../src/services/features/features.service");
jest.mock("../../src/services/simulation/orchestrator.service");
import config from "../../src/config";
import PublicationResolver from "../../src/graphql/resolvers/Algorithm/publication.resolver";
import SharingResolver from "../../src/graphql/resolvers/Sharing/sharing.resolver";
import {
  Shareable,
  Visibility,
} from "../../src/graphql/resolvers/Sharing/sharing.types";
import { isOnFor } from "../../src/services/features/features.service";
import { orchestrator } from "../../src/services/simulation/orchestrator.service";
import axios from "../../src/utils/axios-instance";

const ID = "9f1b1f6e-0f0a-4f0e-8f39-0d4c2f1a7b11";
const ask = orchestrator as jest.Mock;
const on = isOnFor as jest.Mock;
const request = jest.spyOn(axios, "request");
let people = 100;
const by = (changes = {}) =>
  ({
    req: { headers: { authorization: "Bearer ana" } },
    user: Promise.resolve({
      id: people++,
      name: "Ana",
      email: "ana@example.com",
      isAdmin: false,
      hasProvenEmail: true,
      ...changes,
    }),
  }) as any;
const share = (
  context: any,
  before: string[],
  now: string[],
  kind = Shareable.algorithm,
  found: object = { name: "Best fit" }
) => {
  ask
    .mockResolvedValueOnce({ visibility: "private", emails: before })
    .mockResolvedValueOnce({ visibility: "private", emails: now })
    .mockResolvedValueOnce(found);
  return new SharingResolver().share(context, kind, ID, {
    visibility: Visibility.private,
    emails: now,
  });
};
const sent = async () => {
  await Promise.all(work.splice(0));
  return request.mock.calls
    .filter(([call]) => call!.url!.endsWith("/emails"))
    .map(([call]) => call!.data as any);
};

beforeEach(() => {
  ask.mockReset();
  request.mockReset().mockResolvedValue({ data: {} });
  on.mockReset().mockResolvedValue(true);
  Object.assign(config, {
    NOTIFICATIONS_URL: "http://notifications",
    NOTIFICATIONS_API_KEY: "key",
    APP_URL: "http://app",
    ADMIN_EMAILS: ["owner@example.com"],
  });
});

test("tells only who was added", async () => {
  await share(
    by(),
    ["old@example.com"],
    ["old@example.com", "bia@example.com"]
  );
  expect(await sent()).toEqual([
    expect.objectContaining({
      template: "shared-with-you",
      to: "bia@example.com",
      from_name: "Ana",
      link: `http://app/algorithms/${ID}`,
    }),
  ]);
});

const LANGUAGES = { "bia@example.com": "pt-BR", "caio@example.com": null };
const inTheirLanguages = () =>
  request.mockImplementation(async ({ url }) => ({
    data: url!.endsWith("/user/languages") ? { languages: LANGUAGES } : {},
  }));

test("writes to each person in their language", async () => {
  inTheirLanguages();
  await share(by(), [], ["bia@example.com", "caio@example.com"]);
  const [bia, caio] = await sent();
  expect(bia.language).toBe("pt-BR");
  expect(caio).not.toHaveProperty("language");
  const [asked] = request.mock.calls[0];
  expect(asked).toMatchObject({
    url: expect.stringMatching(/\/user\/languages$/),
    data: { emails: ["bia@example.com", "caio@example.com"] },
    headers: { Authorization: "Bearer ana" },
  });
});

test.each([
  [Shareable.algorithm, { name: "Best fit" }, "an algorithm", "Best fit"],
  [Shareable.scenario, { name: "Salvador" }, "a scenario", "Salvador"],
  [
    Shareable.run,
    { scenario_name: "Salvador", algorithm_name: "Best fit" },
    "the results of a simulation",
    "Salvador · Best fit",
  ],
  [
    Shareable.run,
    { scenario_name: "Salvador", algorithm_name: null },
    "the results of a simulation",
    "Salvador",
  ],
])("says what was shared: %s", async (kind, found, en, name) => {
  await share(by(), [], ["bia@example.com"], kind, found);
  const [{ item }] = await sent();
  expect(item).toMatchObject({ kind: { en }, name });
  expect(Object.keys(item.kind)).toEqual(["en", "pt-BR", "es"]);
  expect(ask).toHaveBeenLastCalledWith(
    expect.anything(),
    "GET",
    `/${kind}/${ID}`
  );
});

test("tells even without the name or the language", async () => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  request.mockImplementation(async ({ url }) => {
    if (url!.endsWith("/user/languages")) throw { response: { status: 404 } };
    return { data: {} };
  });
  const shared = share(by(), [], ["bia@example.com"]);
  ask.mockReset();
  ask
    .mockResolvedValueOnce({ visibility: "private", emails: [] })
    .mockResolvedValueOnce({ visibility: "private", emails: ["bia@example.com"] })
    .mockRejectedValueOnce(new Error("gone"));
  await shared;
  const [email] = await sent();
  expect(email.item).toMatchObject({ kind: { es: "un algoritmo" }, name: null });
  expect(email).not.toHaveProperty("language");
});

test("nobody is told with emails off, or by an email nobody confirmed", async () => {
  on.mockResolvedValue(false);
  await share(by(), [], ["bia@example.com"]);
  expect(await sent()).toEqual([]);
  on.mockResolvedValue(true);
  await share(by({ hasProvenEmail: false }), [], ["bia@example.com"]);
  expect(await sent()).toEqual([]);
});

test("sharing works even when the email fails, and with too many of them", async () => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  request.mockRejectedValue({ code: "ECONNREFUSED" });
  const many = Array.from({ length: 40 }, (_, i) => `p${i}@example.com`);
  await expect(share(by(), [], many)).resolves.toBeTruthy();
  expect(await sent()).toHaveLength(30);
});

const paper = { url: "", title: "A paper", authors: "", abstract: "" };
const asked = (status: string) => ({
  uuid: ID,
  status,
  paper,
  reason: "",
  created_at: "2026-12-24T10:00:00",
});

test("admins are told about what waits, and not about what is approved", async () => {
  const resolver = new PublicationResolver();
  ask.mockResolvedValue(asked("pending"));
  await resolver.askToPublish(by(), ID, paper);
  expect(await sent()).toEqual([
    expect.objectContaining({
      template: "approval-requested",
      item: expect.objectContaining({ name: null }),
      to: "owner@example.com",
      link: "http://app/admin",
    }),
  ]);
  request.mockClear();
  ask.mockResolvedValue(asked("approved"));
  await resolver.askToPublish(by({ isAdmin: true }), ID, paper);
  expect(await sent()).toEqual([]);
});

test("a paper needs a title and a real link", async () => {
  const resolver = new PublicationResolver();
  for (const [changes, message] of [
    [{ title: "", authors: "Ana" }, "title"],
    [{ url: "javascript:alert(1)" }, "https://"],
    [{ title: "x".repeat(301) }, "300"],
  ] as const) {
    const answer = resolver.askToPublish(by(), ID, { ...paper, ...changes });
    await expect(answer).rejects.toThrow(message);
  }
  expect(ask).not.toHaveBeenCalled();
});

test("only admins see and decide what waits", async () => {
  const resolver = new PublicationResolver();
  const person = by();
  await expect(resolver.publicationRequests(person)).rejects.toThrow("admins");
  await expect(
    resolver.decidePublication(person, ID, true, "")
  ).rejects.toThrow("admins");
  const admin = by({ isAdmin: true });
  await expect(
    resolver.decidePublication(admin, "../people", true, "")
  ).rejects.toThrow("not found");
  expect(ask).not.toHaveBeenCalled();
});
