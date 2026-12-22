import {
  Arg,
  Ctx,
  FieldResolver,
  Float,
  ID,
  Int,
  Mutation,
  Query,
  Resolver,
  Root,
} from "type-graphql";
import {
  RequestContext,
  requireUser,
} from "../../../services/authentication/session.service";
import {
  ScenarioRecord,
  orchestrator,
} from "../../../services/simulation/orchestrator.service";
import storage from "../../../services/storage";
import {
  ItemCountInput,
  Scenario,
  ScenarioInput,
  ScenarioUpload,
} from "./types/scenario.types";

export const MAX_SCENARIO_BYTES = 50 * 1024 * 1024;

@Resolver(() => Scenario)
export default class ScenarioResolver {
  @Query(() => [Scenario], { description: "Your scenarios, newest first" })
  async scenarios(
    @Ctx() context: RequestContext,
    @Arg("limit", () => Int, { defaultValue: 50 }) limit: number,
    @Arg("offset", () => Int, { defaultValue: 0 }) offset: number
  ): Promise<Scenario[]> {
    const { id } = await requireUser(context);
    const records = await orchestrator<ScenarioRecord[]>(
      id,
      "GET",
      "/scenarios",
      { params: { limit, offset } }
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
    const { id } = await requireUser(context);
    const record = await orchestrator<ScenarioRecord>(
      id,
      "POST",
      "/scenarios",
      { data: { name: input.name, description: input.description } }
    );
    return this.uploadFor(toScenario(record));
  }

  @Mutation(() => ScenarioUpload, {
    description: "Gives a link to replace the file of a scenario",
  })
  async replaceScenarioFile(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) scenarioId: string
  ): Promise<ScenarioUpload> {
    return this.uploadFor(await this.find(context, scenarioId));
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
    const { id } = await requireUser(context);
    const scenario = await this.find(context, scenarioId);
    await orchestrator(id, "DELETE", `/scenarios/${scenario.id}`);
    await storage.remove([scenario.filePath]).catch((error) => {
      console.error(`File ${scenario.filePath} was left behind:`, error);
    });
    return true;
  }

  private async find(context: RequestContext, scenarioId: string) {
    const { id } = await requireUser(context);
    return toScenario(
      await orchestrator<ScenarioRecord>(
        id,
        "GET",
        `/scenarios/${encodeURIComponent(scenarioId)}`
      )
    );
  }

  private async change(
    context: RequestContext,
    scenarioId: string,
    data: Record<string, unknown>
  ) {
    const { id } = await requireUser(context);
    return toScenario(
      await orchestrator<ScenarioRecord>(
        id,
        "PATCH",
        `/scenarios/${encodeURIComponent(scenarioId)}`,
        { data }
      )
    );
  }

  private async uploadFor(scenario: Scenario): Promise<ScenarioUpload> {
    const uploadUrl = await storage.createLink("put", scenario.filePath, {
      audience: "app",
      maxBytes: MAX_SCENARIO_BYTES,
    });
    return { scenario, uploadUrl };
  }
}

export function toScenario(record: ScenarioRecord): Scenario {
  return Object.assign(new Scenario(), {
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
