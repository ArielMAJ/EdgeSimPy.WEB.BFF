import {
  buildScenario,
  DEFAULT_SETTINGS,
} from "../../src/services/scenarios/build";
import { countItems } from "../../src/services/scenarios/types";
import {
  OTHER_UUID,
  UUID,
  answer,
  asked,
  refusal,
  routes,
  shared,
} from "./helpers/app";
import {
  connect,
  files,
  tryTo,
  url,
  use,
  withClient,
} from "./helpers/assistant";

const id = (number: number) =>
  `${String(number).padStart(8, "0")}-0f0a-4f0e-8f39-0d4c2f1a7b11`;
const city = buildScenario(DEFAULT_SETTINGS);
const counts = (of = city) =>
  Object.fromEntries(countItems(of).map(({ type, count }) => [type, count]));
const scenario = (more = {}) => ({
  ...shared,
  uuid: UUID,
  name: "Center",
  description: "",
  status: "ready",
  file_path: "scenarios/center.json",
  size_bytes: 10,
  counts: counts(),
  ...more,
});
const algorithm = (more = {}) => ({
  ...shared,
  uuid: OTHER_UUID,
  name: "Mine",
  description: "",
  latest_version: 2,
  based_on: null,
  ...more,
});
const summary = (onTime: number, more = {}) => ({
  steps: 60,
  servers: 7,
  services: 20,
  users: 20,
  placedServices: 20,
  requests: 100,
  answeredRequests: 100,
  lateRequests: 100 - onTime,
  waitingRequests: 0,
  onTimeRate: onTime / 100,
  averageDelay: 40,
  moves: 3,
  averagePower: 900,
  seconds: 1,
  ...more,
});
const run = (number: number, more = {}) => ({
  ...shared,
  uuid: id(number),
  scenario_uuid: UUID,
  scenario_name: "Center",
  algorithm: "custom",
  algorithm_uuid: OTHER_UUID,
  algorithm_version: 1,
  algorithm_name: "Mine",
  max_steps: 60,
  seed: 1,
  stop_when_placed: false,
  status: "succeeded",
  error: null,
  trace_path: `runs/${number}/trace.json.gz`,
  metrics_path: `runs/${number}/metrics.json.gz`,
  summary: summary(80),
  started_at: null,
  finished_at: null,
  ...more,
});
const usage = (more = {}) => ({
  "orchestrator GET /accounts/me/usage": {
    scenarios: { used: 1, limit: 20 },
    algorithms: { used: 1, limit: 20 },
    saved_runs: { used: 0, limit: 100 },
    runs_at_once: { used: 0, limit: 2 },
    credits: 30,
    ...more,
  },
});

