import { ApolloError, UserInputError } from "../../errors";
import RegisterResponse from "../../graphql/resolvers/Auth/types/objects/RegisterResponse";
import config from "../../config";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import keysToCamelCase from "../../utils/response-parser";
import { isOnFor } from "../features/features.service";
import { inLanguage } from "./languages";
import { explainRefusal } from "./refusals";
import { sso } from "./sso";

export async function getCurrentUser(
  bearerToken: string,
  language?: string
): Promise<CurrentUserResponse> {
  const response = await sso("GET", "/user/me", {
    headers: { Authorization: bearerToken, ...inLanguage(language) },
  });

  return toCurrentUser(response.data);
}

/** An account as the SSO says it. */
export function toCurrentUser(record: any): CurrentUserResponse {
  const { id, name, email, createdAt, updatedAt, isEmailConfirmed } =
    keysToCamelCase(record);
  return {
    id,
    name,
    email,
    isAdmin: isAdmin(record),
    // An SSO that doesn't say it doesn't send emails either
    isEmailConfirmed: isEmailConfirmed !== false,
    createdAt: new Date(createdAt),
    updatedAt: new Date(updatedAt),
  };
}

/** The SSO may say it. The ones in ADMIN_USER_IDS are admins of this system only. */
function isAdmin(user: {
  id: number;
  user_type_data?: { title?: string };
}): boolean {
  return (
    config.ADMIN_USER_IDS.includes(String(user.id)) ||
    ["admin", "super_admin"].includes(user.user_type_data?.title ?? "")
  );
}

export async function registerNewUser(
  fullName: string,
  email: string,
  password: string,
  language?: string
): Promise<RegisterResponse & { id?: number }> {
  const response = await sso("POST", "/user/register", {
    data: {
      name: fullName,
      email,
      password,
      send_email: await isOnFor(email, "emails"),
    },
    headers: inLanguage(language),
  }).catch((error: any) => {
    if (error instanceof ApolloError) throw error;
    explainRefusal(error);
    console.error(`[RegisterNewUser] Error during registration: ${error};`);
    if (error?.response?.data?.detail?.[0]) {
      throw new UserInputError("An error occurred during registration.", {
        externalError: error,
      });
    }
    throw new ApolloError("An error occurred during registration.", "", {
      externalError: error,
    });
  });
  const camelCaseData = keysToCamelCase(response.data);
  const { name, ...rest } = camelCaseData as any;
  return {
    fullName: name,
    ...rest,
  };
}
