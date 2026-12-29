import {
  OTHER_UUID,
  UUID,
  answer,
  asked,
  get,
  refusal,
  routes,
  send,
  shared,
} from "./helpers/app";

const algorithm = {
  ...shared,
  uuid: UUID,
  name: "Mine",
  description: "Closest server",
  latest_version: 2,
  based_on: "best_fit",
  waiting: true,
};
const example = {
  ...shared,
  uuid: OTHER_UUID,
  standard: "best_fit",
  standard_version: 1,
  mine: false,
  visibility: "public",
  name: "Best fit",
  description: "",
  latest_version: 1,
  based_on: null,
};
const EXAMPLES = "orchestrator GET /algorithms/standard";

test("shows the ones of the system by their names, the first ones first", async () => {
  answer({
    [EXAMPLES]: [{ ...example, standard: "thea", name: "Thea" }, example],
  });
  const { algorithms } = await get("ana", "{ algorithms { id name isExample } }");
  expect(algorithms).toEqual([
    { id: "best_fit", name: "Best fit", isExample: true },
    { id: "thea", name: "Thea", isExample: true },
  ]);
});

test("lists the saved ones, a page at a time", async () => {
  answer({ "orchestrator GET /algorithms": [algorithm] });
  const { savedAlgorithms } = await get(
    "ana",
    `{ savedAlgorithms(limit: 10, offset: 20, scope: public, search: "  close ") {
      id name description isExample latestVersion basedOn isWaiting mine ownerName visibility
      createdAt updatedAt paper { title } } }`
  );
  expect(savedAlgorithms).toEqual([
    {
      id: UUID,
      name: "Mine",
      description: "Closest server",
      isExample: false,
      latestVersion: 2,
      basedOn: "best_fit",
      isWaiting: true,
      mine: true,
      ownerName: "Ana",
      visibility: "private",
      createdAt: "2026-12-24T10:00:00.000Z",
      updatedAt: "2026-12-24T11:00:00.000Z",
      paper: null,
    },
  ]);
  expect(asked()[0].params).toEqual({
    limit: 10,
    offset: 20,
    scope: "public",
    search: "close",
  });
});

test("opens one of a person by its id, and one of the system by its name", async () => {
  answer({
    [EXAMPLES]: [example],
    [`orchestrator GET /algorithms/${UUID}`]: algorithm,
    [`orchestrator GET /algorithms/${OTHER_UUID}`]: example,
  });
  const open = (id: string) => send("ana", `{ algorithm(id: "${id}") { id } }`);
  expect((await open(UUID)).data.algorithm.id).toBe(UUID);
  expect((await open("best_fit")).data.algorithm.id).toBe("best_fit");
  for (const id of ["nothing", "../limits", "Best Fit"]) {
    expect((await open(id)).error?.code).toBe("NOT_FOUND");
  }
});

test("shows the versions, and the code of one", async () => {
  const version = { number: 2, note: "Faster", created_at: "2026-12-24T10:00:00" };
  answer({
    [`orchestrator GET /algorithms/${UUID}/versions`]: [version],
    [`orchestrator GET /algorithms/${UUID}/versions/2`]: {
      ...version,
      code: "pass",
    },
  });
  const shown = {
    number: 2,
    note: "Faster",
    createdAt: "2026-12-24T10:00:00.000Z",
  };
  const { algorithmVersions, algorithmCode } = await get(
    "ana",
    `{ algorithmVersions(id: "${UUID}") { number note createdAt }
      algorithmCode(id: "${UUID}", version: 2) { number note createdAt code } }`
  );
  expect(algorithmVersions).toEqual([shown]);
  expect(algorithmCode).toEqual({ ...shown, code: "pass" });
});

test("says what is wrong with some code, and where", async () => {
  const problem = {
    code: "import",
    message: "This can't be used",
    line: 1,
    column: 1,
    name: "os",
  };
  answer({
    "orchestrator POST /algorithms/check": [
      { ...problem, end_line: 1, end_column: 10 },
    ],
  });
  const { checkAlgorithm } = await get(
    "ana",
    `{ checkAlgorithm(code: "import os") {
      code message line column endLine endColumn name } }`
  );
  expect(checkAlgorithm).toEqual([{ ...problem, endLine: 1, endColumn: 10 }]);
});

test("creates, changes and deletes, without the spaces around the texts", async () => {
  const at = `/algorithms/${UUID}`;
  answer({
    "orchestrator POST /algorithms": algorithm,
    [`orchestrator POST ${at}/versions`]: algorithm,
    [`orchestrator PATCH ${at}`]: algorithm,
    [`orchestrator DELETE ${at}`]: null,
  });
  await get(
    "ana",
    `mutation { createAlgorithm(input: {
      name: " Mine ", description: " d ", code: " pass", note: " n " }) { id } }`
  );
  await get(
    "ana",
    `mutation { saveAlgorithmVersion(id: "${UUID}", input: {
      code: "pass", note: " n ", basedOnVersion: 2 }) { id } }`
  );
  await get(
    "ana",
    `mutation { updateAlgorithm(id: "${UUID}", input: {
      name: " New ", description: " d " }) { id } }`
  );
  await get("ana", `mutation { deleteAlgorithm(id: "${UUID}") }`);
  expect(asked().map(({ data }) => data)).toEqual([
    // In Python, the spaces of the code matter
    { name: "Mine", description: "d", code: " pass", note: "n", based_on: null },
    { code: "pass", note: "n", based_on_version: 2 },
    { name: "New", description: "d" },
    undefined,
  ]);
  expect(routes().at(-1)).toBe(`orchestrator DELETE ${at}`);
});

test("a copy says what it came from, even when that is gone", async () => {
  answer({
    [EXAMPLES]: [example],
    "orchestrator POST /algorithms": { ...algorithm, is_instant: true },
  });
  const copy = async (id: string) => {
    const { createAlgorithm } = await get(
      "ana",
      `mutation { createAlgorithm(input: {
        name: "Mine", code: "pass", basedOnId: "${id}" }) { isInstant } }`
    );
    expect(createAlgorithm.isInstant).toBe(true);
    return asked().at(-1)!.data.based_on_uuid;
  };
  expect(await copy("best_fit")).toBe(OTHER_UUID);
  expect(await copy(UUID)).toBe(UUID);
  expect(await copy("../gone")).toBeNull();
});

test("refuses code that is too long before sending it", async () => {
  const code = "x".repeat(100_001);
  for (const operation of [
    `query ($code: String!) { checkAlgorithm(code: $code) { line } }`,
    `mutation ($code: String!) { createAlgorithm(input: { name: "a", code: $code }) { id } }`,
    `mutation ($code: String!) { saveAlgorithmVersion(id: "${UUID}",
      input: { code: $code, basedOnVersion: 1 }) { id } }`,
  ]) {
    const { error } = await send("ana", operation, { code });
    expect(error?.message).toBe("The code can have up to 100000 characters.");
  }
  expect(routes()).toEqual([]);
});

test("says when someone saved a newer version meanwhile", async () => {
  answer({
    [`orchestrator POST /algorithms/${UUID}/versions`]: refusal(
      409,
      "There is a newer version."
    ),
  });
  const { error } = await send(
    "ana",
    `mutation { saveAlgorithmVersion(id: "${UUID}",
      input: { code: "pass", basedOnVersion: 1 }) { id } }`
  );
  expect(error).toMatchObject({
    code: "CONFLICT",
    message: "There is a newer version.",
  });
});
