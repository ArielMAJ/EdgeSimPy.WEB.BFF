import { ApolloError, UserInputError } from "../../errors";
import { Method } from "axios";
import config from "../../config";
import { SharedRecord } from "../../graphql/resolvers/Sharing/sharing.types";
import AxiosInstance from "../../utils/axios-instance";

export interface ScenarioRecord extends SharedRecord {
  uuid: string;
  name: string;
  description: string;
  status: string;
  file_path: string;
  size_bytes: number | null;
  counts: Record<string, number>;
  created_at: string;
  updated_at: string;
}

export interface RunRecord extends SharedRecord {
  uuid: string;
  scenario_uuid: string;
  scenario_name: string;
  algorithm: string;
  algorithm_uuid: string | null;
  algorithm_version: number;
  algorithm_name: string | null;
  /** Missing in earlier versions of the Logger. The id, when it comes with the system */
  algorithm_standard?: string | null;
  is_instant?: boolean;
  max_steps: number;
  seed: number;
  stop_when_placed: boolean;
  status: string;
  error: string | null;
  trace_path: string;
  metrics_path: string;
  trace_bytes: number | null;
  metrics_bytes: number | null;
  summary: Record<string, any> | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

interface RequestOptions {
  data?: unknown;
  params?: Record<string, unknown>;
  timeout?: number;
}

/** An account that already proved who it is. */
export interface Owner {
  id: number;
  isAdmin: boolean;
  email: string;
  name?: string;
  /** False when they still have to show that the email is theirs */
  hasProvenEmail?: boolean;
}

/** Requests made on behalf of an account, or of nobody. */
export async function orchestrator<T>(
  owner: Owner | null,
  method: Method,
  path: string,
  { data, params, timeout = 20_000 }: RequestOptions = {}
): Promise<T> {
  try {
    const response = await AxiosInstance.request<T>({
      method,
      url: `${config.EDGE_SIM_PY_ORCHESTRATOR_URL}${path}`,
      data,
      params,
      timeout,
      headers: {
        "API-KEY": config.EDGE_SIM_PY_ORCHESTRATOR_KEY,
        ...(config.EDGE_SIM_PY_ORCHESTRATOR_BYPASS_SECRET && {
          "x-vercel-protection-bypass":
            config.EDGE_SIM_PY_ORCHESTRATOR_BYPASS_SECRET,
        }),
        ...(owner && {
          "X-OWNER-ID": String(owner.id),
          // Admins have no limits
          "X-OWNER-UNLIMITED": String(owner.isAdmin),
          // An admin may have given more to this person
          "X-OWNER-EMAIL": encodeURIComponent(owner.email.trim().toLowerCase()),
          // Without it, what others shared with this email stays closed
          "X-OWNER-EMAIL-PROVEN": String(owner.hasProvenEmail !== false),
          "X-OWNER-NAME": encodeURIComponent((owner.name ?? "").trim()),
        }),
      },
    });
    return response.data;
  } catch (error: any) {
    const status = error?.response?.status;
    const detail = error?.response?.data?.detail;
    console.error(`[Orchestrator] ${method} ${path} failed:`, status, detail);
    if (status === 404) {
      throw new ApolloError("It was not found, or was deleted.", "NOT_FOUND");
    }
    if (status === 402) throw new ApolloError(String(detail), "NO_CREDITS");
    if (status === 403) throw new ApolloError(String(detail), "LIMIT_REACHED");
    if (status === 429) {
      throw new ApolloError(String(detail), "TOO_MANY_REQUESTS");
    }
    if (status === 409) throw new ApolloError(String(detail), "CONFLICT");
    if (status === 422) {
      throw new UserInputError(
        `Check the values: ${detail?.[0]?.loc?.at(-1) ?? "input"} – ${
          detail?.[0]?.msg ?? "invalid"
        }`
      );
    }
    throw new ApolloError(
      "The simulation service is not available. Try again soon.",
      "SERVICE_UNAVAILABLE"
    );
  }
}
