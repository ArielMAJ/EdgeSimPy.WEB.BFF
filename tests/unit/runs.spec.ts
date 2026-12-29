import {
  OTHER_UUID,
  UUID,
  answer,
  asked,
  get,
  routes,
  send,
  shared,
} from "./helpers/app";
import storage from "../../src/services/storage";

jest.mock("../../src/services/storage", () => ({
  __esModule: true,
  localStorage: null,
  default: { createLink: jest.fn(), remove: jest.fn() },
}));
const createLink = storage.createLink as jest.Mock;
const remove = storage.remove as jest.Mock;

const summary = {
  steps: 60,
  servers: 6,
  services: 6,
  users: 6,
  placedServices: 6,
  requests: 100,
  answeredRequests: 90,
  lateRequests: 5,
  waitingRequests: 10,
  onTimeRate: 0.85,
  averageDelay: 3.5,
  moves: 2,
  averagePower: 120.5,
  seconds: 1.2,
};
const run = {
  ...shared,
  uuid: UUID,
  scenario_uuid: OTHER_UUID,
  scenario_name: "Lab",
  algorithm: "best_fit",
  algorithm_uuid: null,
  algorithm_version: 1,
  algorithm_name: null,
  max_steps: 60,
  seed: 1,
  stop_when_placed: false,
  status: "succeeded",
  error: null,
  trace_path: "runs/x/trace.json.gz",
  metrics_path: "runs/x/metrics.json.gz",
  summary,
  started_at: "2026-12-24T10:00:01",
  finished_at: "2026-12-24T10:00:03",
};
const scenario = {
  ...shared,
  uuid: OTHER_UUID,
  name: "Lab",
  description: "",
  status: "ready",
  file_path: "scenarios/x.json",
  size_bytes: 10,
  counts: {},
};
const example = {
  ...shared,
  uuid: "3c2d3e4f-0f0a-4f0e-8f39-0d4c2f1a7b33",
  standard: "best_fit",
  standard_version: 1,
  name: "Best fit",
  description: "",
  latest_version: 1,
  based_on: null,
};
const RUN = `orchestrator GET /runs/${UUID}`;
const SCENARIO = `orchestrator GET /scenarios/${OTHER_UUID}`;
const EXAMPLES = "orchestrator GET /algorithms/standard";
const CREATE = "orchestrator POST /runs";

beforeEach(() => {
  createLink.mockImplementation(
    async (operation, path) => `https://files.test/${operation}/${path}`
  );
  remove.mockResolvedValue(undefined);
});

test("lists runs, also only the ones of a scenario or an algorithm", async () => {
  answer({ "orchestrator GET /runs": [run], [EXAMPLES]: [example] });
  const { runs } = await get(
    "ana",
    `{ runs { id algorithm algorithmId status startedAt finishedAt
      summary { ${Object.keys(summary).join(" ")} } } }`
  );
  expect(runs).toEqual([
    {
      id: UUID,
      algorithm: "best_fit",
      // The ones of the system are known by their names
      algorithmId: "best_fit",
      status: "succeeded",
      startedAt: "2026-12-24T10:00:01.000Z",
      finishedAt: "2026-12-24T10:00:03.000Z",
      summary,
    },
  ]);
  await get(
    "ana",
    `{ runs(scenarioId: "${OTHER_UUID}", algorithmId: "best_fit") { id } }`
  );
  expect(asked().at(-1)!.params).toMatchObject({
    scope: "mine",
    scenario_uuid: OTHER_UUID,
    algorithm_uuid: example.uuid,
  });
});

test("a run of one of the system has its name as the id, and its flag", async () => {
  const told = { algorithm: "custom", algorithm_uuid: example.uuid };
  answer({
    [RUN]: { ...run, ...told, algorithm_standard: "best_fit", is_instant: true },
  });
  const open = `{ run(id: "${UUID}") { algorithmId isInstant } }`;
  expect((await get("ana", open)).run).toEqual({
    algorithmId: "best_fit",
    isInstant: true,
  });
  // Earlier versions of the Logger say neither
  answer({ [RUN]: { ...run, ...told } });
  expect((await get("ana", open)).run).toEqual({
    algorithmId: example.uuid,
    isInstant: false,
  });
});

