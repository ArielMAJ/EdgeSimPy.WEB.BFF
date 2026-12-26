import {
  ApolloError,
  AuthenticationError,
  UserInputError,
} from "../../errors";
import type ArtaAnswer from "../../graphql/resolvers/Auth/types/objects/ArtaAnswer";
import type LoginOptions from "../../graphql/resolvers/Auth/types/objects/LoginOptions";
import type { ConnectedLogins } from "../../graphql/resolvers/Auth/types/objects/LoginOptions";
import type TokenResponse from "../../graphql/resolvers/Auth/types/objects/TokenResponse";
import { explainRefusal } from "./refusals";
import { requireRoomFor } from "./session.service";
import { isOnFor } from "../features/features.service";
import { sso } from "./sso";

/** Logging in with ARTA, Google, Apple or GitHub, and connecting them to the account here. */

const PROVIDERS = ["arta", "google", "apple", "github"];

const REMEMBER_FOR_MS = 60 * 1000;
let options: { until: number; value: LoginOptions } | null = null;

const placeOf = (given?: { authorize_url: string; client_id: string }) =>
  given && { authorizeUrl: given.authorize_url, clientId: given.client_id };

/** An admin changes them in the panel of the SSO. An older one only has passwords. */
export async function getLoginOptions(): Promise<LoginOptions> {
  if (options && options.until > Date.now()) return options.value;
  const value = await sso("GET", "/auth/methods").then(
    ({ data }) => ({
      password: data.methods?.includes("password") ?? true,
      arta: placeOf(data.arta),
      google: placeOf(data.google),
      apple: placeOf(data.apple),
      github: placeOf(data.github),
      registration: data.registration,
    }),
    (error) => {
      // The page of the login opens anyway, and says what is wrong when it is used
      console.error("[Arta] The types of login:", statusOf(error));
      return { password: true };
    },
  );
  options = { until: Date.now() + REMEMBER_FOR_MS, value };
  return value;
}

/** Only for the tests */
export const forgetLoginOptions = () => void (options = null);

interface Opened {
  access_token?: string;
  expires_at?: string;
  missing?: "account" | "password";
  ticket?: string;
  email?: string;
}

export async function openWithArta(
  given: { code: string; verifier: string; redirectUri: string },
  authorization?: string,
): Promise<ArtaAnswer> {
  const opened = await ask("open", {
    code: given.code,
    code_verifier: given.verifier,
    redirect_uri: given.redirectUri,
  }, authorization);
  if (opened.missing === "password") {
    return { ticket: opened.ticket, email: opened.email };
  }
  if (opened.missing === "account") {
    // Before the SSO creates it, as with a password
    await requireRoomFor(opened.email!);
    const created = await ask("create", {
      ticket: opened.ticket!,
      send_email: await isOnFor(opened.email!, "emails"),
    });
    return { login: loginOf(created) };
  }
  return { login: loginOf(opened) };
}

export async function connectArta(
  ticket: string,
  password: string,
): Promise<TokenResponse> {
  return loginOf(await ask("connect", { ticket, password }));
}

export async function getConnectedLogins(
  authorization: string,
): Promise<ConnectedLogins> {
  const { data } = await sso("GET", "/auth/external", {
    headers: { Authorization: authorization },
  }).catch(explain);
  return {
    arta: data.providers.includes("arta"),
    providers: data.providers.filter((name: string) => PROVIDERS.includes(name)),
    hasPassword: data.has_password,
  };
}

export async function disconnect(
  authorization: string,
  provider: string,
): Promise<void> {
  if (!PROVIDERS.includes(provider)) {
    throw new UserInputError("There is no such type of login.");
  }
  await sso("POST", "/auth/external/disconnect", {
    data: { provider },
    headers: { Authorization: authorization },
  }).catch(explain);
}

const loginOf = ({ access_token, expires_at }: Opened): TokenResponse => ({
  accessToken: access_token!,
  tokenType: "bearer",
  expiresAt: new Date(expires_at!),
});

async function ask(
  what: "open" | "create" | "connect",
  data: Record<string, string | boolean>,
  authorization?: string,
): Promise<Opened> {
  const answer = await sso("POST", `/auth/external/${what}`, {
    data,
    headers: authorization ? { Authorization: authorization } : {},
  }).catch((error) => {
    if (what === "connect" && statusOf(error) === 401) {
      throw new AuthenticationError("This password is wrong.");
    }
    return explain(error);
  });
  return answer.data;
}

const statusOf = (error: any) => error?.response?.status ?? error?.code;

/** Never with the original error, which has the code, the ticket or the password */
function explain(error: any): never {
  if (error instanceof ApolloError) throw error;
  explainRefusal(error);
  const status = statusOf(error);
  const type = error?.response?.data?.detail?.[0]?.type;
  if (type === "connected") {
    throw new UserInputError(
      "This account is already connected to another account here.",
    );
  }
  if (type === "no_email") {
    throw new UserInputError(
      "Your account there doesn't share an email. Use another way to log in.",
    );
  }
  if (type === "only_login") {
    throw new UserInputError(
      "Choose a password first, or you can't log in anymore.",
    );
  }
  if (status === 401) {
    throw new AuthenticationError("Your session expired. Log in again.");
  }
  if (status === 400 || status === 422) {
    throw new UserInputError(
      "This login took too long or was already used. Try again.",
    );
  }
  if (status === 403) {
    throw new UserInputError("This type of login is turned off.");
  }
  console.error("[Arta] Failed:", status);
  throw new ApolloError(
    "The login service is not available. Try again soon.",
    "SSO_UNAVAILABLE",
  );
}
