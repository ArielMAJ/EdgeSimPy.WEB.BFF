import { Field, ID, InputType, Int, ObjectType } from "type-graphql";
import { Shared, SharedRecord } from "../Sharing/sharing.types";

@ObjectType({
  implements: Shared,
  description: "Decides where the services of a scenario run",
})
export class Algorithm extends Shared {
  @Field(() => ID)
  id!: string;

  @Field()
  name!: string;

  @Field()
  description!: string;

  @Field({ description: "It came with the system, so nobody changes it" })
  isExample!: boolean;

  @Field(() => Int)
  latestVersion!: number;

  @Field(() => String, {
    nullable: true,
    description: "What it was copied from",
  })
  basedOn!: string | null;

  @Field(() => Date, { nullable: true })
  createdAt!: Date | null;

  @Field(() => Date, { nullable: true })
  updatedAt!: Date | null;
}

@ObjectType({ description: "The code as it was saved once. It never changes" })
export class AlgorithmVersion {
  @Field(() => Int)
  number!: number;

  @Field({ description: "What changed, in the words of who saved it" })
  note!: string;

  @Field(() => Date, { nullable: true })
  createdAt!: Date | null;
}

@ObjectType()
export class AlgorithmCode extends AlgorithmVersion {
  @Field()
  code!: string;
}

@ObjectType({ description: "What stops some code from running here" })
export class CodeProblem {
  @Field({ description: "The rule, such as `import` or `syntax`" })
  code!: string;

  @Field()
  message!: string;

  @Field(() => Int)
  line!: number;

  @Field(() => Int)
  column!: number;

  @Field(() => Int)
  endLine!: number;

  @Field(() => Int)
  endColumn!: number;

  @Field(() => String, {
    nullable: true,
    description: "What it is about, such as the module that can't be used",
  })
  name!: string | null;
}

@InputType()
export class AlgorithmInput {
  @Field()
  name!: string;

  @Field({ defaultValue: "" })
  description!: string;
}

@InputType()
export class NewAlgorithmInput extends AlgorithmInput {
  @Field()
  code!: string;

  @Field({ defaultValue: "" })
  note!: string;

  @Field(() => String, { nullable: true })
  basedOn?: string | null;
}

@InputType()
export class VersionInput {
  @Field()
  code!: string;

  @Field({ defaultValue: "" })
  note!: string;

  @Field(() => Int, {
    description: "The one that was open. Refused if there is a newer one",
  })
  basedOnVersion!: number;
}

export interface ExampleRecord {
  id: string;
  name: string;
  description: string;
  version: number;
  code: string;
}

export interface AlgorithmRecord extends SharedRecord {
  uuid: string;
  name: string;
  description: string;
  latest_version: number;
  based_on: string | null;
  created_at: string;
  updated_at: string;
}

export interface VersionRecord {
  number: number;
  note: string;
  created_at: string;
}

export interface ProblemRecord {
  code: string;
  message: string;
  line: number;
  column: number;
  end_line: number;
  end_column: number;
  name: string | null;
}
