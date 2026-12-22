import config from "../config";
import AxiosInstance from "../utils/axios-instance";
import { orchestrator } from "./simulation/orchestrator.service";

const TIMEOUT_MS = 20_000;

/** Whether each service answers, going through the ones on the way to it. */
export async function checkServices(): Promise<Record<string, boolean>> {
  const nobody = { id: 0, isAdmin: false, email: "" };
  const checks: Record<string, Promise<unknown>> = {
    sso: AxiosInstance.get(`${config.ARTA_SSO_URL}/health`, {
      timeout: TIMEOUT_MS,
    }),
    database: orchestrator(nobody, "GET", "/accounts", { timeout: TIMEOUT_MS }),
    // As an admin, which reads the database without giving credits to nobody
    credits: orchestrator(
      { ...nobody, isAdmin: true },
      "GET",
      "/accounts/me/credits",
      { timeout: TIMEOUT_MS },
    ),
    simulator: orchestrator(nobody, "GET", "/runs/algorithms", {
      timeout: TIMEOUT_MS,
    }),
  };
  const results = await Promise.allSettled(Object.values(checks));
  return Object.fromEntries(
    Object.keys(checks).map((name, index) => [
      name,
      results[index].status === "fulfilled",
    ]),
  );
}
