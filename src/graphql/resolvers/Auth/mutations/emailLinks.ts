import { Arg, Ctx, Mutation, Resolver } from "type-graphql";
import {
  requireValidEmail,
  requireValidPassword,
} from "../../../../services/authentication/account-rules";
import {
  confirmEmail,
  requestPasswordReset,
  resetPassword,
  sendConfirmation,
} from "../../../../services/authentication/email-links.service";
import { languageOf } from "../../../../services/authentication/languages";
import {
  RequestContext,
  requireUserToChange,
} from "../../../../services/authentication/session.service";
import { addressOf } from "../../../../services/protection/middlewares";
import { consume } from "../../../../services/protection/rate-limits";

@Resolver()
export default class EmailLinksResolver {
  @Mutation(() => Boolean, {
    description: "Sends another link to confirm your email",
  })
  async sendEmailConfirmation(@Ctx() context: RequestContext): Promise<boolean> {
    const { email } = await requireUserToChange(context);
    await consume("emails", addressOf(context.req));
    await sendConfirmation(
      email,
      context.req.headers.authorization!,
      languageOf(context.req)
    );
    return true;
  }

  @Mutation(() => Boolean, {
    description: "Confirms an email, with the token of the link",
  })
  async confirmEmail(
    @Ctx() { req }: RequestContext,
    @Arg("token") token: string
  ): Promise<boolean> {
    await consume("links", addressOf(req));
    await confirmEmail(token);
    return true;
  }

  @Mutation(() => Boolean, {
    description:
      "Sends a link to choose a new password. Doesn't say if the account exists",
  })
  async requestPasswordReset(
    @Ctx() { req }: RequestContext,
    @Arg("email") email: string
  ): Promise<boolean> {
    requireValidEmail(email);
    await consume("emails", addressOf(req));
    await requestPasswordReset(email.trim().toLowerCase(), languageOf(req));
    return true;
  }

  @Mutation(() => Boolean, {
    description: "Changes the password, with the token of the link",
  })
  async resetPassword(
    @Ctx() { req }: RequestContext,
    @Arg("token") token: string,
    @Arg("password") password: string
  ): Promise<boolean> {
    requireValidPassword(password);
    await consume("links", addressOf(req));
    await resetPassword(token, password, languageOf(req));
    return true;
  }
}