describe("What a connection offers", () => {
  const namesFor = (token: string) =>
    withClient(token, async (client) => (await client.listTools()).tools);

  test("one that only reads doesn't even see the others", async () => {
    const all = await namesFor(connect("ana"));
    const some = await namesFor(connect("ana", "read"));
    expect(some.length).toBeLessThan(all.length);
    expect(some.every(({ annotations }) => annotations?.readOnlyHint)).toBe(
      true
    );
    const { isError } = await tryTo(connect("ana", "read"), "delete", {
      kind: "scenario",
      ids: [UUID],
      confirmed: true,
    }).catch(() => ({ isError: true }));
    expect(isError).toBe(true);
    expect(asked()).toEqual([]);
  });

  test("each one is explained, and says if it destroys something", async () => {
    for (const tool of await namesFor(connect("ana"))) {
      expect(tool.description!.length).toBeGreaterThan(30);
      expect(tool.title).toBeTruthy();
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.annotations?.openWorldHint).toBe(false);
    }
    const remove = (await namesFor(connect("ana"))).find(
      ({ name }) => name === "delete"
    );
    expect(remove?.annotations?.destructiveHint).toBe(true);
  });

  test("not what only admins do, also for them", async () => {
    const token = connect("admin");
    const { isError } = await tryTo(token, "list_scenarios", {
      scope: "everyone",
    });
    expect(isError).toBe(true);
    answer({
      [`orchestrator GET /scenarios/${UUID}`]: scenario({ mine: false }),
      "orchestrator GET /algorithms/standard": [
        algorithm({ standard: "ignis", standard_version: 1, mine: false }),
      ],
      [`orchestrator GET /algorithms/${OTHER_UUID}`]: algorithm({
        standard: "ignis",
        mine: false,
      }),
    });
    const tries: [string, object][] = [
      ["delete", { kind: "scenario", ids: [UUID], confirmed: true }],
      ["delete", { kind: "algorithm", ids: ["ignis"], confirmed: true }],
      ["change_algorithm", { id: "ignis", name: "Other" }],
      ["ask_to_publish_algorithm", { id: "ignis", confirmed: true }],
      [
        "share",
        { kind: "scenario", id: UUID, visibility: "private", confirmed: true },
      ],
    ];
    for (const [name, args] of tries) {
      const { text, isError } = await tryTo(token, name, args);
      expect(isError).toBe(true);
      expect(text).toContain("belongs to someone else");
    }
    expect(routes().every((route) => route.includes(" GET "))).toBe(true);
  });

  test("acts as the person, and says so to the other services", async () => {
    answer(usage());
    const account = await use(connect("ana"), "get_account");
    expect(account).toMatchObject({ name: "Ana", credits: 30 });
    expect(asked()[0].headers).toMatchObject({
      "X-OWNER-ID": "7",
      "X-OWNER-UNLIMITED": "false",
    });
  });

  test("one call in each request, as each request is what is counted", async () => {
    const call = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const { status } = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${connect("ana")}`,
      },
      body: JSON.stringify([call, call]),
    });
    expect(status).toBe(400);
  });

  test("problems of ours stay in the log", async () => {
    answer({ "orchestrator GET /accounts/me/usage": null });
    const { text, isError } = await tryTo(connect("ana"), "get_account");
    expect([text, isError]).toEqual([
      "There was a problem. Try again soon.",
      true,
    ]);
  });
});

describe("Algorithms", () => {
  test("are listed with the ones of the system first", async () => {
    answer({
      "orchestrator GET /algorithms/standard": [
        algorithm({
          standard: "ignis",
          standard_version: 1,
          name: "Ignis",
          mine: false,
        }),
      ],
      "orchestrator GET /algorithms": [algorithm()],
    });
    const found = await use(connect("ana"), "list_algorithms");
    expect(found.included[0]).toMatchObject({ id: "ignis", name: "Ignis" });
    expect(found.algorithms[0]).toMatchObject({
      id: OTHER_UUID,
      owner: "the person",
      link: `https://app.test/algorithms/${OTHER_UUID}`,
    });
    const other = await use(connect("ana"), "list_algorithms", {
      search: "zzz",
    });
    expect(other.included).toEqual([]);
  });

  test("are explained", async () => {
    const token = connect("ana");
    expect(await use(token, "algorithm_guide")).toContain(
      "def algorithm(parameters)"
    );
    expect(
      await use(token, "algorithm_guide", { about: "edgeserver" })
    ).toContain("has_capacity_to_host");
    expect(
      (await tryTo(token, "algorithm_guide", { about: "x" })).isError
    ).toBe(true);
  });

  test("with code that can't run aren't saved", async () => {
    answer({
      "orchestrator POST /algorithms/check": [
        { code: "import", message: "The module os can't be used.", line: 3 },
      ],
    });
    const { text, isError } = await tryTo(connect("ana"), "create_algorithm", {
      name: "Bad",
      code: "import os",
    });
    expect(isError).toBe(true);
    expect(text).toContain("Line 3: The module os");
    expect(routes()).toEqual(["orchestrator POST /algorithms/check"]);
  });

  test("get a new version from the last one", async () => {
    answer({
      [`orchestrator GET /algorithms/${OTHER_UUID}`]: algorithm(),
      "orchestrator POST /algorithms/check": [],
      [`orchestrator POST /algorithms/${OTHER_UUID}/versions`]: algorithm({
        latest_version: 3,
      }),
    });
    const token = connect("ana");
    const saved = await use(token, "change_algorithm", {
      id: OTHER_UUID,
      code: "def algorithm(p): pass",
    });
    expect(saved.latest_version).toBe(3);
    expect(asked().at(-1)!.data.based_on_version).toBe(2);
    expect(
      (await tryTo(token, "change_algorithm", { id: OTHER_UUID })).text
    ).toContain("Say what to change");
  });
});

