import { answer, get, routes, send } from "./helpers/app";

const TIPS = "/accounts/me/closed-tips";

test("shows what is used and what is left", async () => {
  answer({
    "orchestrator GET /accounts/me/usage": {
      scenarios: { used: 2, limit: 10 },
      algorithms: { used: 1, limit: 5 },
      saved_runs: { used: 3, limit: 20 },
      runs_at_once: { used: 0, limit: null },
      credits: 4,
    },
  });
  const both = "{ used limit }";
  const { usage } = await get(
    "ana",
    `{ usage { scenarios ${both} algorithms ${both} savedRuns ${both}
      runsAtOnce ${both} credits } }`
  );
  expect(usage).toEqual({
    scenarios: { used: 2, limit: 10 },
    algorithms: { used: 1, limit: 5 },
    savedRuns: { used: 3, limit: 20 },
    runsAtOnce: { used: 0, limit: null },
    credits: 4,
  });
});

test("the history of credits doesn't tell how much everyone uses this", async () => {
  answer({
    "orchestrator GET /accounts/me/credits": [
      { id: 98765, amount: -1, reason: "run", created_at: "2026-12-24T10:00:00" },
    ],
  });
  const { creditHistory } = await get(
    "ana",
    "{ creditHistory { id amount reason createdAt } }"
  );
  expect(creditHistory).toEqual([
    {
      id: "2026-12-24T10:00:00",
      amount: -1,
      reason: "run",
      createdAt: "2026-12-24T10:00:00.000Z",
    },
  ]);
});

test("anyone sees if new accounts are accepted", async () => {
  for (const full of [true, false]) {
    answer({ "orchestrator GET /accounts": { full } });
    const { acceptsAccounts } = await get("nobody", "{ acceptsAccounts }");
    expect(acceptsAccounts).toBe(!full);
  }
});

test("remembers the tips that a person closed", async () => {
  answer({
    [`orchestrator GET ${TIPS}`]: ["first-run"],
    [`orchestrator PUT ${TIPS}/first-run`]: null,
    [`orchestrator DELETE ${TIPS}`]: null,
  });
  expect(await get("ana", "{ closedTips }")).toEqual({
    closedTips: ["first-run"],
  });
  await get("ana", `mutation { closeTip(tip: "first-run") }`);
  await get("ana", "mutation { showAllTips }");
  expect(routes()).toHaveLength(3);
  for (const tip of ["../usage", "", "A b", "a".repeat(61)]) {
    const { error } = await send("ana", `mutation { closeTip(tip: "${tip}") }`);
    expect(error?.message).toBe("This tip doesn't exist.");
  }
  expect(routes()).toHaveLength(3);
});
