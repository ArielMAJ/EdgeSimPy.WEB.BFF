import {
  Ctx,
  Field,
  ID,
  Int,
  ObjectType,
  Query,
  Resolver,
  registerEnumType,
} from "type-graphql";
import {
  RequestContext,
  areAccountsFull,
  requireUser,
} from "../../../services/authentication/session.service";
import { utc } from "../Scenario/scenario.resolver";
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
  algorithms!: Usage;

  @Field(() => Usage)
  savedRuns!: Usage;

  @Field(() => Usage)
  runsAtOnce!: Usage;

  @Field(() => Int, {
    nullable: true,
    description: "What is left. Each run uses one. Empty for admins",
  })
  credits!: number | null;
}

export enum CreditReason {
  welcome = "welcome",
  gift = "gift",
  run = "run",
  refund = "refund",
}
registerEnumType(CreditReason, { name: "CreditReason" });

@ObjectType()
export class CreditChange {
  @Field(() => ID)
  id!: string;

  @Field(() => Int, { description: "Negative when credits were used or taken" })
  amount!: number;

  @Field(() => CreditReason)
  reason!: CreditReason;

  @Field(() => Date)
  createdAt!: Date;
}

export interface CreditRecord {
  id: number;
  amount: number;
  reason: CreditReason;
  created_at: string;
}

export const toCreditChange = (record: CreditRecord): CreditChange => ({
  // Its own number would tell how much everyone uses this
  id: record.created_at,
  amount: record.amount,
  reason: record.reason,
  createdAt: utc(record.created_at),
});

interface UsageRecord {
  scenarios: Usage;
  algorithms: Usage;
  saved_runs: Usage;
  runs_at_once: Usage;
  credits: number | null;
}

@Resolver()
export default class UsageResolver {
  @Query(() => AccountUsage, { description: "What you use, and your limits" })
  async usage(@Ctx() context: RequestContext): Promise<AccountUsage> {
    const user = await requireUser(context);
    const usage = await orchestrator<UsageRecord>(
      user,
      "GET",
      "/accounts/me/usage",
    );
    return {
      scenarios: usage.scenarios,
      algorithms: usage.algorithms,
      savedRuns: usage.saved_runs,
      runsAtOnce: usage.runs_at_once,
      credits: usage.credits,
    };
  }

  @Query(() => [CreditChange], {
    description: "Where your credits came from and went to, newest first",
  })
  async creditHistory(@Ctx() context: RequestContext): Promise<CreditChange[]> {
    const user = await requireUser(context);
    const records = await orchestrator<CreditRecord[]>(
      user,
      "GET",
      "/accounts/me/credits",
    );
    return records.map(toCreditChange);
  }

  @Query(() => Boolean, { description: "Whether new accounts can be created" })
  async acceptsAccounts(): Promise<boolean> {
    return !(await areAccountsFull());
  }
}
