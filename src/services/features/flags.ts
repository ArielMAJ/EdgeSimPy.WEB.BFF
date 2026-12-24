import type { Method } from "axios";
import config from "../../config";
import AxiosInstance from "../../utils/axios-instance";

export enum Rollout {
  everyone = "everyone",
  percentage = "percentage",
  users = "users",
}

export interface FlagRules {
  enabled: boolean;
  rollout: Rollout;
  percentage: number;
  users: string[];
  excluded_users: string[];
}

export interface FlagRecord extends FlagRules {
  key: string;
  changed_by: string;
  changed_at: string;
}

export interface Evaluation {
  key: string;
  value: boolean;
  reason: string;
}

/** A request to ARTA.Flags, also when Vercel's protection is in front of it. */
export async function flags<T>(
  method: Method,
  path: string,
  data?: unknown
): Promise<T> {
  const response = await AxiosInstance.request<T>({
    method,
    url: `${config.ARTA_FLAGS_URL}${path}`,
    data,
    // A new instance can take a while to answer
    timeout: 10_000,
    headers: {
      "API-KEY": config.ARTA_FLAGS_API_KEY,
      ...(config.ARTA_FLAGS_BYPASS_SECRET && {
        "x-vercel-protection-bypass": config.ARTA_FLAGS_BYPASS_SECRET,
      }),
    },
  });
  return response.data;
}

/** How each flag is for one person, or for someone who didn't log in. */
export async function evaluateFlags(user?: string): Promise<Evaluation[]> {
  const answer = await flags<{ flags: Evaluation[] }>(
    "POST",
    "/ofrep/v1/evaluate/flags",
    { context: user ? { targetingKey: user } : {} }
  );
  return answer.flags;
}
