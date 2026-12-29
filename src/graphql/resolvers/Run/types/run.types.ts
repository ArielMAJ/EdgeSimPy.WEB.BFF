import {
  Field,
  Float,
  ID,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from "type-graphql";
import { Shared } from "../../Sharing/sharing.types";

export enum RunStatus {
  created = "created",
  queued = "queued",
  running = "running",
  succeeded = "succeeded",
  failed = "failed",
}
registerEnumType(RunStatus, { name: "RunStatus" });

@ObjectType({ description: "Main numbers of a finished run" })
export class RunSummary {
  @Field(() => Int)
  steps!: number;

  @Field(() => Int)
  servers!: number;

  @Field(() => Int)
  services!: number;

  @Field(() => Int)
  users!: number;

  @Field(() => Int, { description: "Services with a server at the end" })
  placedServices!: number;

  @Field(() => Int)
  requests!: number;

  @Field(() => Int)
  answeredRequests!: number;

  @Field(() => Int, { description: "Answered after the agreed limit (SLA)" })
  lateRequests!: number;

  @Field(() => Int, { description: "Not answered, as a service was not ready" })
  waitingRequests!: number;

  @Field(() => Float, {
    nullable: true,
    description: "Share of all requests answered within the limit, 0 to 1",
  })
  onTimeRate!: number | null;

  @Field(() => Float, { nullable: true, description: "Of answered requests" })
  averageDelay!: number | null;

  @Field(() => Int, { description: "Completed moves between servers" })
  moves!: number;

  @Field(() => Float)
  averagePower!: number;

  @Field(() => Float, { description: "Real time the simulation took" })
  seconds!: number;
}

@ObjectType({
  implements: Shared,
  description: "One execution of an algorithm over a scenario",
})
export class Run extends Shared {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  scenarioId!: string;

  @Field({ description: "Name the scenario had when the run was created" })
  scenarioName!: string;

  @Field({
    description:
      "`custom`, or the id of an example in the first runs. Prefer `algorithmId`",
  })
  algorithm!: string;

  @Field(() => ID, { description: "It may have been deleted, or be private" })
  algorithmId!: string;

  @Field(() => String, {
    nullable: true,
    description: "The one it had when the run was created. Empty in the first runs",
  })
  algorithmName!: string | null;

  @Field({
    description:
      "Its algorithm is an instant version: services start without being downloaded",
  })
  isInstant!: boolean;

  @Field(() => Int)
  algorithmVersion!: number;

  @Field(() => Int)
  maxSteps!: number;

  @Field(() => Float)
  seed!: number;

  @Field()
  stopWhenPlaced!: boolean;

  @Field(() => RunStatus)
  status!: RunStatus;

  @Field(() => String, { nullable: true })
  error!: string | null;

  @Field(() => RunSummary, { nullable: true })
  summary!: RunSummary | null;

  @Field(() => Date)
  createdAt!: Date;

  @Field(() => Date, { nullable: true })
  startedAt!: Date | null;

  @Field(() => Date, { nullable: true })
  finishedAt!: Date | null;

  /** Not exposed */
  tracePath!: string;
  metricsPath!: string;
}

@InputType()
export class RunInput {
  @Field(() => ID)
  scenarioId!: string;

  @Field({ description: "The id of an example, or of someone's algorithm" })
  algorithm!: string;

  @Field(() => Int, { nullable: true, description: "The last one, if not said" })
  algorithmVersion?: number | null;

  @Field(() => Int, { defaultValue: 60 })
  maxSteps!: number;

  @Field(() => Float, { defaultValue: 428956419 })
  seed!: number;

  @Field({
    defaultValue: false,
    description: "Stop once every service has a server",
  })
  stopWhenPlaced!: boolean;
}
