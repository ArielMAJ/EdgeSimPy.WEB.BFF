import { Field, Float, ID, InputType, Int, ObjectType } from "type-graphql";
import { Shared } from "../../Sharing/sharing.types";

@ObjectType({ description: "How many items of a type a scenario has" })
export class ItemCount {
  @Field()
  type!: string;

  @Field(() => Int)
  count!: number;
}

@ObjectType({ implements: Shared, description: "Input of a simulation" })
export class Scenario extends Shared {
  @Field(() => ID)
  id!: string;

  @Field()
  name!: string;

  @Field()
  description!: string;

  @Field({ description: "False until its file is uploaded" })
  ready!: boolean;

  @Field(() => Float, { nullable: true })
  sizeBytes!: number | null;

  @Field(() => [ItemCount])
  counts!: ItemCount[];

  @Field(() => Date)
  createdAt!: Date;

  @Field(() => Date)
  updatedAt!: Date;

  /** Not exposed */
  filePath!: string;
}

@ObjectType({ description: "Where to send the file of a scenario" })
export class ScenarioUpload {
  @Field(() => Scenario)
  scenario!: Scenario;

  @Field({ description: "Accepts one PUT request with the JSON as its body" })
  uploadUrl!: string;
}

@InputType()
export class ScenarioInput {
  @Field()
  name!: string;

  @Field({ defaultValue: "" })
  description!: string;
}

@InputType()
export class ItemCountInput {
  @Field()
  type!: string;

  @Field(() => Int)
  count!: number;
}
