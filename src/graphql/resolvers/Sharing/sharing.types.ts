import {
  ArgsType,
  Field,
  InputType,
  InterfaceType,
  Int,
  ObjectType,
  registerEnumType,
} from "type-graphql";

export enum Scope {
  mine = "mine",
  shared = "shared",
  public = "public",
  available = "available",
  everyone = "everyone",
}
registerEnumType(Scope, {
  name: "Scope",
  description:
    "Yours, shared with you by others, public, all of these (available), or " +
    "everyone's, only for admins",
});

export enum Visibility {
  private = "private",
  public = "public",
}
registerEnumType(Visibility, { name: "Visibility" });

/** What can be shared, with its address in the other services */
export enum Shareable {
  algorithm = "algorithms",
  scenario = "scenarios",
  run = "runs",
}
registerEnumType(Shareable, { name: "Shareable" });

@ArgsType()
export class ListArgs {
  @Field(() => Int, { defaultValue: 50 })
  limit!: number;

  @Field(() => Int, { defaultValue: 0 })
  offset!: number;

  @Field(() => Scope, { defaultValue: Scope.mine })
  scope!: Scope;

  @Field({ defaultValue: "", description: "Part of the name or of who made it" })
  search!: string;
}

@InterfaceType({ description: "Something that people can share" })
export abstract class Shared {
  @Field({ description: "Only its owner can change it" })
  mine!: boolean;

  @Field()
  ownerName!: string;

  @Field(() => String, { nullable: true, description: "Only for admins" })
  ownerEmail!: string | null;

  @Field(() => Visibility)
  visibility!: Visibility;
}

@ObjectType({ description: "Who can see something" })
export class Sharing {
  @Field(() => Visibility)
  visibility!: Visibility;

  @Field(() => [String], { description: "Who it was shared with" })
  emails!: string[];
}

@InputType()
export class SharingInput {
  @Field(() => Visibility)
  visibility!: Visibility;

  @Field(() => [String])
  emails!: string[];
}

export interface SharedRecord {
  mine: boolean;
  owner_name: string;
  owner_email: string | null;
  visibility: string;
}

export const toShared = (record: SharedRecord): Shared => ({
  mine: record.mine,
  ownerName: record.owner_name,
  ownerEmail: record.owner_email,
  visibility: record.visibility as Visibility,
});
