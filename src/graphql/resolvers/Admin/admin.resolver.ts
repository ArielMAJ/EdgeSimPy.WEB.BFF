import { Arg, Ctx, ID, Mutation, Query, Resolver } from "type-graphql";
import config from "../../../config";
import {
  RequestContext,
  requireAdmin,
} from "../../../services/authentication/session.service";
import { orchestrator } from "../../../services/simulation/orchestrator.service";
import { utc } from "../Scenario/scenario.resolver";
import {
  Grant,
  GrantInput,
  Limits,
  LimitsInUse,
  SystemOwner,
} from "./admin.types";

interface LimitsRecord {
  max_accounts: number;
  max_scenarios: number;
  max_saved_runs: number;
  max_runs_per_day: number;
  max_runs_at_once: number;
  max_runs_per_day_overall: number;
}

interface LimitsInUseRecord {
  limits: LimitsRecord;
  defaults: LimitsRecord;
  accounts: number;
  runs_today: number;
  changed_at: string | null;
}

interface GrantRecord {
  id: number;
  email: string;
  max_scenarios: number | null;
  max_saved_runs: number | null;
  max_runs_per_day: number | null;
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
      await orchestrator<LimitsInUseRecord>(admin, "GET", "/limits")
    );
  }

  @Mutation(() => LimitsInUse, {
    description: "Only for admins. Applies at once, and deletes nothing.",
  })
  async changeLimits(
    @Ctx() context: RequestContext,
    @Arg("limits", () => Limits) limits: Limits
  ): Promise<LimitsInUse> {
    const admin = await requireAdmin(context);
    const data: LimitsRecord = {
      max_accounts: limits.maxAccounts,
      max_scenarios: limits.maxScenarios,
      max_saved_runs: limits.maxSavedRuns,
      max_runs_per_day: limits.maxRunsPerDay,
      max_runs_at_once: limits.maxRunsAtOnce,
      max_runs_per_day_overall: limits.maxRunsPerDayOverall,
    };
    return toLimitsInUse(
      await orchestrator<LimitsInUseRecord>(admin, "PUT", "/limits", { data })
    );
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
    @Arg("grant", () => GrantInput) grant: GrantInput
  ): Promise<Grant> {
    const admin = await requireAdmin(context);
    const data = {
      email: grant.email,
      max_scenarios: grant.maxScenarios ?? null,
      max_saved_runs: grant.maxSavedRuns ?? null,
      max_runs_per_day: grant.maxRunsPerDay ?? null,
      max_runs_at_once: grant.maxRunsAtOnce ?? null,
    };
    return toGrant(
      await orchestrator<GrantRecord>(admin, "POST", "/grants", { data })
    );
  }

  @Mutation(() => Boolean, {
    description: "Only for admins. The person keeps the account.",
  })
  async deleteGrant(
    @Ctx() context: RequestContext,
    @Arg("id", () => ID) id: string
  ): Promise<boolean> {
    const admin = await requireAdmin(context);
    await orchestrator(admin, "DELETE", `/grants/${encodeURIComponent(id)}`);
    return true;
  }
}

const toLimits = (record: LimitsRecord): Limits => ({
  maxAccounts: record.max_accounts,
  maxScenarios: record.max_scenarios,
  maxSavedRuns: record.max_saved_runs,
  maxRunsPerDay: record.max_runs_per_day,
  maxRunsAtOnce: record.max_runs_at_once,
  maxRunsPerDayOverall: record.max_runs_per_day_overall,
});

const toLimitsInUse = (record: LimitsInUseRecord): LimitsInUse => ({
  limits: toLimits(record.limits),
  defaults: toLimits(record.defaults),
  accounts: record.accounts,
  runsToday: record.runs_today,
  changedAt: record.changed_at ? utc(record.changed_at) : null,
});

const toGrant = (record: GrantRecord): Grant => ({
  id: record.id,
  email: record.email,
  maxScenarios: record.max_scenarios,
  maxSavedRuns: record.max_saved_runs,
  maxRunsPerDay: record.max_runs_per_day,
  maxRunsAtOnce: record.max_runs_at_once,
});
