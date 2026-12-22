import { ApolloError, AuthenticationError } from "apollo-server-express";
import { createHash } from "crypto";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import { getCurrentUser } from "./user.service";

export interface RequestContext {
  req: { headers: { authorization?: string } };
}

const REMEMBER_FOR_MS = 30 * 1000;
const MAX_REMEMBERED = 1000;
const sessions = new Map<
  string,
  { user: CurrentUserResponse; until: number }
>();

/**
 * Returns the logged in user or refuses the operation. The SSO's answer is remembered
 * for a few seconds, since the app asks for updates often while a simulation runs.
 */
export async function requireUser(
  context: RequestContext
): Promise<CurrentUserResponse> {
  const authorization = context.req.headers.authorization;
  if (!authorization) throw new AuthenticationError("Log in to continue.");

  const key = createHash("sha256").update(authorization).digest("hex");
  const known = sessions.get(key);
  if (known && known.until > Date.now()) return known.user;

  const user = await getCurrentUser(authorization).catch((error) => {
    sessions.delete(key);
    if ([401, 403].includes(error?.response?.status)) {
      throw new AuthenticationError("Your session expired. Log in again.");
    }
    console.error("[Session] SSO request failed:", error.message);
    throw new ApolloError(
      "The login service is not available. Try again soon.",
      "SSO_UNAVAILABLE"
    );
  });

  if (sessions.size >= MAX_REMEMBERED) sessions.clear();
  sessions.set(key, { user, until: Date.now() + REMEMBER_FOR_MS });
  return user;
}
