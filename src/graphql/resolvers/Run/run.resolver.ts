import { ApolloError, UserInputError } from "../../../errors";
import {
  Arg,
  Args,
  Ctx,
  FieldResolver,
  ID,
  Mutation,
  Query,
  Resolver,
  Root,
} from "type-graphql";
import {
  RequestContext,
  requireConfirmedUser,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { idIn } from "../../../services/simulation/ids";
import {
  Owner,
  RunRecord,
  ScenarioRecord,
  orchestrator,
} from "../../../services/simulation/orchestrator.service";
import {
  findExample,
  isUuid,
} from "../../../services/simulation/examples.service";
import storage from "../../../services/storage";
import { utc } from "../Scenario/scenario.resolver";
import { listOf } from "../Sharing/sharing.resolver";
import { ListArgs, Shareable, toShared } from "../Sharing/sharing.types";
import { Run, RunInput, RunStatus } from "./types/run.types";

/** On Vercel, starting a run only answers when the simulation ends. */
const START_TIMEOUT_MS = 295_000;

@Resolver(() => Run)
export default class RunResolver {
  @Query(() => [Run], { description: "Yours, unless asked, newest first" })
  async runs(
    @Ctx() context: RequestContext,
    @Args(() => ListArgs) args: ListArgs,
    @Arg("scenarioId", () => ID, { nullable: true }) scenarioId?: string,
    @Arg("algorithmId", () => ID, { nullable: true }) algorithmId?: string
  ): Promise<Run[]> {
    const user = await requireUser(context);
    const records = await listOf<RunRecord>(user, Shareable.run, args, {
      scenario_uuid: scenarioId ?? undefined,
      algorithm_uuid: algorithmId ?? undefined,
    });
    return records.map(toRun);
  }

  @Query(() => Run)
  async run(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) runId: string
  ): Promise<Run> {
    return toRun(await this.find(context, runId));
  }

  @FieldResolver(() => String, {
    nullable: true,
    description: "Short-lived link to the step-by-step trace (gzipped JSON)",
  })
  async traceUrl(@Root() run: Run): Promise<string | null> {
    return this.resultLink(run, run.tracePath);
  }

  @FieldResolver(() => String, {
    nullable: true,
    description: "Short-lived link to the raw EdgeSimPy metrics (gzipped JSON)",
  })
  async metricsUrl(@Root() run: Run): Promise<string | null> {
    return this.resultLink(run, run.metricsPath);
  }

  @Mutation(() => Run, { description: "Registers a run. Then start it." })
  async createRun(
    @Ctx() context: RequestContext,
    @Arg("input", () => RunInput) input: RunInput
  ): Promise<Run> {
    const user = await requireConfirmedUser(context);
    const scenario = await this.scenarioOf(user, input.scenarioId);
    if (scenario.status !== "ready") {
      throw new UserInputError("This scenario's file was not uploaded yet.");
    }
    return toRun(
      await orchestrator<RunRecord>(user, "POST", "/runs", {
        data: {
          scenario_uuid: input.scenarioId,
          ...(await this.algorithmOf(user, input)),
          max_steps: input.maxSteps,
          seed: input.seed,
          stop_when_placed: input.stopWhenPlaced,
        },
      })
    );
  }

  @Mutation(() => Run, {
    description:
      "Starts a run. It may only answer when the run ends, so follow it with `run`.",
  })
  async startRun(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) runId: string
  ): Promise<Run> {
    const user = await requireConfirmedUser(context);
    const record = await this.find(context, runId);
    if (!record.mine) {
      throw new ApolloError("Only its owner can start it.", "NOT_FOUND");
    }
    const scenario = await this.scenarioOf(user, record.scenario_uuid);
    const audience = "services" as const;
    const [inputUrl, traceUrl, metricsUrl] = await Promise.all([
      storage.createLink("get", scenario.file_path, { audience, fresh: true }),
      storage.createLink("put", record.trace_path, { audience }),
      storage.createLink("put", record.metrics_path, { audience }),
    ]);
    return toRun(
      await orchestrator<RunRecord>(
        user,
        "POST",
        `/runs/${record.uuid}/start`,
        {
          timeout: START_TIMEOUT_MS,
          data: {
            input_url: inputUrl,
            trace_upload_url: traceUrl,
            metrics_upload_url: metricsUrl,
          },
        }
      )
    );
  }

  @Mutation(() => Boolean)
  async deleteRun(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) runId: string
  ): Promise<boolean> {
    const user = await requireUserToChange(context);
    const record = await this.find(context, runId);
    await orchestrator(user, "DELETE", `/runs/${record.uuid}`);
    await storage
      .remove([record.trace_path, record.metrics_path])
      .catch((error) => {
        console.error(`Files of run ${record.uuid} were left behind:`, error);
      });
    return true;
  }

  /** Someone's, by its UUID, or one that comes with the system. */
  private async algorithmOf(user: Owner, input: RunInput) {
    if (isUuid(input.algorithm)) {
      return {
        algorithm_uuid: input.algorithm,
        algorithm_version: input.algorithmVersion ?? null,
      };
    }
    const example = await findExample(user, input.algorithm);
    if (!example) {
      throw new ApolloError("This algorithm doesn't exist.", "NOT_FOUND");
    }
    const version = input.algorithmVersion ?? example.latest_version;
    // The simulator has the code of some. The others run like the ones of people, and
    // so do the versions that an admin wrote
    return version === example.standard_version && !example.source_url
      ? { algorithm: example.standard, algorithm_version: version }
      : { algorithm_uuid: example.uuid, algorithm_version: version };
  }

  private async find(context: RequestContext, runId: string) {
    const user = await requireUser(context);
    return orchestrator<RunRecord>(user, "GET", `/runs/${idIn(runId)}`);
  }

  private scenarioOf(owner: Owner, scenarioId: string) {
    return orchestrator<ScenarioRecord>(
      owner,
      "GET",
      `/scenarios/${idIn(scenarioId)}`
    );
  }

  private async resultLink(run: Run, path: string): Promise<string | null> {
    if (run.status !== RunStatus.succeeded) return null;
    return storage.createLink("get", path, { audience: "app" });
  }
}

function toRun(record: RunRecord): Run {
  return Object.assign(new Run(), {
    ...toShared(record),
    id: record.uuid,
    scenarioId: record.scenario_uuid,
    scenarioName: record.scenario_name,
    algorithm: record.algorithm,
    algorithmId: record.algorithm_uuid ?? record.algorithm,
    algorithmName: record.algorithm_name,
    algorithmVersion: record.algorithm_version,
    maxSteps: record.max_steps,
    seed: record.seed,
    stopWhenPlaced: record.stop_when_placed,
    status: record.status as RunStatus,
    error: record.error,
    summary: record.summary as Run["summary"],
    createdAt: utc(record.created_at),
    startedAt: record.started_at ? utc(record.started_at) : null,
    finishedAt: record.finished_at ? utc(record.finished_at) : null,
    tracePath: record.trace_path,
    metricsPath: record.metrics_path,
  });
}
