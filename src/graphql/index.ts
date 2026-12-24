import { ApolloServer } from "@apollo/server";
import { ApolloServerPluginLandingPageDisabled } from "@apollo/server/plugin/disabled";
import { GraphQLError } from "graphql";
import "reflect-metadata";
import { unwrapResolverError } from "@apollo/server/errors";
import { BuildSchemaOptions, buildSchema } from "type-graphql";
import AdminResolver from "./resolvers/Admin/admin.resolver";
import AlgorithmResolver from "./resolvers/Algorithm/algorithm.resolver";
import SharingResolver from "./resolvers/Sharing/sharing.resolver";
import LoginRequestResolver from "./resolvers/Auth/mutations/loginRequest";
import EmailLinksResolver from "./resolvers/Auth/mutations/emailLinks";
import RegisterRequestResolver from "./resolvers/Auth/mutations/registerRequest";
import GetCurrentUserResolver from "./resolvers/Auth/queries/currentUser";
import InfoResolver from "./resolvers/Info/queries/info";
import FeatureResolver from "./resolvers/Feature/feature.resolver";
import RunResolver from "./resolvers/Run/run.resolver";
import ScenarioResolver from "./resolvers/Scenario/scenario.resolver";
import UsageResolver from "./resolvers/Usage/usage.resolver";
import { MAX_TOKENS, limitQuerySize } from "../services/protection/query-size";
import { RequestContext } from "../services/authentication/session.service";

const IN_DEVELOPMENT = process.env.NODE_ENV !== "production";

/** Everything that can be asked for */
export const buildAppSchema = () => {
  const apolloSchemaOptions: BuildSchemaOptions = {
    resolvers: [
      GetCurrentUserResolver,
      RegisterRequestResolver,
      LoginRequestResolver,
      EmailLinksResolver,
      InfoResolver,
      ScenarioResolver,
      RunResolver,
      AlgorithmResolver,
      SharingResolver,
      UsageResolver,
      AdminResolver,
      FeatureResolver,
    ],
    validate: false,
  };
  return buildSchema(apolloSchemaOptions);
};

const apolloServer = async () => {
  const apolloSchema = await buildAppSchema();

  return new ApolloServer<RequestContext>({
    schema: apolloSchema,
    // The app never sends more than one query, and always as JSON
    allowBatchedHttpRequests: false,
    csrfPrevention: true,
    parseOptions: { maxTokens: MAX_TOKENS },
    validationRules: [limitQuerySize],
    introspection: IN_DEVELOPMENT,
    hideSchemaDetailsFromClientErrors: !IN_DEVELOPMENT,
    includeStacktraceInErrorResponses: false,
    ...(IN_DEVELOPMENT
      ? {}
      : { plugins: [ApolloServerPluginLandingPageDisabled()] }),
    formatError: (error, original) => {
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
      return {
        message: errorMessage,
        statusCode:
          externalError?.response?.status ||
          externalError?.status ||
          500,
        statusMessage:
          externalError?.response?.statusText ||
          externalError?.response?.details ||
          "Internal Server Error",
        code:
          externalError?.code ||
          error?.extensions?.code ||
          "INTERNAL_SERVER_ERROR",
        path: error.path,
        type: firstExternalError?.type,
        loc: firstExternalError?.loc,
      };
    },
  });
};

export default apolloServer;
