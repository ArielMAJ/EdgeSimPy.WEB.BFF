import { Ctx, Mutation, Resolver } from "type-graphql";
import {
  RequestContext,
  logOut,
} from "../../../../services/authentication/session.service";

@Resolver()
export default class LogOutResolver {
  @Mutation(() => Boolean, {
    description: "Ends this login, wherever there is a copy of it.",
  })
  async logOut(@Ctx() { req }: RequestContext): Promise<boolean> {
    await logOut(req.headers.authorization);
    return true;
  }
}
