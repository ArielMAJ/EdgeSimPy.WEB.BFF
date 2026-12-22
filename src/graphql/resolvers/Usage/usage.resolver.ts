import { Ctx, Field, Int, ObjectType, Query, Resolver } from "type-graphql";
import {
  RequestContext,
  areAccountsFull,
  requireUser,
} from "../../../services/authentication/session.service";
import { orchestrator } from "../../../services/simulation/orchestrator.service";

@ObjectType()
export class Usage {
  @Field(() => Int)
  used!: number;

  @Field(() => Int, { nullable: true, description: "Empty for admins" })
  limit!: number | null;
}

@ObjectType()
export class AccountUsage {
  @Field(() => Usage)
  scenarios!: Usage;

  @Field(() => Usage)
  savedRuns!: Usage;

  @Field(() => Usage, { description: "Runs started in the last 24 hours" })
  runsToday!: Usage;

  @Field(() => Usage)
  runsAtOnce!: Usage;
}

@Resolver()
export default class UsageResolver {
  @Query(() => AccountUsage, { description: "What you use, and your limits" })
  async usage(@Ctx() context: RequestContext): Promise<AccountUsage> {
    const user = await requireUser(context);
    const usage = await orchestrator<Record<string, Usage>>(
      user,
      "GET",
      "/accounts/me/usage"
    );
    return {
      scenarios: usage.scenarios,
      savedRuns: usage.saved_runs,
      runsToday: usage.runs_today,
      runsAtOnce: usage.runs_at_once,
    };
  }

  @Query(() => Boolean, { description: "Whether new accounts can be created" })
  async acceptsAccounts(): Promise<boolean> {
    return !(await areAccountsFull());
  }
}