describe("Scenarios", () => {
  const saving = (more = {}) => {
    const saved = scenario({ status: "created", ...more });
    answer({
      "orchestrator POST /scenarios": saved,
      [`orchestrator PATCH /scenarios/${UUID}`]: ({ data }: any) =>
        scenario({ ...more, counts: data.counts ?? counts() }),
    });
  };

  test("are drawn as in the app, and saved", async () => {
    saving();
    const made = await use(connect("ana"), "create_scenario", {
      name: "Center",
    });
    expect(made).toMatchObject({
      servers: 7,
      users: 20,
      columns: 4,
      rows: 4,
      has_cloud: true,
      users_walking: 10,
    });
    expect(
      made.problems.filter((one: string) => one.startsWith("error"))
    ).toEqual([]);
    expect(JSON.parse(files.get("scenarios/center.json")!)).toEqual(
      JSON.parse(JSON.stringify(city))
    );
    expect(asked().at(-1)!.data).toMatchObject({
      status: "ready",
      counts: counts(),
    });
  });

  test("with something impossible aren't", async () => {
    const token = connect("ana");
    const tries: [string, object][] = [
      ["create_scenario", { name: "x", columns: 2, rows: 2, servers: 5 }],
      ["create_scenario", { name: "x", users: 10_000 }],
      ["import_scenario", { name: "x", file: "not json" }],
      ["import_scenario", { name: "x", file: "{}" }],
      [
        "import_scenario",
        {
          name: "x",
          file: JSON.stringify({
            User: Array.from({ length: 9000 }, (_, id) => ({
              attributes: { id },
            })),
          }),
        },
      ],
    ];
    for (const [name, args] of tries) {
      expect((await tryTo(token, name, args)).isError).toBe(true);
    }
    expect(asked()).toEqual([]);
  });

  test("whose file wasn't saved don't stay", async () => {
    saving();
    answer({
      [`orchestrator PATCH /scenarios/${UUID}`]: refusal(500),
      [`orchestrator GET /scenarios/${UUID}`]: scenario({ file_path: "" }),
      [`orchestrator DELETE /scenarios/${UUID}`]: null,
    });
    const { isError } = await tryTo(connect("ana"), "create_scenario", {
      name: "x",
    });
    expect(isError).toBe(true);
    expect(routes()).toContain(`orchestrator DELETE /scenarios/${UUID}`);
  });

  test("are changed in parts, or copied", async () => {
    saving();
    answer({ [`orchestrator GET /scenarios/${UUID}`]: scenario() });
    files.set("scenarios/center.json", JSON.stringify(city));
    const token = connect("ana");
    const seen = await use(token, "get_scenario", { id: UUID });
    const changed = await use(token, "change_scenario", {
      id: UUID,
      columns: 5,
      add_servers: [{ at: seen.places[0], model: "E5645" }],
      add_users: [{ at: seen.places[1], max_delay: 40, walks: true }],
      remove_users: [1],
      draw_again: ["needs"],
      service_size: "heavy",
    });
    expect(changed).toMatchObject({ columns: 5, servers: 8, users: 20 });
    expect(changed.demand.cpu).toBeGreaterThan(seen.demand.cpu);
    expect(
      changed.problems.filter((one: string) => one.startsWith("error"))
    ).toEqual([]);

    const refused: object[] = [
      { add_servers: [{ at: [99, 99], model: "E5645" }] },
      { remove_users: [999] },
      { service_size: "light" },
      {},
    ];
    for (const change of refused) {
      const { isError } = await tryTo(token, "change_scenario", {
        id: UUID,
        ...change,
      });
      expect(isError).toBe(true);
    }
  });

  test("of others are only copied", async () => {
    saving();
    answer({
      [`orchestrator GET /scenarios/${UUID}`]: scenario({ mine: false }),
    });
    files.set("scenarios/center.json", JSON.stringify(city));
    const token = connect("ana");
    const change = { id: UUID, draw_again: ["servers"], seed: 9 };
    expect((await tryTo(token, "change_scenario", change)).text).toContain(
      "belongs to someone else"
    );
    await use(token, "change_scenario", { ...change, save_as: "My center" });
    expect(asked().find(({ route }) => route.includes("POST"))!.data.name).toBe(
      "My center"
    );
  });
});

