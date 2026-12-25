import { Arg, Ctx, ID, Int, Mutation, Query, Resolver } from "type-graphql";
import config from "../../../config";
import {
  RequestContext,
  requireAdmin,
} from "../../../services/authentication/session.service";
import { idIn } from "../../../services/simulation/ids";
import { orchestrator } from "../../../services/simulation/orchestrator.service";
import { utc } from "../Scenario/scenario.resolver";
import {
  CreditChange,
  CreditRecord,
  toCreditChange,
} from "../Usage/usage.resolver";
import {
  Grant,
  GrantInput,
  Limits,
  LimitsInUse,
  Person,
  SystemOwner,
} from "./admin.types";

const PEOPLE_AT_ONCE = 50;

interface LimitsRecord {
  max_accounts: number;
  max_scenarios: number;
  max_algorithms: number | null;
  max_saved_runs: number;
  max_runs_at_once: number;
  max_runs_per_day_overall: number;
}

interface LimitsInUseRecord {
  limits: LimitsRecord;
  defaults: LimitsRecord;
  accounts: number;
  runs_today: number;
  changed_at: string | null;
  starting_credits: number;
  default_starting_credits: number;
}

interface PersonRecord {
  id: number;
  name: string;
  email: string;
  credits: number;
  scenarios: number;
  saved_runs: number;
  runs_started: number;
  joined_at: string;
}

interface GrantRecord {
  id: number;
  email: string;
  max_scenarios: number | null;
  max_algorithms: number | null;
  max_saved_runs: number | null;
  max_runs_at_once: number | null;
}

@Resolver()
export default class AdminResolver {
  @Query(() => SystemOwner)
  systemOwner(): SystemOwner {
    return {
      name: config.OWNER_CONTACT,
      email: config.OWNER_EMAIL ?? null,
      donationUrl: config.DONATION_URL ?? null,
    };
  }

  @Query(() => LimitsInUse, { description: "Only for admins" })
  async limits(@Ctx() context: RequestContext): Promise<LimitsInUse> {
    const admin = await requireAdmin(context);
    return toLimitsInUse(
      await orchestrator<LimitsInUseRecord>(admin, "GET", "/limits"),
    );
  }

  @Mutation(() => LimitsInUse, {
    description: "Only for admins. Applies at once, and deletes nothing.",
  })
  async changeLimits(
    @Ctx() context: RequestContext,
    @Arg("limits", () => Limits) limits: Limits,
  ): Promise<LimitsInUse> {
    const admin = await requireAdmin(context);
    const values: LimitsRecord = {
      max_accounts: limits.maxAccounts,
      max_scenarios: limits.maxScenarios,
      max_algorithms: limits.maxAlgorithms ?? null,
      max_saved_runs: limits.maxSavedRuns,
      max_runs_at_once: limits.maxRunsAtOnce,
      max_runs_per_day_overall: limits.maxRunsPerDayOverall,
    };
    return toLimitsInUse(
      await orchestrator<LimitsInUseRecord>(admin, "PUT", "/limits", {
        data: { limits: values, starting_credits: limits.startingCredits },
      }),
    );
  }

  @Query(() => [Person], {
    description: "Only for admins. By part of the name or email, or by number",
  })
  async people(
    @Ctx() context: RequestContext,
    @Arg("search", { defaultValue: "" }) search: string,
    @Arg("offset", () => Int, { defaultValue: 0 }) offset: number,
  ): Promise<Person[]> {
    const admin = await requireAdmin(context);
    const records = await orchestrator<PersonRecord[]>(
      admin,
      "GET",
      "/people",
      { params: { search, offset, limit: PEOPLE_AT_ONCE } },
    );
    return records.map((record) => ({
      id: record.id,
      name: record.name,
      email: record.email,
      credits: record.credits,
      scenarios: record.scenarios,
      savedRuns: record.saved_runs,
      runsStarted: record.runs_started,
      joinedAt: utc(record.joined_at),
    }));
  }

  @Mutation(() => Int, {
    description:
      "Only for admins. A negative amount takes credits back. Returns what the person has.",
  })
  async giveCredits(
    @Ctx() context: RequestContext,
    @Arg("personId", () => ID) personId: string,
    @Arg("amount", () => Int) amount: number,
  ): Promise<number> {
    const admin = await requireAdmin(context);
    const { credits } = await orchestrator<{ credits: number }>(
      admin,
      "POST",
      `/people/${idIn(personId)}/credits`,
      { data: { amount } },
    );
    return credits;
  }

  @Query(() => [CreditChange], { description: "Only for admins" })
  async creditHistoryOf(
    @Ctx() context: RequestContext,
    @Arg("personId", () => ID) personId: string,
  ): Promise<CreditChange[]> {
    const admin = await requireAdmin(context);
    const records = await orchestrator<CreditRecord[]>(
      admin,
      "GET",
      `/people/${idIn(personId)}/credits`,
    );
    return records.map(toCreditChange);
  }

  @Query(() => [Grant], { description: "Only for admins" })
  async grants(@Ctx() context: RequestContext): Promise<Grant[]> {
    const admin = await requireAdmin(context);
    const records = await orchestrator<GrantRecord[]>(admin, "GET", "/grants");
    return records.map(toGrant);
  }

  @Mutation(() => Grant, {
    description: "Only for admins. Replaces what the person had before.",
  })
  async saveGrant(
    @Ctx() context: RequestContext,
    @Arg("grant", () => GrantInput) grant: GrantInput,
  ): Promise<Grant> {
    const admin = await requireAdmin(context);
    const data = {
      email: grant.email,
      max_scenarios: grant.maxScenarios ?? null,
      max_algorithms: grant.maxAlgorithms ?? null,
      max_saved_runs: grant.maxSavedRuns ?? null,
      max_runs_at_once: grant.maxRunsAtOnce ?? null,
    };
    return toGrant(
      await orchestrator<GrantRecord>(admin, "POST", "/grants", { data }),
    );
  }

  @Mutation(() => Boolean, {
    description: "Only for admins. The person keeps the account.",
  })
  async deleteGrant(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string,
  ): Promise<boolean> {
    const admin = await requireAdmin(context);
    await orchestrator(admin, "DELETE", `/grants/${idIn(id)}`);
    return true;
  }
}

const toLimits = (record: LimitsRecord, startingCredits: number): Limits => ({
  startingCredits,
  maxAccounts: record.max_accounts,
  maxScenarios: record.max_scenarios,
  maxAlgorithms: record.max_algorithms,
  maxSavedRuns: record.max_saved_runs,
  maxRunsAtOnce: record.max_runs_at_once,
  maxRunsPerDayOverall: record.max_runs_per_day_overall,
});

const toLimitsInUse = (record: LimitsInUseRecord): LimitsInUse => ({
  limits: toLimits(record.limits, record.starting_credits),
  defaults: toLimits(record.defaults, record.default_starting_credits),
  accounts: record.accounts,
  runsToday: record.runs_today,
  changedAt: record.changed_at ? utc(record.changed_at) : null,
});

const toGrant = (record: GrantRecord): Grant => ({
  id: record.id,
  email: record.email,
  maxScenarios: record.max_scenarios,
  maxAlgorithms: record.max_algorithms,
  maxSavedRuns: record.max_saved_runs,
  maxRunsAtOnce: record.max_runs_at_once,
});
