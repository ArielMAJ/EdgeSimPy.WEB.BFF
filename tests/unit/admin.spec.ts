import { answer, asked, get, routes, send } from "./helpers/app";

const limits = {
  max_accounts: 50,
  max_scenarios: 10,
  max_algorithms: 5,
  max_saved_runs: 20,
  max_runs_at_once: 2,
  max_runs_per_day_overall: 500,
};
const inUse = {
  limits,
  defaults: { ...limits, max_accounts: 30 },
  accounts: 12,
  runs_today: 34,
  changed_at: "2026-12-24T10:00:00",
  starting_credits: 15,
  default_starting_credits: 10,
};
const FIELDS = `limits { maxAccounts maxScenarios maxAlgorithms maxSavedRuns startingCredits
  maxRunsAtOnce maxRunsPerDayOverall } defaults { maxAccounts startingCredits }
  accounts runsToday changedAt`;

test("shows the limits in use and the ones from the beginning", async () => {
  answer({ "orchestrator GET /limits": inUse });
  const { limits: shown } = await get("admin", `{ limits { ${FIELDS} } }`);
  expect(shown).toEqual({
    limits: {
      maxAccounts: 50,
      maxScenarios: 10,
      maxAlgorithms: 5,
      maxSavedRuns: 20,
      startingCredits: 15,
      maxRunsAtOnce: 2,
      maxRunsPerDayOverall: 500,
    },
    defaults: { maxAccounts: 30, startingCredits: 10 },
    accounts: 12,
    runsToday: 34,
    // The services store UTC without saying so
    changedAt: "2026-12-24T10:00:00.000Z",
  });

  answer({ "orchestrator GET /limits": { ...inUse, changed_at: null } });
  const never = await get("admin", "{ limits { changedAt } }");
  expect(never.limits.changedAt).toBeNull();
});

test("changes the limits, and keeps the one that an older app doesn't send", async () => {
  answer({ "orchestrator PUT /limits": inUse });
  const change = `mutation ($limits: LimitsInput!) { changeLimits(limits: $limits) { accounts } }`;
  const values = {
    maxAccounts: 60,
    maxScenarios: 11,
    maxSavedRuns: 21,
    startingCredits: 16,
    maxRunsAtOnce: 3,
    maxRunsPerDayOverall: 600,
  };
  await get("admin", change, { limits: values });
  await get("admin", change, { limits: { ...values, maxAlgorithms: 6 } });
  const [old, current] = asked().map(({ data }) => data);
  expect(old).toEqual({
    limits: {
      max_accounts: 60,
      max_scenarios: 11,
      max_algorithms: null,
      max_saved_runs: 21,
      max_runs_at_once: 3,
      max_runs_per_day_overall: 600,
    },
    starting_credits: 16,
  });
  expect(current.limits.max_algorithms).toBe(6);
});

test("finds people by part of the name, a page at a time", async () => {
  answer({
    "orchestrator GET /people": [
      {
        id: 7,
        name: "Ana",
        email: "ana@example.com",
        credits: 3,
        scenarios: 2,
        saved_runs: 4,
        runs_started: 9,
        joined_at: "2026-12-01T10:00:00",
      },
    ],
  });
  const { people } = await get(
    "admin",
    `{ people(search: "an", offset: 50) {
      id name email credits scenarios savedRuns runsStarted joinedAt } }`
  );
  expect(people).toEqual([
    {
      id: "7",
      name: "Ana",
      email: "ana@example.com",
      credits: 3,
      scenarios: 2,
      savedRuns: 4,
      runsStarted: 9,
      joinedAt: "2026-12-01T10:00:00.000Z",
    },
  ]);
  expect(asked()[0].params).toEqual({ search: "an", offset: 50, limit: 50 });
});

test("gives credits to a person, and shows where theirs went", async () => {
  answer({
    "orchestrator POST /people/7/credits": { credits: 8 },
    "orchestrator GET /people/7/credits": [
      { id: 99, amount: -5, reason: "gift", created_at: "2026-12-24T10:00:00" },
    ],
  });
  const given = await get(
    "admin",
    `mutation { giveCredits(personId: "7", amount: -5) }`
  );
  expect(given.giveCredits).toBe(8);
  expect(asked()[0].data).toEqual({ amount: -5 });
  const { creditHistoryOf } = await get(
    "admin",
    `{ creditHistoryOf(personId: "7") { amount reason createdAt } }`
  );
  expect(creditHistoryOf).toEqual([
    { amount: -5, reason: "gift", createdAt: "2026-12-24T10:00:00.000Z" },
  ]);
});

test("a number of a person can't change the address of a request", async () => {
  for (const id of ["..", "7/../../limits", "7?x="]) {
    for (const operation of [
      `mutation { giveCredits(personId: "${id}", amount: 1) }`,
      `{ creditHistoryOf(personId: "${id}") { id } }`,
      `mutation { deleteGrant(id: "${id}") }`,
    ]) {
      const { error } = await send("admin", operation);
      expect(error?.code).toBe("NOT_FOUND");
    }
  }
  expect(routes()).toEqual([]);
});

test("gives a person limits of their own, and takes them back", async () => {
  const grant = {
    id: 3,
    email: "bia@example.com",
    max_scenarios: 40,
    max_algorithms: null,
    max_saved_runs: null,
    max_runs_at_once: null,
  };
  const shown = {
    id: "3",
    email: "bia@example.com",
    maxScenarios: 40,
    maxAlgorithms: null,
    maxSavedRuns: null,
    maxRunsAtOnce: null,
  };
  const fields =
    "id email maxScenarios maxAlgorithms maxSavedRuns maxRunsAtOnce";
  answer({
    "orchestrator GET /grants": [grant],
    "orchestrator POST /grants": grant,
    "orchestrator DELETE /grants/3": null,
  });
  expect(await get("admin", `{ grants { ${fields} } }`)).toEqual({
    grants: [shown],
  });
  const saved = await get(
    "admin",
    `mutation { saveGrant(grant: { email: "bia@example.com", maxScenarios: 40 }) { ${fields} } }`
  );
  expect(saved.saveGrant).toEqual(shown);
  // What wasn't said is like everyone's
  const { id: _, ...values } = grant;
  expect(asked().at(-1)!.data).toEqual(values);
  await get("admin", `mutation { deleteGrant(id: "3") }`);
  expect(routes().at(-1)).toBe("orchestrator DELETE /grants/3");
});

test("anyone sees who to ask for more", async () => {
  const { systemOwner } = await get(
    "nobody",
    "{ systemOwner { name email donationUrl } }"
  );
  expect(systemOwner).toEqual({
    name: "Ada",
    email: "ada@example.com",
    donationUrl: null,
  });
});
