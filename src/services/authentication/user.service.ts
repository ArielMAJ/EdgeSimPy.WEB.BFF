import { ApolloError, UserInputError } from "apollo-server-express";
import RegisterResponse from "graphql/resolvers/Auth/types/objects/RegisterResponse";
import config from "../../config";
import CurrentUserResponse from "../../graphql/resolvers/Auth/types/objects/CurrentUserResponse";
import AxiosInstance from "../../utils/axios-instance";
import keysToCamelCase from "../../utils/response-parser";

export async function getCurrentUser(
  bearerToken: string
): Promise<CurrentUserResponse> {
  const response = await AxiosInstance.get(`${config.ARTA_SSO_URL}/user/me`, {
    headers: {
      Authorization: bearerToken,
    },
  });

  const camelCaseData = keysToCamelCase(response.data);
  const { id, name, email, createdAt, updatedAt } = camelCaseData;
  return {
    id,
    name,
    email,
    isAdmin: isAdmin(response.data),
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
  password: string
): Promise<RegisterResponse & { id?: number }> {
  const response = await AxiosInstance.post(
    `${config.ARTA_SSO_URL}/user/register`,
    {
      name: fullName,
      email,
      password,
    }
  ).catch((error: any) => {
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
