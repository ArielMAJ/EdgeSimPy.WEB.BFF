import type { Run, RunSummary } from "../graphql/resolvers/Run/types/run.types";
import { round } from "./tools/shared";

type Measure = (summary: RunSummary) => number | null;

const share = (part: number, all: number) => (all ? part / all : null);

/** The same measures of the page of the app that compares simulations. */
export const MEASURES: Record<
  string,
  { read: Measure; better: "high" | "low" | null; about: string }
> = {
  on_time: {
    read: (s) => share(s.answeredRequests - s.lateRequests, s.requests),
    better: "high",
    about:
      "Share of all requests answered within the delay that the user accepts, 0 to 1",
  },
  late: {
    read: (s) => share(s.lateRequests, s.requests),
    better: "low",
    about: "Share of requests answered after it",
  },
  waiting: {
    read: (s) => share(s.waitingRequests, s.requests),
    better: "low",
    about: "Share of requests with no answer, as the service was not ready",
  },
  average_delay_ms: {
    read: (s) => s.averageDelay,
    better: "low",
    about: "Of the answered requests",
  },
  services_placed: {
    read: (s) => share(s.placedServices, s.services),
    better: "high",
    about: "Share of the services in a server at the end, 0 to 1",
  },
  moves: {
    read: (s) => s.moves,
    better: null,
    about:
      "Services that went from one server to another. Each move takes them out for a while",
  },
  average_power_w: {
    read: (s) => s.averagePower,
    better: "low",
    about: "Of all the servers and the network, in watts",
  },
};

interface Statistic {
  mean: number;
  /** Only with more than one simulation */
  sd?: number;
  min?: number;
  max?: number;
}

export function statisticOf(values: number[]): Statistic | null {
  if (!values.length) return null;
  const mean = values.reduce((sum, one) => sum + one, 0) / values.length;
  if (values.length === 1) return { mean: round(mean) };
  const variance =
    values.reduce((sum, one) => sum + (one - mean) ** 2, 0) /
    (values.length - 1);
  return {
    mean: round(mean),
    sd: round(Math.sqrt(variance)),
    min: round(Math.min(...values)),
    max: round(Math.max(...values)),
  };
}

const groupBy = <T>(items: T[], keyOf: (item: T) => string): T[][] => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
};

export const nameOf = (run: Run): string => run.algorithmName ?? run.algorithm;

const measure = (runs: Run[]) =>
  Object.fromEntries(
    Object.entries(MEASURES).flatMap(([name, { read }]) => {
      const values = runs
        .map(({ summary }) => read(summary!))
        .filter((value): value is number => value !== null);
      const statistic = statisticOf(values);
      return statistic ? [[name, statistic]] : [];
    })
  ) as Record<string, Statistic>;

/** Two means this close are the same for who reads them */
const isTie = (one: number, other: number) =>
  Math.abs(one - other) <=
  Math.max(Math.abs(one), Math.abs(other), 1e-9) * 1e-3;

/**
 * Compares algorithms in the same city, with the same number of steps, as the rest would
 * change the results too. Then counts in how many cities each one was the best.
 */
export function compare(runs: Run[]) {
  const best = new Map<string, Record<string, number>>();
  const groups = groupBy(runs, (run) =>
    [run.scenarioId, run.maxSteps, run.stopWhenPlaced].join()
  ).map((inGroup) => {
    const [{ scenarioId, scenarioName, maxSteps, stopWhenPlaced }] = inGroup;
    const results = groupBy(
      inGroup,
      (run) => `${run.algorithmId} ${run.algorithmVersion}`
    ).map((same) => ({
      algorithm: nameOf(same[0]),
      algorithm_id: same[0].algorithmId,
      version: same[0].algorithmVersion,
      simulations: same.length,
      seeds: [...new Set(same.map(({ seed }) => seed))],
      ...measure(same),
    }));
    const winners: Record<string, string[]> = {};
    if (results.length > 1) {
      for (const [name, { better }] of Object.entries(MEASURES)) {
        if (!better) continue;
        const known = results.filter((one) => name in one) as any[];
        if (known.length < 2) continue;
        const means = known.map((one) => one[name].mean as number);
        const top = better === "high" ? Math.max(...means) : Math.min(...means);
        const first = known.filter((_, index) => isTie(means[index], top));
        // When all are the same, nobody is the best
        if (first.length === known.length) continue;
        winners[name] = first.map(
          ({ algorithm, version }) => `${algorithm} v${version}`
        );
        for (const winner of winners[name]) {
          const wins = best.get(winner) ?? {};
          wins[name] = (wins[name] ?? 0) + 1;
          best.set(winner, wins);
        }
      }
    }
    return {
      scenario: scenarioName,
      scenario_id: scenarioId,
      steps: maxSteps,
      ...(stopWhenPlaced && { stops_when_all_are_placed: true }),
      results,
      best: winners,
    };
  });
  return {
    measures: Object.fromEntries(
      Object.entries(MEASURES).map(([name, { about, better }]) => [
        name,
        better
          ? `${about}. ${better === "high" ? "Higher" : "Lower"} is better`
          : about,
      ])
    ),
    groups,
    ...(groups.length > 1 && { times_best: Object.fromEntries(best) }),
    notes: notesOf(groups),
  };
}

/** By the name, "Thea (instant)", so that copies count too. Ignis comes with its id. */
const isInstant = (name: string): boolean =>
  /(\(instant\)|_instant)$/.test(name);

/** What makes a comparison weaker than it looks. */
function notesOf(
  groups: {
    scenario: string;
    results: { simulations: number; algorithm: string }[];
  }[]
): string[] {
  const notes: string[] = [];
  if (
    groups.some(
      ({ results }) =>
        new Set(results.map(({ algorithm }) => isInstant(algorithm))).size > 1
    )
  ) {
    notes.push(
      "Some algorithms are instant: their services start without being downloaded, which the others include. Compare instant ones only with each other."
    );
  }
  if (groups.some(({ results }) => results.length < 2)) {
    notes.push(
      "In some groups there is only one algorithm, so there is nothing to compare it with."
    );
  }
  if (
    groups.some(({ results }) =>
      results.some(({ simulations }) => simulations < 3)
    )
  ) {
    notes.push(
      "Fewer than 3 simulations of each algorithm in a city say little about chance: other seeds or other cities make it stronger."
    );
  }
  if (
    groups.some(
      ({ results }) =>
        new Set(results.map(({ simulations }) => simulations)).size > 1
    )
  ) {
    notes.push(
      "Some algorithms have more simulations than others in the same city."
    );
  }
  return notes;
}
