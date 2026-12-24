import config from "../../src/config";
import type * as Features from "../../src/services/features/features.service";
import { Rollout } from "../../src/services/features/flags";
import axios from "../../src/utils/axios-instance";

const request = jest.spyOn(axios, "request");
const answer = (value: boolean, reason = "STATIC") =>
  request.mockResolvedValue({
    data: {
      flags: [
        { key: "emails", value, reason },
        { key: "of-an-older-version", value: true, reason },
      ],
    },
  });
const fail = () => request.mockRejectedValue({ code: "ECONNREFUSED" });
const RULES = {
  isOn: true,
  rollout: Rollout.percentage,
  percentage: 20,
  people: [" Ana@Example.com"],
  excludedPeople: [],
};
let service: typeof Features;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  request.mockReset();
  config.ARTA_FLAGS_URL = "http://flags";
  // A new memory for each test
  jest.isolateModules(() => {
    const shared = (module: unknown) => () => ({
      __esModule: true,
      default: module,
    });
    jest.doMock("../../src/config", shared(config));
    jest.doMock("../../src/utils/axios-instance", shared(axios));
    service = require("../../src/services/features/features.service");
  });
});
afterEach(() => jest.useRealTimers());

test("asks for each person, once for many requests", async () => {
  answer(true);
  const answers = await Promise.all(
    ["ana@b.co", "Ana@B.co ", "ana@b.co"].map((who) => service.getActive(who))
  );
  expect(answers).toEqual([["emails"], ["emails"], ["emails"]]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.lastCall![0].data).toEqual({
    context: { targetingKey: "ana@b.co" },
  });
  answer(false, "DEFAULT");
  expect(await service.isOnFor("bia@b.co", "emails")).toBe(false);
  expect(await service.isOnFor("ana@b.co", "emails")).toBe(true);
  jest.advanceTimersByTime(20_000);
  expect(await service.isOnFor("ana@b.co", "emails")).toBe(false);
});

test("shows visitors what some people have", async () => {
  answer(false, "DEFAULT");
  expect(await service.getActive()).toEqual(["emails"]);
  jest.advanceTimersByTime(20_000);
  answer(false, "DISABLED");
  expect(await service.getActive()).toEqual([]);
});

test("keeps the last answer when the service fails", async () => {
  fail();
  expect(await service.isOnFor("a@b.co", "emails")).toBe(false);
  jest.advanceTimersByTime(20_000);
  answer(true);
  expect(await service.isOnFor("a@b.co", "emails")).toBe(true);
  fail();
  for (let times = 0; times < 3; times++) {
    jest.advanceTimersByTime(20_000);
    expect(await service.isOnFor("a@b.co", "emails")).toBe(true);
  }
  // Admins have to know that it isn't working
  await expect(service.getFeatures()).rejects.toThrow("not available");
});

test("a change applies at once", async () => {
  answer(false);
  expect(await service.isOnFor("a@b.co", "emails")).toBe(false);
  request.mockResolvedValue({ data: { changed_at: "2026-12-24T12:00:00Z" } });
  await service.changeFeature("emails", RULES, "Ada");
  expect(request.mock.lastCall![0]).toMatchObject({
    method: "PUT",
    url: "http://flags/flags/emails",
    data: {
      enabled: true,
      rollout: "percentage",
      percentage: 20,
      users: ["ana@example.com"],
      excluded_users: [],
      changed_by: "Ada",
    },
  });
  answer(true);
  expect(await service.isOnFor("a@b.co", "emails")).toBe(true);
});

test.each([
  ["no such feature", "other", {}],
  ["not complete", "emails", { people: ["ana"] }],
  ["two lists", "emails", { excludedPeople: ["ana@example.com"] }],
  ["0 to 100", "emails", { percentage: 101 }],
])("refuses what is wrong: %s", async (problem, key, rules) => {
  await expect(
    service.changeFeature(key, { ...RULES, ...rules }, "Ada")
  ).rejects.toThrow(problem);
  expect(request).not.toHaveBeenCalled();
});

test("without the service, everything is off", async () => {
  config.ARTA_FLAGS_URL = undefined;
  expect(await service.isOnFor("a@b.co", "emails")).toBe(false);
  await expect(service.changeFeature("emails", RULES, "Ada")).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
