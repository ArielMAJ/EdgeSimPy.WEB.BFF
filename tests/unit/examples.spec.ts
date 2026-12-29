import "reflect-metadata";

jest.mock("../../src/services/simulation/orchestrator.service");
jest.mock("../../src/services/authentication/session.service");
import RunResolver from "../../src/graphql/resolvers/Run/run.resolver";
import AlgorithmResolver from "../../src/graphql/resolvers/Algorithm/algorithm.resolver";
import TipsResolver from "../../src/graphql/resolvers/Usage/tips.resolver";
import {
  requireUser,
  requireUserToChange,
} from "../../src/services/authentication/session.service";
import {
  addressOf,
  findExample,
} from "../../src/services/simulation/examples.service";
import { orchestrator } from "../../src/services/simulation/orchestrator.service";

const ask = orchestrator as jest.Mock;
const user = { id: 7, isAdmin: false, email: "ana@example.com" };
const UUID = "9f1b1f6e-0f0a-4f0e-8f39-0d4c2f1a7b11";
const example = (standard: string, uuid: string, latest = 2) => ({
  standard,
  uuid,
  name: standard,
  latest_version: latest,
  standard_version: 2,
  created_at: "2026-12-25T00:00:00",
  updated_at: "2026-12-25T00:00:00",
});
const THEA = "11111111-0f0a-4f0e-8f39-0d4c2f1a7b11";

beforeEach(() => {
  ask
    .mockReset()
    .mockResolvedValue([example("thea", THEA), example("ignis", UUID)]);
  (requireUser as jest.Mock).mockResolvedValue(user);
  (requireUserToChange as jest.Mock).mockResolvedValue(user);
});

test("one that comes with the system opens by its name", async () => {
  expect(await addressOf(user, "thea")).toBe(`/algorithms/${THEA}`);
  expect(ask).toHaveBeenCalledWith(user, "GET", "/algorithms/standard");
  ask.mockClear();
  expect(await addressOf(user, UUID)).toBe(`/algorithms/${UUID}`);
  expect(ask).not.toHaveBeenCalled();
});

test("what isn't a name of one never gets to an address", async () => {
  for (const id of ["..", "../people", "a b", "Thea", "", "x".repeat(41)]) {
    await expect(addressOf(user, id)).rejects.toThrow("not found");
  }
  expect(ask).not.toHaveBeenCalled();
  await expect(addressOf(user, "hidden")).rejects.toThrow("not found");
  expect(await findExample(user, "hidden")).toBeUndefined();
});

test("they have their name as the id, the first ones first", async () => {
  const listed = await new AlgorithmResolver().algorithms({} as any);
  expect(listed.map(({ id }) => id)).toEqual(["ignis", "thea"]);
  expect(listed.every(({ isExample }) => isExample)).toBe(true);
});

test("they run by their UUID, like the ones of people", async () => {
  const runs = new RunResolver() as any;
  const input = { algorithm: "thea", algorithmVersion: 2 };
  expect(await runs.algorithmOf(user, input)).toEqual({
    algorithm_uuid: THEA,
    algorithm_version: 2,
  });
});

test("the license is shown only when there is one", async () => {
  const source_url = "https://github.com/someone/algorithms";
  const thea = { ...example("thea", THEA), license: "GPL-3.0", source_url };
  const ignis = { ...example("ignis", UUID), license: null, source_url };
  ask.mockResolvedValue([thea, ignis]);
  const listed = await new AlgorithmResolver().algorithms({} as any);
  expect(listed).toMatchObject([
    { id: "ignis", license: null, sourceUrl: source_url },
    { id: "thea", license: "GPL-3.0", sourceUrl: source_url },
  ]);
});

test("says which ones are instant, and earlier services say nothing", async () => {
  ask.mockResolvedValue([
    example("thea", THEA),
    { ...example("fast", UUID), is_instant: true },
  ]);
  const listed = await new AlgorithmResolver().algorithms({} as any);
  expect(listed.map(({ isInstant }) => isInstant)).toEqual([true, false]);
});

test("only the names of tips go to an address", async () => {
  const tips = new TipsResolver();
  await tips.closeTip({} as any, "new-simulation");
  expect(ask).toHaveBeenLastCalledWith(
    user,
    "PUT",
    "/accounts/me/closed-tips/new-simulation"
  );
  ask.mockClear();
  for (const tip of ["../limits", "", "A", "a".repeat(61)]) {
    await expect(tips.closeTip({} as any, tip)).rejects.toThrow();
  }
  expect(ask).not.toHaveBeenCalled();
});
