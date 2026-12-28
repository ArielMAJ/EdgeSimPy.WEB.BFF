import { ApolloServer } from "@apollo/server";
import { ApolloServerPluginLandingPageDisabled } from "@apollo/server/plugin/disabled";
import "reflect-metadata";
import { BuildSchemaOptions, buildSchema } from "type-graphql";
import AdminResolver from "./resolvers/Admin/admin.resolver";
import AlgorithmResolver from "./resolvers/Algorithm/algorithm.resolver";
import PublicationResolver from "./resolvers/Algorithm/publication.resolver";
import SharingResolver from "./resolvers/Sharing/sharing.resolver";
import LoginRequestResolver from "./resolvers/Auth/mutations/loginRequest";
import LogOutResolver from "./resolvers/Auth/mutations/logOut";
import ArtaResolver from "./resolvers/Auth/arta.resolver";
import ConnectionResolver from "./resolvers/Auth/connection.resolver";
import EmailLinksResolver from "./resolvers/Auth/mutations/emailLinks";
import RegisterRequestResolver from "./resolvers/Auth/mutations/registerRequest";
import GetCurrentUserResolver from "./resolvers/Auth/queries/currentUser";
import InfoResolver from "./resolvers/Info/queries/info";
import FeatureResolver from "./resolvers/Feature/feature.resolver";
import RunResolver from "./resolvers/Run/run.resolver";
import ScenarioResolver from "./resolvers/Scenario/scenario.resolver";
import TipsResolver from "./resolvers/Usage/tips.resolver";
import UsageResolver from "./resolvers/Usage/usage.resolver";
import { describeError } from "./describe-error";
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
      LogOutResolver,
      EmailLinksResolver,
      ArtaResolver,
      ConnectionResolver,
      InfoResolver,
      ScenarioResolver,
      RunResolver,
      AlgorithmResolver,
      PublicationResolver,
      SharingResolver,
      UsageResolver,
      TipsResolver,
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
    formatError: describeError,
  });
};

export default apolloServer;