describe("Simulations", () => {
  let saved: Map<string, any>;
  beforeEach(() => {
    saved = new Map();
    answer({
      ...usage(),
      [`orchestrator GET /scenarios/${UUID}`]: scenario(),
      [`orchestrator GET /algorithms/${OTHER_UUID}`]: algorithm(),
      [`orchestrator GET /algorithms/${OTHER_UUID}/versions/1`]: {
        number: 1,
        note: "",
        code: "",
        created_at: shared.created_at,
      },
      "orchestrator POST /runs": ({ data }: any) => {
        const number = saved.size + 1;
        const made = run(number, {
          status: "created",
          summary: null,
          seed: data.seed,
          algorithm_version: data.algorithm_version ?? 2,
        });
        saved.set(made.uuid, made);
        return made;
      },
    });
    for (let number = 1; number <= 30; number++) {
      const uuid = id(number);
      answer({
        [`orchestrator GET /runs/${uuid}`]: () =>
          saved.get(uuid) ?? run(number),
        [`orchestrator POST /runs/${uuid}/start`]: () => {
          saved.set(uuid, {
            ...saved.get(uuid),
            status: "succeeded",
            summary: summary(80),
          });
          return saved.get(uuid);
        },
      });
    }
  });
  const started = () =>
    routes().filter((route) => route.endsWith("/start")).length;
  const benchmark = {
    scenario_ids: [UUID],
    algorithms: [{ id: OTHER_UUID, version: 1 }, { id: OTHER_UUID }],
    seeds: [1, 2],
  };

  test("start as many as there is room for, and the others wait", async () => {
    const token = connect("ana");
    const now = await use(token, "start_simulations", benchmark);
    expect(now).toMatchObject({ finished: 2, waiting: 2 });
    expect(started()).toBe(2);
    const ids = now.simulations.map((one: any) => one.id);
    const later = await use(token, "wait_for_simulations", { ids, seconds: 4 });
    expect(later).toMatchObject({ finished: 4, waiting: 0 });
    expect(started()).toBe(4);
    const { groups } = await use(token, "compare_simulations", { ids });
    expect(groups[0].results.map((one: any) => one.version)).toEqual([1, 2]);
  });

  test("don't start without credits, room or a confirmed email", async () => {
    const tries: [string, object, string][] = [
      ["ana", usage({ credits: 3 }), "needs 4 credits, and there are 3"],
      [
        "ana",
        usage({ saved_runs: { used: 98, limit: 100 } }),
        "room to save 2 more",
      ],
      ["unconfirmed", usage(), "Confirm your email"],
    ];
    for (const [who, more, reason] of tries) {
      answer(more as any);
      const { text } = await tryTo(
        connect(who as any),
        "start_simulations",
        benchmark
      );
      expect(text).toContain(reason);
    }
    const many = {
      ...benchmark,
      seeds: Array.from({ length: 13 }, (_, i) => i),
    };
    expect(
      (await tryTo(connect("ana"), "start_simulations", many)).text
    ).toContain("This is 26 simulations");
    expect(saved.size).toBe(0);
  });

  test("with a wrong id save nothing", async () => {
    answer({ [`orchestrator GET /scenarios/${OTHER_UUID}`]: refusal(404) });
    const { isError } = await tryTo(connect("ana"), "start_simulations", {
      ...benchmark,
      scenario_ids: [UUID, OTHER_UUID],
    });
    expect(isError).toBe(true);
    expect(saved.size).toBe(0);
  });

  test("say why they didn't start, and don't wait for nothing", async () => {
    answer({
      [`orchestrator POST /runs/${id(1)}/start`]: refusal(
        402,
        "You have no credits left."
      ),
      [`orchestrator POST /runs/${id(2)}/start`]: refusal(
        402,
        "You have no credits left."
      ),
    });
    const token = connect("ana");
    const now = await use(token, "start_simulations", {
      ...benchmark,
      seeds: [1],
    });
    expect(now).toMatchObject({
      problem: "You have no credits left.",
      waiting: 2,
    });
    const before = Date.now();
    await use(token, "wait_for_simulations", {
      ids: [id(1), id(2)],
      seconds: 45,
    });
    expect(Date.now() - before).toBeLessThan(3000);
  });

  test("of others are followed, and never started", async () => {
    saved.set(id(1), run(1, { status: "created", mine: false, summary: null }));
    const now = await use(connect("ana"), "wait_for_simulations", {
      ids: [id(1)],
      seconds: 0,
    });
    expect(now.waiting).toBe(1);
    expect(started()).toBe(0);
  });

  test("are compared in each city, with what makes it weak", async () => {
    const other = { scenario_uuid: OTHER_UUID, scenario_name: "Harbor" };
    [
      run(1, { summary: summary(90) }),
      run(2, { summary: summary(70), seed: 2 }),
      run(3, {
        algorithm_version: 2,
        summary: summary(60, { averagePower: 500 }),
      }),
      run(4, { ...other, summary: summary(50) }),
      run(5, { ...other, algorithm_version: 2, summary: summary(50) }),
      run(6, { status: "failed", summary: null, error: "Line 3: x" }),
    ].forEach((one) => saved.set(one.uuid, one));
    const result = await use(connect("ana"), "compare_simulations", {
      ids: [1, 2, 3, 4, 5, 6].map(id),
    });
    const [center, harbor] = result.groups;
    expect(center.results[0]).toMatchObject({
      algorithm: "Mine",
      version: 1,
      simulations: 2,
      seeds: [1, 2],
      on_time: { mean: 0.8, sd: 0.141, min: 0.7, max: 0.9 },
    });
    expect(center.best).toMatchObject({
      on_time: ["Mine v1"],
      average_power_w: ["Mine v2"],
    });
    // The same result isn't a victory
    expect(harbor.best).toEqual({});
    expect(result.times_best["Mine v1"]).toEqual({ on_time: 1, late: 1 });
    expect(result.not_compared[0]).toMatchObject({
      id: id(6),
      error: "Line 3: x",
    });
    expect(result.notes.join()).toContain("Fewer than 3");
    expect(result.link).toBe(
      `https://app.test/compare?ids=${[1, 2, 3, 4, 5].map(id).join()}`
    );
  });

  test("say when only some of them include the downloads", async () => {
    // By the flag. Anyone can choose any name for a copy
    const compared = async (is_instant: boolean, algorithm_name: string) => {
      const second = run(2, { algorithm_uuid: UUID, algorithm_name, is_instant });
      [run(1), second].forEach((one) => saved.set(one.uuid, one));
      const { notes } = await use(connect("ana"), "compare_simulations", {
        ids: [id(1), id(2)],
      });
      return notes.join();
    };
    expect(await compared(true, "My copy")).toContain("are instant");
    expect(await compared(false, "Not (instant)")).not.toContain("are instant");
  });

  test("show what happened inside", async () => {
    const frame = (step: number) => ({
      step,
      servers: [[2, 1024, 0, 100]],
      services: [["hosted", 1, null]],
      users: [],
      events:
        step === 1 ? [{ type: "placed", service: 1, from: null, to: 1 }] : [],
      decisions: [`Service 1 stays at step ${step}`, "Service 12 waits"],
      stats: {
        answered: 1,
        waiting: 0,
        late: 0,
        averageDelay: 10.123,
        placed: 1,
        moving: 0,
        edgeCpuUse: 0.25,
        power: 100,
      },
    });
    files.set(
      "runs/1/trace.json.gz",
      JSON.stringify({
        entities: {
          servers: [
            { id: 1, name: "E5430", cpu: 8, memory: 16384, cloud: false },
          ],
          services: [{ id: 1 }],
        },
        frames: Array.from({ length: 101 }, (_, step) => frame(step)),
      })
    );
    const token = connect("ana");
    const all = await use(token, "inspect_simulation", { id: id(1) });
    expect(all.steps).toHaveLength(40);
    expect([all.steps[0].step, all.steps.at(-1).step]).toEqual([0, 100]);
    expect(all.decisions).toHaveLength(80);
    expect(all.more_decisions).toContain("122 more");
    expect(all.at_the_end[0]).toMatchObject({ services: 1, cpu: "2 of 8" });
    const one = await use(token, "inspect_simulation", {
      id: id(1),
      from_step: 1,
      to_step: 2,
      service: 1,
    });
    expect(one.decisions).toEqual([
      "1: Service 1 stays at step 1",
      "2: Service 1 stays at step 2",
    ]);
    expect(one.events).toHaveLength(1);
  });
});

