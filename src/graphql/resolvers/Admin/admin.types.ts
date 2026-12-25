import { Field, ID, InputType, Int, ObjectType } from "type-graphql";

@ObjectType()
@InputType("LimitsInput")
export class Limits {
  @Field(() => Int, { description: "Accounts that can use the system" })
  maxAccounts!: number;

  @Field(() => Int)
  maxScenarios!: number;

  @Field(() => Int, {
    nullable: true,
    description: "Without it, a change keeps the one there was",
  })
  maxAlgorithms?: number | null;

  @Field(() => Int)
  maxSavedRuns!: number;

  @Field(() => Int, { description: "Credits a new account begins with" })
  startingCredits!: number;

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
  maxAlgorithms?: number | null;

  @Field(() => Int, { nullable: true })
  maxSavedRuns?: number | null;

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
  maxAlgorithms!: number | null;

  @Field(() => Int, { nullable: true })
  maxSavedRuns!: number | null;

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

@ObjectType({ description: "An account of this system" })
export class Person {
  @Field(() => ID)
  id!: number;

  @Field()
  name!: string;

  @Field({ description: "Empty for who didn't log in recently" })
  email!: string;

  @Field(() => Int)
  credits!: number;

  @Field(() => Int)
  scenarios!: number;

  @Field(() => Int)
  savedRuns!: number;

  @Field(() => Int, { description: "All of them, also the deleted ones" })
  runsStarted!: number;

  @Field(() => Date)
  joinedAt!: Date;
}
