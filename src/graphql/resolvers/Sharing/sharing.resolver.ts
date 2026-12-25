import { ForbiddenError, UserInputError } from "../../../errors";
import { Arg, Ctx, ID, Mutation, Query, Resolver } from "type-graphql";
import { requireValidEmail } from "../../../services/authentication/account-rules";
import {
  RequestContext,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { tellShared } from "../../../services/notifications/notifications.service";
import { addressOf as addressOfAlgorithm } from "../../../services/simulation/examples.service";
import { idIn } from "../../../services/simulation/ids";
import {
  Owner,
  orchestrator,
} from "../../../services/simulation/orchestrator.service";
import {
  ListArgs,
  Scope,
  Shareable,
  Sharing,
  SharingInput,
} from "./sharing.types";

const MAX_EMAILS = 50;

const addressOf = async (user: Owner, kind: Shareable, id: string) =>
  `${
    kind === Shareable.algorithm
      ? await addressOfAlgorithm(user, id)
      : `/${kind}/${idIn(id)}`
  }/sharing`;

@Resolver()
export default class SharingResolver {
  @Query(() => Sharing, { description: "Only for its owner and admins" })
  async sharing(
    @Ctx() context: RequestContext,
    @Arg("kind", () => Shareable) kind: Shareable,
    @Arg("id", () => ID) id: string
  ): Promise<Sharing> {
    const user = await requireUser(context);
    return orchestrator<Sharing>(user, "GET", await addressOf(user, kind, id));
  }

  @Mutation(() => Sharing, {
    description:
      "Replaces who can see something of yours. Admins can also make private what " +
      "others made public.",
  })
  async share(
    @Ctx() context: RequestContext,
    @Arg("kind", () => Shareable) kind: Shareable,
    @Arg("id", () => ID) id: string,
    @Arg("input", () => SharingInput) { visibility, emails }: SharingInput
  ): Promise<Sharing> {
    const user = await requireUserToChange(context);
    if (emails.length > MAX_EMAILS) {
      throw new UserInputError(`Share with up to ${MAX_EMAILS} people.`);
    }
    emails.forEach(requireValidEmail);
    const address = await addressOf(user, kind, id);
    const before = await orchestrator<Sharing>(user, "GET", address);
    const now = await orchestrator<Sharing>(user, "PUT", address, {
      data: { visibility, emails },
    });
    // Each person is told once, and not again when someone else is added
    tellShared(
      user,
      `/${kind}/${idIn(id)}`,
      now.emails.filter((email) => !before.emails.includes(email)),
      { kind, address: address.replace(/\/sharing$/, "") },
      context.req.headers?.authorization
    );
    return now;
  }
}

/** One page of a list of algorithms, scenarios or runs. */
export function listOf<T>(
  user: Owner,
  kind: Shareable,
  { limit, offset, scope, search }: ListArgs,
  filters: Record<string, string | undefined> = {}
): Promise<T[]> {
  if (scope === Scope.everyone && !user.isAdmin) {
    throw new ForbiddenError("Only admins can see everyone's.");
  }
  return orchestrator<T[]>(user, "GET", `/${kind}`, {
    params: {
      limit,
      offset,
      scope,
      search: search.trim().slice(0, 255) || undefined,
      ...filters,
    },
  });
}
