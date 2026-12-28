import type { AxiosRequestConfig } from "axios";
import { ApolloError, notFound } from "../../errors";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import { letIn, loginUnavailable } from "./session.service";
import { sso } from "./sso";
import { toCurrentUser } from "./user.service";

/** The program that asks did something wrong. The names are the ones of OAuth 2.1. */
export class OAuthProblem extends Error {
  constructor(
    readonly error: string,
    readonly status = 400
  ) {
    super(error);
  }
}

export interface Program {
  client_id: string;
  name: string;
  redirect_uris: string[];
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  can_change: boolean;
}

export interface ConnectionRecord {
  id: number;
  name: string;
  goes_to: string;
  can_change: boolean;
  created_at: string;
  used_at: string | null;
}

/** A person, and the assistant that acts for them */
export interface ActingFor {
  user: CurrentUserResponse;
  connectionId: number;
  program: string;
  canChange: boolean;
}

/** The connections are kept by the SSO, which knows when an account stops working. */
async function ask<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  options: AxiosRequestConfig = {}
): Promise<T> {
  try {
    return (await sso(method, `/connections${path}`, options)).data;
  } catch (error: any) {
    if (error instanceof ApolloError) throw error;
    const status = error?.response?.status;
    const why = error?.response?.data?.detail?.[0]?.type;
    if (status === 401) throw new OAuthProblem("invalid_token", 401);
    if (status === 422) throw new OAuthProblem("invalid_request");
    if (status === 400) {
      const code = why === "invalid_client" ? 401 : 400;
      throw new OAuthProblem(why ?? "invalid_request", code);
    }
    // An SSO that doesn't have this yet answers the same
    if (status === 404 && why === "not_found") throw notFound();
    console.error("[Connections] The SSO failed:", status ?? error?.message);
    throw loginUnavailable();
  }
}

export const register = (name: string, addresses: string[]): Promise<Program> =>
  ask("POST", "/clients", { data: { name, redirect_uris: addresses } });

export const askToConnect = async (data: {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  can_change: boolean;
  state?: string;
}): Promise<string> =>
  (await ask<{ request: string }>("POST", "/requests", { data })).request;

export const redeem = (data: {
  client_id: string;
  code: string;
  code_verifier: string;
  redirect_uri: string;
}): Promise<Tokens> => ask("POST", "/tokens", { data });

export const renew = (data: {
  client_id: string;
  refresh_token: string;
}): Promise<Tokens> => ask("POST", "/tokens/refresh", { data });

export const revoke = (token: string): Promise<void> =>
  ask("POST", "/tokens/revoke", { data: { token } });

/** Asked in every request, as the person can end it or lose the account at any moment. */
export async function whoIs(token: string): Promise<ActingFor> {
  const found = await ask<{
    user: Record<string, unknown>;
    connection_id: number;
    name: string;
    can_change: boolean;
  }>("GET", "/who", { headers: { Authorization: `Bearer ${token}` } });
  return {
    user: await letIn(toCurrentUser(found.user)),
    connectionId: found.connection_id,
    program: found.name,
    canChange: found.can_change,
  };
}

// For the person, with the login of the app

export const showRequest = (request: string) =>
  ask<{ name: string; goes_to: string; can_change: boolean }>(
    "POST",
    "/requests/show",
    { data: { request } }
  );

export const answerRequest = (
  authorization: string,
  data: { request: string; agrees: boolean; can_change: boolean }
) =>
  ask<{ redirect_uri: string; code: string | null; state: string | null }>(
    "POST",
    "/requests/answer",
    { data, headers: { Authorization: authorization } }
  );

export const connectionsOf = (authorization: string) =>
  ask<ConnectionRecord[]>("GET", "", {
    headers: { Authorization: authorization },
  });

export const endConnection = (authorization: string, id: string) =>
  ask<void>("DELETE", `/${id}`, { headers: { Authorization: authorization } });
