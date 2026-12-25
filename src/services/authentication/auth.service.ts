import { ApolloError, AuthenticationError } from "../../errors";
import TokenResponse from "../../graphql/resolvers/Auth/types/objects/TokenResponse";
import keysToCamelCase from "../../utils/response-parser";
import { explainRefusal } from "./refusals";
import { sso } from "./sso";

export async function requestToken(
  email: string,
  password: string
): Promise<TokenResponse> {
  const response = await sso("POST", "/auth/token", {
    data: {
      username: email,
      password,
    },
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
  }).catch((error: any) => {
    if (error instanceof ApolloError) throw error;
    explainRefusal(error);
    console.error(
      `[LoginRequestResolver] Error while requesting token: ${error.message}`
    );
    if (error?.response && error?.response?.status === 401) {
      // Without the error of the SSO, whose message would take the place of this one
      throw new AuthenticationError("Invalid email or password.");
    }
    if (error?.response?.status === 503) {
      throw new ApolloError(
        "The login service is not available. Try again soon.",
        "SSO_UNAVAILABLE"
      );
    }
    throw new ApolloError(
      "An error occurred while logging in.",
      "UNKNOWN_ERROR",
      {
        externalError: error,
      }
    );
  });
  const camelCaseData = keysToCamelCase(response.data);
  const { accessToken, tokenType, expiresAt } = camelCaseData;
  return {
    accessToken,
    tokenType,
    expiresAt: new Date(expiresAt),
  };
}
