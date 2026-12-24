import loadConfig from "../../src/config/config";
import schema from "../../src/config/schema";

describe("The multiplier of the limits", () => {
  const load = (more: object) =>
    loadConfig(schema, { ...process.env, LIMITS_MULTIPLIER: "50", ...more });

  it("is for tests, and does nothing online", () => {
    expect(load({ VERCEL: undefined }).LIMITS_MULTIPLIER).toBe(50);
    expect(load({ VERCEL: "1" }).LIMITS_MULTIPLIER).toBe(1);
  });
});
