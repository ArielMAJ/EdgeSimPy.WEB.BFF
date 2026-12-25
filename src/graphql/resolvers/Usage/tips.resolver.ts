import { UserInputError } from "../../../errors";
import { Arg, Ctx, Mutation, Query, Resolver } from "type-graphql";
import {
  RequestContext,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { orchestrator } from "../../../services/simulation/orchestrator.service";

const TIPS = "/accounts/me/closed-tips";

/** Of the person and not of the browser, so that they are read only once. */
@Resolver()
export default class TipsResolver {
  @Query(() => [String], { description: "The tips that you already closed" })
  async closedTips(@Ctx() context: RequestContext): Promise<string[]> {
    return orchestrator<string[]>(await requireUser(context), "GET", TIPS);
  }

  @Mutation(() => Boolean)
  async closeTip(
    @Ctx() context: RequestContext,
    @Arg("tip") tip: string
  ): Promise<boolean> {
    const user = await requireUserToChange(context);
    if (!/^[a-z][a-z0-9-]{0,59}$/.test(tip)) {
      throw new UserInputError("This tip doesn't exist.");
    }
    await orchestrator(user, "PUT", `${TIPS}/${tip}`);
    return true;
  }

  @Mutation(() => Boolean, { description: "Shows every tip again" })
  async showAllTips(@Ctx() context: RequestContext): Promise<boolean> {
    const user = await requireUserToChange(context);
    await orchestrator(user, "DELETE", TIPS);
    return true;
  }
}
