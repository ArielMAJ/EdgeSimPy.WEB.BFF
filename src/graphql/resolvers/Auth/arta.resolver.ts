import { Arg, Ctx, Mutation, Query, Resolver } from "type-graphql";
import {
  connectArta,
  disconnect,
  getConnectedLogins,
  getLoginOptions,
  openWithArta,
  sendConnectCode,
} from "../../../services/authentication/arta.service";
import { languageOf } from "../../../services/authentication/languages";
import {
  RequestContext,
  identify,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { addressOf } from "../../../services/protection/middlewares";
import { consume } from "../../../services/protection/rate-limits";
import ArtaInput from "./types/inputs/ArtaInput";
import ArtaAnswer from "./types/objects/ArtaAnswer";
import LoginOptions, { ConnectedLogins } from "./types/objects/LoginOptions";
import TokenResponse from "./types/objects/TokenResponse";

@Resolver()
export default class ArtaResolver {
  @Query(() => LoginOptions, { description: "The types of login to show" })
  loginOptions(): Promise<LoginOptions> {
    return getLoginOptions();
  }

  @Query(() => ConnectedLogins, {
    description: "How the logged in person can come back",
  })
  async connectedLogins(@Ctx() context: RequestContext): Promise<ConnectedLogins> {
    await requireUser(context);
    return getConnectedLogins(context.req.headers.authorization!);
  }

  @Mutation(() => ArtaAnswer, {
    description:
      "Logs in with ARTA, Google, Apple or GitHub. With a login, connects it to that account",
  })
  async openWithArta(
    @Ctx() context: RequestContext,
    @Arg("input", () => ArtaInput) input: ArtaInput
  ): Promise<ArtaAnswer> {
    const { req } = context;
    await consume("loginAddress", addressOf(req));
    const { authorization } = req.headers;
    if (authorization) await requireUserToChange(context);
    const answer = await openWithArta(input, authorization);
    // Says now if there is no room for the account, instead of after logging in
    if (answer.login) {
      await identify(`Bearer ${answer.login.accessToken}`, languageOf(req));
    }
    return answer;
  }

  @Mutation(() => TokenResponse, {
    description:
      "Connects that account to the one here, with one proof that both are of the same person",
  })
  async connectArta(
    @Ctx() { req }: RequestContext,
    @Arg("ticket", () => String) ticket: string,
    @Arg("password", () => String, { nullable: true }) password?: string,
    @Arg("emailCode", () => String, { nullable: true }) emailCode?: string,
    @Arg("input", () => ArtaInput, {
      nullable: true,
      description: "A login that already opens the account here",
    })
    input?: ArtaInput
  ): Promise<TokenResponse> {
    await consume("loginAddress", addressOf(req));
    const login = await connectArta(ticket, { password, emailCode, input });
    await identify(`Bearer ${login.accessToken}`, languageOf(req));
    return login;
  }

  @Mutation(() => Boolean, {
    description: "Sends a code to the email of the account that is already here",
  })
  async sendConnectCode(
    @Ctx() { req }: RequestContext,
    @Arg("ticket", () => String) ticket: string
  ): Promise<boolean> {
    await consume("loginAddress", addressOf(req));
    await sendConnectCode(ticket);
    return true;
  }

  @Mutation(() => Boolean, {
    description: "The ARTA account doesn't open this one anymore",
  })
  async disconnectArta(@Ctx() context: RequestContext): Promise<boolean> {
    await requireUserToChange(context);
    await disconnect(context.req.headers.authorization!, "arta");
    return true;
  }

  @Mutation(() => Boolean, {
    description: "ARTA, Google, Apple or GitHub doesn't open this account anymore",
  })
  async disconnectLogin(
    @Ctx() context: RequestContext,
    @Arg("provider", () => String) provider: string
  ): Promise<boolean> {
    await requireUserToChange(context);
    await disconnect(context.req.headers.authorization!, provider);
    return true;
  }
}
