import { Arg, Ctx, Mutation, Resolver } from "type-graphql";
import { AuthenticationError } from "../../../../errors";
import { requestToken } from "../../../../services/authentication/auth.service";
import { languageOf } from "../../../../services/authentication/languages";
import {
  RequestContext,
  identify,
} from "../../../../services/authentication/session.service";
import { addressOf } from "../../../../services/protection/middlewares";
import { consume } from "../../../../services/protection/rate-limits";
import LoginRequestInput from "../types/inputs/LoginRequestInput";
import TokenResponse from "../types/objects/TokenResponse";

@Resolver()
export default class LoginRequestResolver {
  @Mutation(() => TokenResponse, { description: "Logs the user in." })
  async loginRequest(
    @Ctx() { req }: RequestContext,
    @Arg("input", () => LoginRequestInput)
    { email, password }: LoginRequestInput
  ): Promise<TokenResponse> {
    // Nobody registers with more, and long ones are only to make this work hard
    if (email.length > 255 || password.length > 128) {
      throw new AuthenticationError("Invalid email or password.");
    }
    const address = addressOf(req);
    await consume("loginAddress", address);
    // By address too, so nobody can lock someone else out of their account
    await consume("login", `${address} ${email.trim().toLowerCase()}`);
    const token = await requestToken(email, password);
    // Says now if there is no room for the account, instead of after logging in
    await identify(`Bearer ${token.accessToken}`, languageOf(req));
    return token;
  }
}
