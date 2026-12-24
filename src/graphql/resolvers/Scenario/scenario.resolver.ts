import { ApolloError } from "../../../errors";
import {
  Arg,
  Args,
  Ctx,
  FieldResolver,
  Float,
  ID,
  Mutation,
  Query,
  Resolver,
  Root,
} from "type-graphql";
import {
  RequestContext,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { idIn } from "../../../services/simulation/ids";
import {
  Owner,
  ScenarioRecord,
  orchestrator,
} from "../../../services/simulation/orchestrator.service";
import storage from "../../../services/storage";
import { listOf } from "../Sharing/sharing.resolver";
import { ListArgs, Shareable, toShared } from "../Sharing/sharing.types";
import {
  ItemCountInput,
  Scenario,
  ScenarioInput,
  ScenarioUpload,
} from "./types/scenario.types";

const MEGABYTE = 1024 * 1024;
/** A scenario with 200 users that walk has about 3 MB */
const MAX_SCENARIO_BYTES = 10 * MEGABYTE;
const MAX_ADMIN_SCENARIO_BYTES = 50 * MEGABYTE;
/** Short, as it still works after the scenario is deleted */
const UPLOAD_LINK_LIFETIME_MS = 10 * 60 * 1000;

@Resolver(() => Scenario)
export default class ScenarioResolver {
  @Query(() => [Scenario], { description: "Yours, unless asked, newest first" })
  async scenarios(
    @Ctx() context: RequestContext,
    @Args(() => ListArgs) args: ListArgs
  ): Promise<Scenario[]> {
    const user = await requireUser(context);
    const records = await listOf<ScenarioRecord>(
      user,
      Shareable.scenario,
      args
    );
    return records.map(toScenario);
  }

  @Query(() => Scenario)
  async scenario(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string
  ): Promise<Scenario> {
    return this.find(context, scenarioId);
  }

  @FieldResolver(() => String, {
    nullable: true,
    description: "Short-lived link to download the scenario file",
  })
  async downloadUrl(@Root() scenario: Scenario): Promise<string | null> {
    if (!scenario.ready) return null;
    return storage.createLink("get", scenario.filePath, {
      audience: "app",
      fresh: true,
    });
  }

  @Mutation(() => ScenarioUpload, {
    description: "Registers a scenario. Then upload its file and complete it.",
  })
  async createScenario(
    @Ctx() context: RequestContext,
    @Arg("input", () => ScenarioInput) input: ScenarioInput
  ): Promise<ScenarioUpload> {
    const user = await requireUserToChange(context);
    const record = await orchestrator<ScenarioRecord>(
      user,
      "POST",
      "/scenarios",
      { data: { name: input.name, description: input.description } }
    );
    return this.uploadFor(user, toScenario(record));
  }

  @Mutation(() => ScenarioUpload, {
    description: "Gives a link to replace the file of a scenario",
  })
  async replaceScenarioFile(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string
  ): Promise<ScenarioUpload> {
    const user = await requireUserToChange(context);
    const scenario = await this.find(context, scenarioId);
    // Others may see it, but this link would let them replace its file
    if (!scenario.mine) {
      throw new ApolloError("Only its owner can change it.", "NOT_FOUND");
    }
    return this.uploadFor(user, scenario);
  }

  @Mutation(() => Scenario, { description: "Call after uploading the file" })
  async completeScenario(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string,
    @Arg("sizeBytes", () => Float) sizeBytes: number,
    @Arg("counts", () => [ItemCountInput]) counts: ItemCountInput[]
  ): Promise<Scenario> {
    return this.change(context, scenarioId, {
      status: "ready",
      size_bytes: sizeBytes,
      counts: Object.fromEntries(counts.map((c) => [c.type, c.count])),
    });
  }

  @Mutation(() => Scenario)
  async updateScenario(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string,
    @Arg("input", () => ScenarioInput) input: ScenarioInput
  ): Promise<Scenario> {
    return this.change(context, scenarioId, {
      name: input.name,
      description: input.description,
    });
  }

  @Mutation(() => Boolean, { description: "Its past runs are kept" })
  async deleteScenario(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string
  ): Promise<boolean> {
    const user = await requireUserToChange(context);
    const scenario = await this.find(context, scenarioId);
    await orchestrator(user, "DELETE", `/scenarios/${scenario.id}`);
    await storage.remove([scenario.filePath]).catch((error) => {
      console.error(`File ${scenario.filePath} was left behind:`, error);
    });
    return true;
  }

  private async find(context: RequestContext, scenarioId: string) {
    const user = await requireUser(context);
    return toScenario(
      await orchestrator<ScenarioRecord>(
        user,
        "GET",
        `/scenarios/${idIn(scenarioId)}`
      )
    );
  }

  private async change(
    context: RequestContext,
    scenarioId: string,
    data: Record<string, unknown>
  ) {
    const user = await requireUserToChange(context);
    return toScenario(
      await orchestrator<ScenarioRecord>(
        user,
        "PATCH",
        `/scenarios/${idIn(scenarioId)}`,
        { data }
      )
    );
  }

  private async uploadFor(
    user: Owner,
    scenario: Scenario
  ): Promise<ScenarioUpload> {
    const uploadUrl = await storage.createLink("put", scenario.filePath, {
      audience: "app",
      maxBytes: user.isAdmin ? MAX_ADMIN_SCENARIO_BYTES : MAX_SCENARIO_BYTES,
      lifetimeMs: UPLOAD_LINK_LIFETIME_MS,
    });
    return { scenario, uploadUrl };
  }
}

export function toScenario(record: ScenarioRecord): Scenario {
  return Object.assign(new Scenario(), {
    ...toShared(record),
    id: record.uuid,
    name: record.name,
    description: record.description,
    ready: record.status === "ready",
    sizeBytes: record.size_bytes,
    counts: Object.entries(record.counts).map(([type, count]) => ({
      type,
      count,
    })),
    createdAt: utc(record.created_at),
    updatedAt: utc(record.updated_at),
    filePath: record.file_path,
  });
}

/** The services store UTC dates without saying so. */
export function utc(date: string): Date {
  return new Date(/(Z|[+-]\d\d:\d\d)$/.test(date) ? date : `${date}Z`);
}
