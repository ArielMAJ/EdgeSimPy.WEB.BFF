import { sso } from "./authentication/sso";
import config from "../config";
import { flags } from "./features/flags";
import { orchestrator } from "./simulation/orchestrator.service";

const TIMEOUT_MS = 20_000;

/** Whether each service answers, going through the ones on the way to it. */
export async function checkServices(): Promise<Record<string, boolean>> {
  const nobody = { id: 0, isAdmin: false, email: "" };
  const checks: Record<string, Promise<unknown>> = {
    sso: sso("GET", "/health", { timeout: TIMEOUT_MS }),
    database: orchestrator(nobody, "GET", "/accounts", { timeout: TIMEOUT_MS }),
    // As an admin, which reads the database without giving credits to nobody
    credits: orchestrator(
      { ...nobody, isAdmin: true },
      "GET",
      "/accounts/me/credits",
      { timeout: TIMEOUT_MS },
    ),
    // It only reads the code, and is what the simulator answers without running anything
    simulator: orchestrator(nobody, "POST", "/algorithms/check", {
      data: { code: "def algorithm(parameters): pass" },
      timeout: TIMEOUT_MS,
    }),
    ...(config.ARTA_FLAGS_URL && { flags: flags("GET", "/flags") }),
  };
  const results = await Promise.allSettled(Object.values(checks));
  return Object.fromEntries(
    Object.keys(checks).map((name, index) => [
      name,
      results[index].status === "fulfilled",
    ]),
  );
}