describe("Deleting and sharing", () => {
  beforeEach(() =>
    answer({
      [`orchestrator GET /algorithms/${OTHER_UUID}`]: algorithm(),
      [`orchestrator GET /algorithms/${OTHER_UUID}/sharing`]: {
        visibility: "private",
        emails: [],
      },
    })
  );

  test("only say what would happen, until the person agrees", async () => {
    const token = connect("ana");
    const share = {
      kind: "algorithm",
      id: OTHER_UUID,
      visibility: "public",
      emails: [],
    };
    expect(await use(token, "share", share)).toMatchObject({
      done: false,
      would: { share: "Mine", after: { visibility: "public" } },
    });
    const remove = { kind: "algorithm", ids: [OTHER_UUID] };
    expect(await use(token, "delete", remove)).toMatchObject({
      done: false,
      would: { delete_for_good: [{ name: "Mine" }] },
    });
    expect(routes().every((route) => route.includes(" GET "))).toBe(true);

    answer({
      [`orchestrator PUT /algorithms/${OTHER_UUID}/sharing`]: {
        visibility: "public",
        emails: [],
      },
      [`orchestrator DELETE /algorithms/${OTHER_UUID}`]: null,
    });
    expect(
      (await use(token, "share", { ...share, confirmed: true })).done
    ).toBe(true);
    expect(
      (await use(token, "delete", { ...remove, confirmed: true })).done
    ).toBe(true);
  });

  test("ids can't go to another address", async () => {
    const token = connect("ana");
    answer({ "orchestrator GET /algorithms/standard": [] });
    for (const wrong of ["../people", "..", "a/b", "%2e%2e"]) {
      for (const kind of ["scenario", "simulation", "algorithm"]) {
        const { isError } = await tryTo(token, "delete", {
          kind,
          ids: [wrong],
          confirmed: true,
        });
        expect(isError).toBe(true);
      }
    }
    expect(routes()).toEqual([]);
  });
});
