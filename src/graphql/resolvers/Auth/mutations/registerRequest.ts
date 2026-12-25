import { Arg, Ctx, Mutation, Resolver } from "type-graphql";
import { languageOf } from "../../../../services/authentication/languages";
import {
  RequestContext,
  enter,
  requireRoomFor,
} from "../../../../services/authentication/session.service";
import { requireValidAccount } from "../../../../services/authentication/account-rules";
import { registerNewUser } from "../../../../services/authentication/user.service";
import { addressOf } from "../../../../services/protection/middlewares";
import { consume } from "../../../../services/protection/rate-limits";
import RegisterRequestInput from "../types/inputs/RegisterRequestInput";
import RegisterResponse from "../types/objects/RegisterResponse";

@Resolver()
export default class RegisterRequestResolver {
  @Mutation(() => RegisterResponse, { description: "Registers new user." })
  async registerRequest(
    @Ctx() { req }: RequestContext,
    @Arg("input", () => RegisterRequestInput)
    { fullName, email, password }: RegisterRequestInput
  ): Promise<RegisterResponse> {
    await consume("register", addressOf(req));
    requireValidAccount(fullName, email, password);
    await requireRoomFor(email);
    const user = await registerNewUser(
      fullName,
      email,
      password,
      languageOf(req)
    );
    // Others may have taken the last places meanwhile
    if (user.id) await enter({ id: user.id, isAdmin: false, email, name: fullName });
    return user;
  }
}
