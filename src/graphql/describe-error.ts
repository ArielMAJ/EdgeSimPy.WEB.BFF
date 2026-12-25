import { ApolloServerErrorCode, unwrapResolverError } from "@apollo/server/errors";
import { GraphQLError, GraphQLFormattedError } from "graphql";

/** The rest is a mistake of ours */
const STATUS: Record<string, [number, string]> = {
  [ApolloServerErrorCode.GRAPHQL_PARSE_FAILED]: [400, "Bad Request"],
  [ApolloServerErrorCode.GRAPHQL_VALIDATION_FAILED]: [400, "Bad Request"],
  [ApolloServerErrorCode.OPERATION_RESOLUTION_FAILURE]: [400, "Bad Request"],
  [ApolloServerErrorCode.BAD_USER_INPUT]: [400, "Bad Request"],
  [ApolloServerErrorCode.BAD_REQUEST]: [400, "Bad Request"],
  UNAUTHENTICATED: [401, "Unauthorized"],
  FORBIDDEN: [403, "Forbidden"],
  NOT_FOUND: [404, "Not Found"],
};

/** What people see of an error */
export function describeError(error: GraphQLFormattedError, original: unknown) {
  const thrown = unwrapResolverError(original);
  if (!(thrown instanceof GraphQLError)) {
    // It can tell how the system is made
    console.error("[GraphQL] Unexpected error:", thrown);
    return {
      message: "There was a problem. Try again soon.",
      statusCode: 500,
      statusMessage: "Internal Server Error",
      code: "INTERNAL_SERVER_ERROR",
      path: error.path,
    };
  }
  const externalError = error.extensions?.externalError as any;
  const firstExternalError =
    externalError?.response?.data?.detail?.[0];
  const errorMessage =
    firstExternalError?.ctx?.reason ||
    firstExternalError?.msg?.replace("Value error, ", "") ||
    error.message;
  const [status, statusMessage] = STATUS[String(error.extensions?.code)] ?? [
    500,
    "Internal Server Error",
  ];
  return {
    message: errorMessage,
    statusCode:
      externalError?.response?.status ||
      externalError?.status ||
      status,
    statusMessage:
      externalError?.response?.statusText ||
      externalError?.response?.details ||
      statusMessage,
    code:
      externalError?.code ||
      error?.extensions?.code ||
      "INTERNAL_SERVER_ERROR",
    // Why the login ended, when it isn't only time
    reason: error.extensions?.reason,
    path: error.path,
    type: firstExternalError?.type,
    loc: firstExternalError?.loc,
  };
}
