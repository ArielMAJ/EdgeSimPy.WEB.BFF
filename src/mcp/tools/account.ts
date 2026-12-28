import { z } from "zod";
import AlgorithmResolver from "../../graphql/resolvers/Algorithm/algorithm.resolver";
import RunResolver from "../../graphql/resolvers/Run/run.resolver";
import ScenarioResolver from "../../graphql/resolvers/Scenario/scenario.resolver";
import SharingResolver from "../../graphql/resolvers/Sharing/sharing.resolver";
import {
  Shareable,
  Visibility,
} from "../../graphql/resolvers/Sharing/sharing.types";
import UsageResolver from "../../graphql/resolvers/Usage/usage.resolver";
import type { ActingFor } from "../../services/authentication/connections.service";
import { howToGetMore } from "../../services/authentication/owner";
import type { RequestContext } from "../../services/authentication/session.service";
import { UserInputError } from "../../errors";
import {
  AddTool,
  confirmed,
  idOf,
  linkTo,
  notYet,
  requireMine,
} from "./shared";

const KINDS = {
  scenario: Shareable.scenario,
  algorithm: Shareable.algorithm,
  simulation: Shareable.run,
};
const kind = z.enum(["scenario", "algorithm", "simulation"]);

export function addAccountTools(
  add: AddTool,
  context: RequestContext,
  { user, canChange }: ActingFor
): void {
  const usage = new UsageResolver();
  const sharing = new SharingResolver();
  const readers = {
    scenario: (id: string) => new ScenarioResolver().scenario(context, id),
    algorithm: (id: string) => new AlgorithmResolver().algorithm(context, id),
    simulation: (id: string) => new RunResolver().run(context, id),
  };
  const find = async (kind: keyof typeof KINDS, id: string) => {
    const found = await readers[kind](id);
    requireMine(found);
    const name =
      "scenarioName" in found
        ? `${found.algorithmName ?? found.algorithm} in ${found.scenarioName}`
        : found.name;
    return { id: found.id, name };
  };

  add("get_account", {
    title: "Account and limits",
    kind: "looks",
    description:
      "Who the person is, the credits that are left, and what they use of their limits. " +
      "Each simulation uses one credit.",
    input: {},
    run: async () => {
      const { credits, ...used } = await usage.usage(context);
      return {
        name: user.name,
        connection: canChange ? "reads and changes" : "only reads",
        credits: credits ?? "unlimited",
        scenarios: used.scenarios,
        algorithms: used.algorithms,
        saved_simulations: used.savedRuns,
        simulations_at_once: used.runsAtOnce,
        ...(credits !== null && {
          to_get_more: howToGetMore("more credits or higher limits"),
        }),
        ...(!user.hasProvenEmail && {
          warning:
            "The person has to confirm their email in the app to run simulations.",
        }),
      };
    },
  });

  add("share", {
    title: "Share",
    kind: "changes",
    description:
      "Who can see something of the person: only the people in `emails`, or everyone when it " +
      "is public. It replaces who could see it before. People are told by email. Everyone " +
      "only finds an algorithm in the list after an admin approves it.",
    input: {
      kind,
      id: idOf("scenario, algorithm or simulation"),
      visibility: z.enum([Visibility.private, Visibility.public]),
      emails: z.array(z.string().max(255)).max(50).default([]),
      confirmed,
    },
    run: async ({ kind, id, visibility, emails, confirmed }) => {
      const { name } = await find(kind, id);
      const before = await sharing.sharing(context, KINDS[kind], id);
      const now = { visibility, emails };
      if (!confirmed) return notYet({ share: name, now: before, after: now });
      const saved = await sharing.share(context, KINDS[kind], id, now);
      return { done: true, ...saved, link: linkTo(KINDS[kind], id) };
    },
  });

  add("delete", {
    title: "Delete",
    kind: "removes",
    description:
      "Deletes things of the person for good. An algorithm goes with all its versions. " +
      "Simulations of a deleted scenario or algorithm are kept.",
    input: {
      kind,
      ids: z.array(z.string().min(1).max(64)).min(1).max(20),
      confirmed,
    },
    run: async ({ kind, ids, confirmed }) => {
      if (new Set(ids).size !== ids.length) {
        throw new UserInputError("The same id is there twice.");
      }
      const found = await Promise.all(ids.map((id) => find(kind, id)));
      if (!confirmed) return notYet({ delete_for_good: found });
      const removers = {
        scenario: (id: string) =>
          new ScenarioResolver().deleteScenario(context, id),
        algorithm: (id: string) =>
          new AlgorithmResolver().deleteAlgorithm(context, id),
        simulation: (id: string) => new RunResolver().deleteRun(context, id),
      };
      const deleted: typeof found = [];
      for (const one of found) {
        try {
          await removers[kind](one.id);
          deleted.push(one);
        } catch (error) {
          if (!deleted.length) throw error;
          return { done: false, deleted, problem: (error as Error).message };
        }
      }
      return { done: true, deleted };
    },
  });
}
