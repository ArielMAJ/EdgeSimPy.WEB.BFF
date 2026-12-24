import {
  Arg,
  Ctx,
  Field,
  ID,
  InputType,
  Int,
  Mutation,
  ObjectType,
  Query,
  Resolver,
  registerEnumType,
} from "type-graphql";
import {
  RequestContext,
  requireAdmin,
  requireUser,
} from "../../../services/authentication/session.service";
import {
  changeFeature,
  getActive,
  getChanges,
  getFeatures,
} from "../../../services/features/features.service";
import { Rollout } from "../../../services/features/flags";

registerEnumType(Rollout, {
  name: "Rollout",
  description: "Who has a feature that is on",
  valuesConfig: {
    percentage: { description: "A part of the people, and the chosen ones" },
    users: { description: "Only the chosen ones" },
  },
});

@InputType()
export class FeatureInput {
  @Field({ description: "Off is off for everyone, whatever the rest says" })
  isOn!: boolean;

  @Field(() => Rollout)
  rollout!: Rollout;

  @Field(() => Int, { description: "From 0 to 100" })
  percentage!: number;

  @Field(() => [String], { description: "Emails of the chosen ones" })
  people!: string[];

  @Field(() => [String], { description: "Emails of who never has it" })
  excludedPeople!: string[];
}

@ObjectType({ description: "Something that admins can turn on and off" })
export class Feature {
  @Field(() => ID)
  key!: string;

  @Field()
  name!: string;

  @Field()
  description!: string;

  @Field()
  isOn!: boolean;

  @Field(() => Rollout)
  rollout!: Rollout;

  @Field(() => Int)
  percentage!: number;

  @Field(() => [String])
  people!: string[];

  @Field(() => [String])
  excludedPeople!: string[];

  @Field(() => String, { nullable: true })
  changedBy!: string | null;

  @Field(() => Date, { nullable: true, description: "Empty if it never was" })
  changedAt!: Date | null;
}

@Resolver()
export default class FeatureResolver {
  @Query(() => [String], {
    description:
      "Keys of the features you have. Without logging in, the ones that at least some people have",
  })
  async activeFeatures(@Ctx() context: RequestContext): Promise<string[]> {
    if (!context.req.headers.authorization) return getActive();
    return getActive((await requireUser(context)).email);
  }

  @Query(() => [Feature], { description: "Only for admins" })
  async features(@Ctx() context: RequestContext): Promise<Feature[]> {
    await requireAdmin(context);
    return getFeatures();
  }

  @Query(() => [Feature], {
    description: "Only for admins. How it was after each change, newest first",
  })
  async featureChanges(
    @Ctx() context: RequestContext,
    @Arg("key", () => ID) key: string
  ): Promise<Feature[]> {
    await requireAdmin(context);
    return getChanges(key);
  }

  @Mutation(() => Feature, {
    description: "Only for admins. Everyone sees it in less than a minute.",
  })
  async changeFeature(
    @Ctx() context: RequestContext,
    @Arg("key", () => ID) key: string,
    @Arg("rules", () => FeatureInput) rules: FeatureInput
  ): Promise<Feature> {
    const admin = await requireAdmin(context);
    return changeFeature(key, rules, admin.name || admin.email);
  }
}
