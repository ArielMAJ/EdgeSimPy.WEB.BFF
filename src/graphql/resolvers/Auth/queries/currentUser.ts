import { Ctx, Query, Resolver } from "type-graphql";
import {
  RequestContext,
  requireUser,
} from "../../../../services/authentication/session.service";
import { isOnFor } from "../../../../services/features/features.service";
import CurrentUserResponse from "../types/objects/CurrentUserResponse";

@Resolver()
export default class GetCurrentUserResolver {
  @Query(() => CurrentUserResponse, { description: "Current user data" })
  async currentUser(
    @Ctx() context: RequestContext
  ): Promise<CurrentUserResponse> {
    const user = await requireUser(context);
    // Without emails, there is nothing to confirm
    const isEmailConfirmed =
      user.isEmailConfirmed || !(await isOnFor(user.email, "emails"));
    return { ...user, isEmailConfirmed };
  }
}