test("gives the links of the results only when there are results", async () => {
  answer({ [RUN]: run });
  const open = `{ run(id: "${UUID}") { traceUrl metricsUrl startedAt } }`;
  expect((await get("ana", open)).run).toMatchObject({
    traceUrl: "https://files.test/get/runs/x/trace.json.gz",
    metricsUrl: "https://files.test/get/runs/x/metrics.json.gz",
  });
  for (const status of ["created", "queued", "running", "failed"]) {
    answer({
      [RUN]: { ...run, status, summary: null, started_at: null, finished_at: null },
    });
    expect((await get("ana", open)).run).toEqual({
      traceUrl: null,
      metricsUrl: null,
      startedAt: null,
    });
  }
});

describe("creating a run", () => {
  const create = (algorithm: string, version?: number) =>
    send(
      "ana",
      `mutation ($input: RunInput!) { createRun(input: $input) { id } }`,
      {
        input: {
          scenarioId: OTHER_UUID,
          algorithm,
          algorithmVersion: version,
          maxSteps: 5,
          seed: 2,
          stopWhenPlaced: true,
        },
      }
    );
  const created = () => asked().at(-1)!.data;

  test("with an algorithm of a person", async () => {
    answer({ [SCENARIO]: scenario, [CREATE]: run });
    expect((await create(UUID)).error).toBeUndefined();
    expect(created()).toEqual({
      scenario_uuid: OTHER_UUID,
      algorithm_uuid: UUID,
      algorithm_version: null,
      max_steps: 5,
      seed: 2,
      stop_when_placed: true,
    });
    await create(UUID, 3);
    expect(created().algorithm_version).toBe(3);
  });

  test("with one of the system, which goes by its UUID", async () => {
    answer({ [SCENARIO]: scenario, [CREATE]: run, [EXAMPLES]: [example] });
    await create("best_fit");
    expect(created()).toMatchObject({
      algorithm_uuid: example.uuid,
      algorithm_version: null,
    });
    await create("best_fit", 1);
    expect(created()).toMatchObject({
      algorithm_uuid: example.uuid,
      algorithm_version: 1,
    });
    expect(created()).not.toHaveProperty("algorithm");
  });

  test("not with one that doesn't exist, or without the file", async () => {
    answer({ [SCENARIO]: scenario, [EXAMPLES]: [example] });
    expect((await create("nothing")).error).toMatchObject({
      code: "NOT_FOUND",
      message: "This algorithm doesn't exist.",
    });
    answer({ [SCENARIO]: { ...scenario, status: "created" } });
    expect((await create("best_fit")).error?.message).toBe(
      "This scenario's file was not uploaded yet."
    );
    expect(routes()).not.toContain(CREATE);
  });
});

test("only who confirmed the email runs simulations", async () => {
  for (const operation of [
    `mutation { startRun(id: "${UUID}") { id } }`,
    `mutation { createRun(input: { scenarioId: "a", algorithm: "b" }) { id } }`,
  ]) {
    const { error } = await send("unconfirmed", operation);
    expect(error?.code).toBe("EMAIL_NOT_CONFIRMED");
  }
  expect(routes()).toEqual([]);
});

test("starts a run with a link for each file, and each for one operation", async () => {
  answer({
    [RUN]: run,
    [SCENARIO]: scenario,
    [`orchestrator POST /runs/${UUID}/start`]: run,
  });
  await get("ana", `mutation { startRun(id: "${UUID}") { id } }`);
  expect(asked().at(-1)!.data).toEqual({
    input_url: "https://files.test/get/scenarios/x.json",
    trace_upload_url: "https://files.test/put/runs/x/trace.json.gz",
    metrics_upload_url: "https://files.test/put/runs/x/metrics.json.gz",
  });
  for (const [, , options] of createLink.mock.calls) {
    expect(options.audience).toBe("services");
  }
});

test("deletes a run and its files, even if the files stay behind", async () => {
  const deleted = `orchestrator DELETE /runs/${UUID}`;
  answer({ [RUN]: run, [deleted]: null });
  const operation = `mutation { deleteRun(id: "${UUID}") }`;
  await get("ana", operation);
  expect(remove).toHaveBeenCalledWith([run.trace_path, run.metrics_path]);

  remove.mockRejectedValueOnce(new Error("No storage"));
  expect((await get("ana", operation)).deleteRun).toBe(true);
  expect(console.error).toHaveBeenCalled();
});
