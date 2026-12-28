import {
  Arg,
  Ctx,
  Field,
  ID,
  Mutation,
  ObjectType,
  Query,
  Resolver,
} from "type-graphql";
import config from "../../../config";
import { ApolloError, ForbiddenError, notFound } from "../../../errors";
import {
  ConnectionRecord,
  OAuthProblem,
  answerRequest,
  connectionsOf,
  endConnection,
  showRequest,
} from "../../../services/authentication/connections.service";
import {
  RequestContext,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { isOnFor } from "../../../services/features/features.service";
import { ISSUER } from "../../../mcp/addresses";

@ObjectType({ description: "An assistant that wants to act for the person" })
export class ConnectionRequest {
  @Field({ description: "What it says about itself, which proves nothing" })
  name!: string;

  @Field({ description: "The site or program that gets the access" })
  goesTo!: string;

  @Field({ description: "Whether it asks to change things too" })
  canChange!: boolean;
}

@ObjectType({ description: "An assistant that acts for the person" })
export class Connection {
  @Field(() => ID)
  id!: string;

  @Field()
  name!: string;

  @Field()
  goesTo!: string;

  @Field()
  canChange!: boolean;

  @Field(() => Date)
  createdAt!: Date;

  @Field(() => Date, { nullable: true })
  usedAt!: Date | null;
}

/** Of an assistant that uses MCP. It isn't a login, and doesn't end the one of the app. */
@Resolver()
export default class ConnectionResolver {
  @Query(() => String, {
    nullable: true,
    description: "Address to write in the assistant. Empty when it is off",
  })
  async assistantAddress(
    @Ctx() context: RequestContext
  ): Promise<string | null> {
    const { email } = await requireUser(context);
    return (await isOnFor(email, "mcp")) ? config.MCP_URL : null;
  }

  @Query(() => ConnectionRequest)
  async connectionRequest(
    @Ctx() context: RequestContext,
    @Arg("request") request: string
  ): Promise<ConnectionRequest> {
    await requireAssistants(context);
    const asked = await showRequest(request).catch(explain);
    return {
      name: asked.name,
      goesTo: asked.goes_to,
      canChange: asked.can_change,
    };
  }

  @Mutation(() => String, {
    description: "Where the person goes back to, which ends the question",
  })
  async answerConnection(
    @Ctx() context: RequestContext,
    @Arg("request") request: string,
    @Arg("agrees") agrees: boolean,
    @Arg("canChange", { defaultValue: false }) canChange: boolean
  ): Promise<string> {
    await requireUserToChange(context);
    await requireAssistants(context);
    const answer = await answerRequest(loginOf(context), {
      request,
      agrees,
      can_change: canChange,
    }).catch(explain);
    const there = new URL(answer.redirect_uri);
    if (answer.code) there.searchParams.set("code", answer.code);
    else there.searchParams.set("error", "access_denied");
    if (answer.state !== null) there.searchParams.set("state", answer.state);
    // Says who answered (RFC 9207)
    there.searchParams.set("iss", ISSUER);
    return there.href;
  }

  @Query(() => [Connection], { description: "Yours, newest first" })
  async connections(@Ctx() context: RequestContext): Promise<Connection[]> {
    await requireUser(context);
    const records = await connectionsOf(loginOf(context)).catch(explain);
    return records.map(toConnection);
  }

  @Mutation(() => Boolean, { description: "It stops working at once" })
  async endConnection(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<boolean> {
    await requireUserToChange(context);
    if (!/^\d{1,10}$/.test(id)) throw notFound();
    await endConnection(loginOf(context), id).catch(explain);
    return true;
  }
}

const loginOf = (context: RequestContext): string =>
  context.req.headers.authorization ?? "";

async function requireAssistants(context: RequestContext): Promise<void> {
  const { email } = await requireUser(context);
  if (!(await isOnFor(email, "mcp"))) {
    throw new ForbiddenError("Assistants are not available for this account.");
  }
}

function explain(error: unknown): never {
  if (!(error instanceof OAuthProblem)) throw error;
  throw new ApolloError(
    "This request expired. Connect again from the assistant.",
    "REQUEST_OVER"
  );
}

const toConnection = (record: ConnectionRecord): Connection => ({
  id: String(record.id),
  name: record.name,
  goesTo: record.goes_to,
  canChange: record.can_change,
  createdAt: new Date(record.created_at),
  usedAt: record.used_at ? new Date(record.used_at) : null,
});
