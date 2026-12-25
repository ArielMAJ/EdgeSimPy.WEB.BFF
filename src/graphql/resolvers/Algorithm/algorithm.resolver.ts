import { UserInputError, notFound } from "../../../errors";
import {
  Arg,
  Args,
  Ctx,
  ID,
  Int,
  Mutation,
  Query,
  Resolver,
} from "type-graphql";
import {
  RequestContext,
  requireUser,
  requireUserToChange,
} from "../../../services/authentication/session.service";
import { consume } from "../../../services/protection/rate-limits";
import {
  findExample,
  getExamples,
  isUuid,
} from "../../../services/simulation/examples.service";
import { orchestrator } from "../../../services/simulation/orchestrator.service";
import { utc } from "../Scenario/scenario.resolver";
import { listOf } from "../Sharing/sharing.resolver";
import {
  ListArgs,
  Shareable,
  Visibility,
  toShared,
} from "../Sharing/sharing.types";
import {
  Algorithm,
  AlgorithmCode,
  AlgorithmInput,
  AlgorithmRecord,
  AlgorithmVersion,
  CodeProblem,
  ExampleRecord,
  NewAlgorithmInput,
  ProblemRecord,
  VersionInput,
  VersionRecord,
} from "./algorithm.types";

const MAX_CODE_LENGTH = 100_000;

@Resolver(() => Algorithm)
export default class AlgorithmResolver {
  @Query(() => [Algorithm], {
    description: "The ones that come with the system, as examples",
  })
  async algorithms(@Ctx() context: RequestContext): Promise<Algorithm[]> {
    return (await getExamples(await requireUser(context))).map(fromExample);
  }

  @Query(() => [Algorithm], { description: "The ones of people, newest first" })
  async savedAlgorithms(
    @Ctx() context: RequestContext,
    @Args(() => ListArgs) args: ListArgs
  ): Promise<Algorithm[]> {
    const user = await requireUser(context);
    const records = await listOf<AlgorithmRecord>(
      user,
      Shareable.algorithm,
      args
    );
    return records.map(toAlgorithm);
  }

  @Query(() => Algorithm)
  async algorithm(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<Algorithm> {
    const user = await requireUser(context);
    const example = await findExample(user, id);
    if (example) return fromExample(example);
    return toAlgorithm(
      await orchestrator<AlgorithmRecord>(user, "GET", addressOf(id))
    );
  }

  @Query(() => [AlgorithmVersion], { description: "The newest first" })
  async algorithmVersions(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<AlgorithmVersion[]> {
    const user = await requireUser(context);
    const example = await findExample(user, id);
    if (example) return [codeOfExample(example)];
    const records = await orchestrator<VersionRecord[]>(
      user,
      "GET",
      `${addressOf(id)}/versions`
    );
    return records.map(toVersion);
  }

  @Query(() => AlgorithmCode)
  async algorithmCode(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string,
    @Arg("version", () => Int) version: number
  ): Promise<AlgorithmCode> {
    const user = await requireUser(context);
    const example = await findExample(user, id);
    if (example) {
      if (example.version === version) return codeOfExample(example);
      throw notFound();
    }
    const record = await orchestrator<VersionRecord & { code: string }>(
      user,
      "GET",
      `${addressOf(id)}/versions/${version}`
    );
    return { ...toVersion(record), code: record.code };
  }

  @Query(() => [CodeProblem], {
    description:
      "What would stop this code from running. It is not saved or run",
  })
  async checkAlgorithm(
    @Ctx() context: RequestContext,
    @Arg("code") code: string
  ): Promise<CodeProblem[]> {
    const user = await requireUser(context);
    await consume("check", String(user.id));
    requireShortCode(code);
    const problems = await orchestrator<ProblemRecord[]>(
      user,
      "POST",
      "/algorithms/check",
      { data: { code } }
    );
    return problems.map(({ end_line, end_column, ...problem }) => ({
      ...problem,
      endLine: end_line,
      endColumn: end_column,
    }));
  }

  @Mutation(() => Algorithm, { description: "Private, until you share it" })
  async createAlgorithm(
    @Ctx() context: RequestContext,
    @Arg("input", () => NewAlgorithmInput) input: NewAlgorithmInput
  ): Promise<Algorithm> {
    const user = await requireUserToChange(context);
    requireShortCode(input.code);
    return toAlgorithm(
      await orchestrator<AlgorithmRecord>(user, "POST", "/algorithms", {
        data: {
          name: input.name.trim(),
          description: input.description.trim(),
          code: input.code,
          note: input.note.trim(),
          based_on: input.basedOn ?? null,
        },
      })
    );
  }

  @Mutation(() => Algorithm, {
    description:
      "Saves the code as a new version. The others stay as they were",
  })
  async saveAlgorithmVersion(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string,
    @Arg("input", () => VersionInput) input: VersionInput
  ): Promise<Algorithm> {
    const user = await requireUserToChange(context);
    requireShortCode(input.code);
    return toAlgorithm(
      await orchestrator<AlgorithmRecord>(
        user,
        "POST",
        `${addressOf(id)}/versions`,
        {
          data: {
            code: input.code,
            note: input.note.trim(),
            based_on_version: input.basedOnVersion,
          },
        }
      )
    );
  }

  @Mutation(() => Algorithm)
  async updateAlgorithm(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string,
    @Arg("input", () => AlgorithmInput) input: AlgorithmInput
  ): Promise<Algorithm> {
    const user = await requireUserToChange(context);
    return toAlgorithm(
      await orchestrator<AlgorithmRecord>(user, "PATCH", addressOf(id), {
        data: {
          name: input.name.trim(),
          description: input.description.trim(),
        },
      })
    );
  }

  @Mutation(() => Boolean, {
    description: "With all its versions. The runs that used it are kept",
  })
  async deleteAlgorithm(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<boolean> {
    const user = await requireUserToChange(context);
    await orchestrator(user, "DELETE", addressOf(id));
    return true;
  }
}

export function addressOf(id: string): string {
  if (!isUuid(id)) throw notFound();
  return `/algorithms/${id}`;
}

function requireShortCode(code: string): void {
  if (code.length > MAX_CODE_LENGTH) {
    throw new UserInputError(
      `The code can have up to ${MAX_CODE_LENGTH} characters.`
    );
  }
}

const toAlgorithm = (record: AlgorithmRecord): Algorithm => ({
  ...toShared(record),
  id: record.uuid,
  name: record.name,
  description: record.description,
  isExample: false,
  latestVersion: record.latest_version,
  basedOn: record.based_on,
  paper: record.paper ?? null,
  isWaiting: record.waiting ?? false,
  createdAt: utc(record.created_at),
  updatedAt: utc(record.updated_at),
});

const fromExample = (example: ExampleRecord): Algorithm => ({
  id: example.id,
  name: example.name,
  description: example.description,
  isExample: true,
  latestVersion: example.version,
  basedOn: null,
  paper: example.paper ?? null,
  isWaiting: false,
  createdAt: null,
  updatedAt: null,
  mine: false,
  ownerName: "",
  ownerEmail: null,
  visibility: Visibility.public,
});

const codeOfExample = ({ version, code }: ExampleRecord): AlgorithmCode => ({
  number: version,
  note: "",
  createdAt: null,
  code,
});

const toVersion = (record: VersionRecord): AlgorithmVersion => ({
  number: record.number,
  note: record.note,
  createdAt: utc(record.created_at),
});
