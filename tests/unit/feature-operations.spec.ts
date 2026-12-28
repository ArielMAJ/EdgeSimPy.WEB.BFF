import { answer, asked, get, refusal, routes, send } from "./helpers/app";

const flag = {
  key: "emails",
  enabled: true,
  rollout: "percentage",
  percentage: 30,
  users: ["ana@example.com"],
  excluded_users: ["bia@example.com"],
  changed_by: "Root",
  changed_at: "2026-12-24T10:00:00Z",
};
const FIELDS =
  "key name isOn rollout percentage people excludedPeople changedBy changedAt";
const shown = {
  key: "emails",
  name: "Emails",
  isOn: true,
  rollout: "percentage",
  percentage: 30,
  people: ["ana@example.com"],
  excludedPeople: ["bia@example.com"],
  changedBy: "Root",
  changedAt: "2026-12-24T10:00:00.000Z",
};
const CHANGE = `mutation ($rules: FeatureInput!) {
  changeFeature(key: "emails", rules: $rules) { ${FIELDS} } }`;
const rules = {
  isOn: true,
  rollout: "percentage",
  percentage: 30,
  people: [" Ana@Example.com"],
  excludedPeople: ["bia@example.com"],
};

test("anyone sees what is on, and a person sees what they have", async () => {
  expect(await get("nobody", "{ activeFeatures }")).toEqual({
    activeFeatures: ["emails", "mcp"],
  });
  answer({
    "flags POST /ofrep/v1/evaluate/flags": {
      flags: [{ key: "emails", value: false, reason: "SPLIT" }],
    },
  });
  expect(await get("ana", "{ activeFeatures }")).toEqual({
    activeFeatures: [],
  });
});

test("admins see the features, also one that was never changed", async () => {
  answer({
    "flags GET /flags": [flag],
    "flags GET /flags/emails/changes": [flag, { ...flag, enabled: false }],
  });
  const { features } = await get("admin", `{ features { ${FIELDS} } }`);
  expect(features).toEqual([
    shown,
    expect.objectContaining({ key: "mcp", isOn: false }),
  ]);
  const { featureChanges } = await get(
    "admin",
    `{ featureChanges(key: "emails") { ${FIELDS} } }`
  );
  expect(featureChanges).toEqual([shown, { ...shown, isOn: false }]);

  answer({ "flags GET /flags": [] });
  const never = await get("admin", `{ features { isOn rollout changedAt } }`);
  expect(never.features).toEqual([
    { isOn: false, rollout: "everyone", changedAt: null },
    { isOn: false, rollout: "everyone", changedAt: null },
  ]);
});

test("an admin changes a feature, and it says who did", async () => {
  answer({ "flags PUT /flags/emails": flag });
  const { changeFeature } = await get("admin", CHANGE, { rules });
  expect(changeFeature).toEqual(shown);
  expect(asked()[0].data).toEqual({
    enabled: true,
    rollout: "percentage",
    percentage: 30,
    users: ["ana@example.com"],
    excluded_users: ["bia@example.com"],
    changed_by: "Root",
  });
});

test("refuses rules that make no sense", async () => {
  for (const wrong of [
    { percentage: 101 },
    { percentage: -1 },
    { people: ["ana"] },
    { people: ["bia@example.com"] },
  ]) {
    const { error } = await send("admin", CHANGE, {
      rules: { ...rules, ...wrong },
    });
    expect(error?.code).toBe("BAD_USER_INPUT");
  }
  const other = await send("admin", `{ featureChanges(key: "../x") { key } }`);
  expect(other.error?.message).toBe("There is no such feature.");
  expect(routes()).toEqual([]);
});

test("admins know when the service of the features fails", async () => {
  answer({ "flags GET /flags": refusal(500, "secret detail") });
  const { error } = await send("admin", "{ features { key } }");
  expect(error?.code).toBe("FLAGS_UNAVAILABLE");
  expect(JSON.stringify(error)).not.toContain("secret");
});
