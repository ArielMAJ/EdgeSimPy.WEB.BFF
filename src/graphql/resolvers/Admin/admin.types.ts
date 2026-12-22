import { Field, ID, InputType, Int, ObjectType } from "type-graphql";

@ObjectType()
@InputType("LimitsInput")
export class Limits {
  @Field(() => Int, { description: "Accounts that can use the system" })
  maxAccounts!: number;

  @Field(() => Int)
  maxScenarios!: number;

  @Field(() => Int)
  maxSavedRuns!: number;

  @Field(() => Int, { description: "Of one account, in 24 hours" })
  maxRunsPerDay!: number;

  @Field(() => Int)
  maxRunsAtOnce!: number;

  @Field(() => Int, { description: "Of all accounts together, in 24 hours" })
  maxRunsPerDayOverall!: number;
}

@ObjectType()
export class LimitsInUse {
  @Field(() => Limits)
  limits!: Limits;

  @Field(() => Limits, { description: "Used until an admin changes something" })
  defaults!: Limits;

  @Field(() => Int, { description: "Accounts in the system now" })
  accounts!: number;

  @Field(() => Int, { description: "By all accounts, in the last 24 hours" })
  runsToday!: number;

  @Field(() => Date, { nullable: true })
  changedAt!: Date | null;
}

@InputType()
export class GrantInput {
  @Field()
  email!: string;

  @Field(() => Int, { nullable: true, description: "Empty is like everyone" })
  maxScenarios?: number | null;

  @Field(() => Int, { nullable: true })
  maxSavedRuns?: number | null;

  @Field(() => Int, { nullable: true })
  maxRunsPerDay?: number | null;

  @Field(() => Int, { nullable: true })
  maxRunsAtOnce?: number | null;
}

@ObjectType({
  description: "A guaranteed account and limits of their own, for one person",
})
export class Grant {
  @Field(() => ID)
  id!: number;

  @Field()
  email!: string;

  @Field(() => Int, { nullable: true })
  maxScenarios!: number | null;

  @Field(() => Int, { nullable: true })
  maxSavedRuns!: number | null;

  @Field(() => Int, { nullable: true })
  maxRunsPerDay!: number | null;

  @Field(() => Int, { nullable: true })
  maxRunsAtOnce!: number | null;
}

@ObjectType({ description: "Who to ask for an account or higher limits" })
export class SystemOwner {
  @Field()
  name!: string;

  @Field(() => String, { nullable: true })
  email!: string | null;

  @Field(() => String, { nullable: true })
  donationUrl!: string | null;
}
