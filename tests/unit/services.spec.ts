import { answer, asked, get, refusal, send } from "./helpers/app";
import apolloServer from "../../src/graphql";
import { checkServices } from "../../src/services/readiness";

const USAGE = "orchestrator GET /accounts/me/usage";
const ask = () => send("ana", "{ usage { credits } }");

test("says to the other services who is asking", async () => {
  answer({ "orchestrator GET /accounts/me/credits": [] });
  const history = "{ creditHistory { id } }";
  await get("ana", history);
  await get("admin", history);
  await get("unconfirmed", history);
  const [ana, admin, leo] = asked().map(({ headers }) => headers);
  expect(ana).toMatchObject({
    "X-OWNER-ID": "7",
    "X-OWNER-UNLIMITED": "false",
    "X-OWNER-EMAIL": "ana%40example.com",
    "X-OWNER-EMAIL-PROVEN": "true",
    "X-OWNER-NAME": "Ana",
  });
  expect(admin["X-OWNER-UNLIMITED"]).toBe("true");
  // What was shared with this email stays closed until it is confirmed
  expect(leo["X-OWNER-EMAIL-PROVEN"]).toBe("false");
});

test.each([
  [402, "You have no credits left.", "NO_CREDITS", "You have no credits left."],
  [403, "Delete one first.", "LIMIT_REACHED", "Delete one first."],
  [404, "Not found", "NOT_FOUND", "It was not found, or was deleted."],
  [409, "It is running.", "CONFLICT", "It is running."],
  [429, "Wait.", "TOO_MANY_REQUESTS", "Wait."],
  [
    422,
    [{ loc: ["body", "name"], msg: "too long" }],
    "BAD_USER_INPUT",
    "Check the values: name – too long",
  ],
  [422, undefined, "BAD_USER_INPUT", "Check the values: input – invalid"],
])("explains the answer %i", async (status, detail, code, message) => {
  answer({ [USAGE]: refusal(status, detail) });
  expect((await ask()).error).toMatchObject({ code, message });
});

test("a mistake inside isn't shown to people", async () => {
  answer({ [USAGE]: refusal(500, "File /srv/app.py, line 3") });
  const { error } = await ask();
  expect(error?.code).toBe("SERVICE_UNAVAILABLE");
  expect(JSON.stringify(error)).not.toContain("app.py");
});

test("says which services answer", async () => {
  answer({
    "sso GET /health": {},
    "orchestrator GET /accounts": { full: false },
    "orchestrator GET /accounts/me/credits": [],
    "orchestrator POST /algorithms/check": [],
    "flags GET /flags": [],
  });
  const working = {
    sso: true,
    database: true,
    credits: true,
    simulator: true,
    flags: true,
  };
  expect(await checkServices()).toEqual(working);
  answer({
    "sso GET /health": refusal(503),
    "orchestrator POST /algorithms/check": refusal(500),
  });
  expect(await checkServices()).toEqual({
    ...working,
    sso: false,
    simulator: false,
  });
});

test("the server refuses queries that are too big", async () => {
  const server = await apolloServer();
  const run = async (query: string) => {
    const { body } = await server.executeOperation({ query });
    return body.kind === "single" ? body.singleResult : undefined;
  };
  expect((await run("{ info { healthy } }"))?.data).toEqual({
    info: { healthy: true },
  });
  const many = Array.from({ length: 500 }, (_, i) => `a${i}: acceptsAccounts`);
  expect((await run(`{ ${many.join(" ")} }`))?.errors).toBeDefined();
  expect(asked()).toEqual([]);
  await server.stop();
});
