import { Ctx, Query, Resolver } from "type-graphql";
import {
  RequestContext,
  requireUser,
} from "../../../../services/authentication/session.service";
import CurrentUserResponse from "../types/objects/CurrentUserResponse";

@Resolver()
export default class GetCurrentUserResolver {
  @Query(() => CurrentUserResponse, { description: "Current user data" })
  async currentUser(
    @Ctx() context: RequestContext
  ): Promise<CurrentUserResponse> {
    return requireUser(context);
  }
}
