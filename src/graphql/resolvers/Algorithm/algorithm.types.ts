import {
  Field,
  ID,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from "type-graphql";
import { Shared, SharedRecord } from "../Sharing/sharing.types";

@ObjectType({ description: "About an algorithm. What isn't known is empty" })
export class Paper {
  @Field()
  url!: string;

  @Field()
  title!: string;

  @Field()
  authors!: string;

  @Field()
  abstract!: string;
}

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

  @Field({
    description:
      "It comes with the system. It is of nobody, and admins change it",
  })
  isExample!: boolean;

  @Field(() => Int)
  latestVersion!: number;

  @Field(() => String, {
    nullable: true,
    description: "What it was copied from",
  })
  basedOn!: string | null;

  @Field(() => Paper, { nullable: true })
  paper!: Paper | null;

  @Field(() => String, {
    nullable: true,
    description: "Of the code of others that it was adapted from",
  })
  license!: string | null;

  @Field(() => String, {
    nullable: true,
    description: "Where that code is",
  })
  sourceUrl!: string | null;

  @Field({
    description:
      "It is an instant version: services start without being downloaded",
  })
  isInstant!: boolean;

  @Field({
    description:
      "For an admin to show it to everyone. It already opens by its link",
  })
  isWaiting!: boolean;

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

export enum PublicationStatus {
  pending = "pending",
  approved = "approved",
  refused = "refused",
}
registerEnumType(PublicationStatus, { name: "PublicationStatus" });

@ObjectType({ description: "Asking an admin to show an algorithm to everyone" })
export class Publication {
  @Field(() => ID)
  id!: string;

  @Field(() => PublicationStatus)
  status!: PublicationStatus;

  @Field(() => Paper, { nullable: true })
  paper!: Paper | null;

  @Field({ description: "Why it was refused" })
  reason!: string;

  @Field(() => Date)
  askedAt!: Date;
}

@ObjectType({ description: "For admins, with what it is about" })
export class PublicationRequest extends Publication {
  @Field(() => ID)
  algorithmId!: string;

  @Field()
  algorithmName!: string;

  @Field()
  algorithmDescription!: string;

  @Field()
  ownerName!: string;

  @Field(() => String, { nullable: true })
  ownerEmail!: string | null;
}

@InputType()
export class PaperInput {
  @Field({ defaultValue: "" })
  url!: string;

  @Field({ defaultValue: "" })
  title!: string;

  @Field({ defaultValue: "" })
  authors!: string;

  @Field({ defaultValue: "" })
  abstract!: string;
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

  @Field(() => ID, {
    nullable: true,
    description: "Of the one it was copied from. A copy of an instant one is too",
  })
  basedOnId?: string | null;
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

export interface PublicationRecord {
  uuid: string;
  status: PublicationStatus;
  paper: Paper | null;
  reason: string;
  created_at: string;
}

export interface PublicationRequestRecord extends PublicationRecord {
  algorithm_uuid: string;
  algorithm_name: string;
  algorithm_description: string;
  owner_name: string;
  owner_email: string | null;
}

export interface AlgorithmRecord extends SharedRecord {
  /** Missing in earlier versions of the Logger */
  paper?: Paper | null;
  waiting?: boolean;
  /** The id of one that comes with the system */
  standard?: string | null;
  standard_version?: number | null;
  /** Of one adapted from the code of others */
  license?: string | null;
  source_url?: string | null;
  is_instant?: boolean;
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
