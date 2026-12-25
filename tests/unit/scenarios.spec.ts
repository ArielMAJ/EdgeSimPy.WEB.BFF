import {
  UUID,
  answer,
  asked,
  get,
  refusal,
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

const scenario = {
  ...shared,
  uuid: UUID,
  name: "Lab",
  description: "Six servers",
  status: "ready",
  file_path: "scenarios/x.json",
  size_bytes: 1234,
  counts: { EdgeServer: 6, User: 3 },
};
const AT = `/scenarios/${UUID}`;
const MEGABYTE = 1024 * 1024;

beforeEach(() => {
  createLink.mockResolvedValue("https://files.test/link");
  remove.mockResolvedValue(undefined);
});

test("shows a scenario, with a link to its file once there is one", async () => {
  answer({
    "orchestrator GET /scenarios": [scenario],
    [`orchestrator GET ${AT}`]: { ...scenario, status: "created" },
  });
  const { scenarios } = await get(
    "ana",
    `{ scenarios { id name description ready sizeBytes counts { type count }
      createdAt updatedAt downloadUrl } }`
  );
  expect(scenarios).toEqual([
    {
      id: UUID,
      name: "Lab",
      description: "Six servers",
      ready: true,
      sizeBytes: 1234,
      counts: [
        { type: "EdgeServer", count: 6 },
        { type: "User", count: 3 },
      ],
      createdAt: "2026-12-24T10:00:00.000Z",
      updatedAt: "2026-12-24T11:00:00.000Z",
      downloadUrl: "https://files.test/link",
    },
  ]);
  const { scenario: waiting } = await get(
    "ana",
    `{ scenario(id: "${UUID}") { ready downloadUrl } }`
  );
  expect(waiting).toEqual({ ready: false, downloadUrl: null });
});

test("gives a short link to send one file of a limited size", async () => {
  answer({ "orchestrator POST /scenarios": { ...scenario, status: "created" } });
  const create = `mutation { createScenario(input: { name: "Lab" }) {
    uploadUrl scenario { id } } }`;
  for (const [who, megabytes] of [["ana", 10], ["admin", 50]] as const) {
    const { createScenario } = await get(who, create);
    expect(createScenario).toEqual({
      uploadUrl: "https://files.test/link",
      scenario: { id: UUID },
    });
    expect(createLink).toHaveBeenLastCalledWith("put", "scenarios/x.json", {
      audience: "app",
      maxBytes: megabytes * MEGABYTE,
      lifetimeMs: 10 * 60 * 1000,
    });
  }
  expect(asked()[0].data).toEqual({ name: "Lab", description: "" });
});

test("changes only what was asked", async () => {
  answer({ [`orchestrator PATCH ${AT}`]: scenario });
  await get(
    "ana",
    `mutation { completeScenario(id: "${UUID}", sizeBytes: 1234,
      counts: [{ type: "User", count: 3 }]) { id } }`
  );
  await get(
    "ana",
    `mutation { updateScenario(id: "${UUID}", input: { name: "New" }) { id } }`
  );
  expect(asked().map(({ data }) => data)).toEqual([
    { status: "ready", size_bytes: 1234, counts: { User: 3 } },
    { name: "New", description: "" },
  ]);
});

test("deletes a scenario and its file, even if the file stays behind", async () => {
  answer({
    [`orchestrator GET ${AT}`]: scenario,
    [`orchestrator DELETE ${AT}`]: null,
  });
  const operation = `mutation { deleteScenario(id: "${UUID}") }`;
  await get("ana", operation);
  expect(remove).toHaveBeenCalledWith(["scenarios/x.json"]);
  remove.mockRejectedValueOnce(new Error("No storage"));
  expect((await get("ana", operation)).deleteScenario).toBe(true);
});

test("keeps the file when the scenario couldn't be deleted", async () => {
  answer({
    [`orchestrator GET ${AT}`]: scenario,
    [`orchestrator DELETE ${AT}`]: refusal(404),
  });
  const { error } = await send(
    "ana",
    `mutation { deleteScenario(id: "${UUID}") }`
  );
  expect(error?.code).toBe("NOT_FOUND");
  expect(remove).not.toHaveBeenCalled();
});

test("an id can't change the address of a request", async () => {
  for (const id of ["..", "../limits", "a?b=c", ""]) {
    const { error } = await send("ana", `{ scenario(id: "${id}") { id } }`);
    expect(error?.code).toBe("NOT_FOUND");
  }
  expect(routes()).toEqual([]);
});
