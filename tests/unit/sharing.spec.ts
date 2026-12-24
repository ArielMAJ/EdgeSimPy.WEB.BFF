import "reflect-metadata";
import RunResolver from "../../src/graphql/resolvers/Run/run.resolver";
import ScenarioResolver from "../../src/graphql/resolvers/Scenario/scenario.resolver";
import SharingResolver, {
  listOf,
} from "../../src/graphql/resolvers/Sharing/sharing.resolver";
import {
  Scope,
  Shareable,
  Visibility,
} from "../../src/graphql/resolvers/Sharing/sharing.types";
import { orchestrator } from "../../src/services/simulation/orchestrator.service";
import storage from "../../src/services/storage";

jest.mock("../../src/services/simulation/orchestrator.service");
jest.mock("../../src/services/storage", () => ({
  __esModule: true,
  default: { createLink: jest.fn(async () => "https://files.test/link") },
}));

const ask = orchestrator as jest.Mock;
const person = {
  id: 7,
  isAdmin: false,
  email: "bia@example.com",
  hasProvenEmail: true,
};
const context = { req: {}, user: Promise.resolve(person) } as any;
/** Of someone else, who shared it */
const shared = {
  uuid: "9f1b1f6e-0f0a-4f0e-8f39-0d4c2f1a7b11",
  mine: false,
  owner_name: "Ana",
  owner_email: null,
  visibility: "public",
  status: "ready",
  counts: {},
  created_at: "2026-12-24T10:00:00",
  updated_at: "2026-12-24T10:00:00",
};

beforeEach(() => {
  jest.clearAllMocks();
  ask.mockResolvedValue(shared);
});

test("who can see a scenario can't replace its file", async () => {
  const replace = new ScenarioResolver().replaceScenarioFile(context, "x");
  await expect(replace).rejects.toThrow("Only its owner");
  expect(storage.createLink).not.toHaveBeenCalled();

  ask.mockResolvedValue({ ...shared, mine: true });
  await new ScenarioResolver().replaceScenarioFile(context, "x");
  expect(storage.createLink).toHaveBeenCalledTimes(1);
});

test("who can see a simulation can't start it", async () => {
  const start = new RunResolver().startRun(context, "x");
  await expect(start).rejects.toThrow("Only its owner");
  expect(storage.createLink).not.toHaveBeenCalled();
});

test("only admins ask for everyone's", async () => {
  const args = { limit: 10, offset: 0, scope: Scope.everyone, search: "" };
  expect(() => listOf(person, Shareable.run, args)).toThrow("Only admins");
  expect(ask).not.toHaveBeenCalled();
  await listOf({ ...person, isAdmin: true }, Shareable.run, args);
  expect(ask).toHaveBeenCalledTimes(1);
});

test("an id can't change the address of a request", async () => {
  for (const id of ["../limits?x=", ".."]) {
    const answer = new SharingResolver().sharing(context, Shareable.run, id);
    await expect(answer).rejects.toThrow("It was not found");
  }
  expect(ask).not.toHaveBeenCalled();
});

test("shares only with emails", async () => {
  const share = new SharingResolver().share(context, Shareable.run, "x", {
    visibility: Visibility.private,
    emails: ["not an email"],
  });
  await expect(share).rejects.toThrow("email");
});
