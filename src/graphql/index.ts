import { ApolloServerPluginLandingPageDisabled } from "apollo-server-core";
import { ApolloServer } from "apollo-server-express";
import "reflect-metadata";
import { BuildSchemaOptions, buildSchema } from "type-graphql";
import { Container } from "typedi";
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
import { limitQuerySize } from "../services/protection/query-size";

const IN_DEVELOPMENT = process.env.NODE_ENV !== "production";

const apolloServer = async () => {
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
    container: Container,
  };
  const apolloSchema = await buildSchema(apolloSchemaOptions);

  return new ApolloServer({
    schema: apolloSchema,
    // The app never sends more than one query, and always as JSON
    allowBatchedHttpRequests: false,
    csrfPrevention: true,
    validationRules: [limitQuerySize],
    introspection: IN_DEVELOPMENT,
    ...(IN_DEVELOPMENT
      ? {}
      : { plugins: [ApolloServerPluginLandingPageDisabled()] }),
    context: ({ req }) => ({ req }),
    formatError: (error) => {
      const firstExternalError =
        error.extensions?.externalError?.response?.data?.detail?.[0];
      const errorMessage =
        firstExternalError?.ctx?.reason ||
        firstExternalError?.msg?.replace("Value error, ", "") ||
        error.message;
      return {
        message: errorMessage,
        statusCode:
          error.extensions?.externalError?.response?.status ||
          error.extensions?.externalError?.status ||
          500,
        statusMessage:
          error.extensions?.externalError?.response?.statusText ||
          error.extensions?.externalError?.response?.details ||
          "Internal Server Error",
        code:
          error.extensions?.externalError?.code ||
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
