export type Point = [number, number];

export interface Reference {
  class: string;
  id: number;
}

/** One item of an EdgeSimPy input file. Extra fields are kept as they are. */
export interface Item {
  attributes: Record<string, any> & { id: number };
  relationships: Record<string, any>;
}

/** An EdgeSimPy input file: items grouped by class name. */
export type Scenario = Record<string, Item[]>;

export const ACCESS_PATTERN = "CircularDurationAndIntervalAccessPattern";
export const RANDOM_ACCESS_PATTERN = "RandomDurationAndIntervalAccessPattern";

export const ref = (className: string, id: number): Reference => ({
  class: className,
  id,
});

export const itemsOf = (scenario: Scenario, type: string): Item[] =>
  scenario[type] ?? [];

export const findItem = (
  scenario: Scenario,
  type: string,
  id: number | undefined | null
): Item | undefined =>
  itemsOf(scenario, type).find((item) => item.attributes.id === id);

export const samePoint = (a?: Point | null, b?: Point | null): boolean =>
  !!a && !!b && a[0] === b[0] && a[1] === b[1];

export const isReference = (value: any): value is Reference =>
  !!value &&
  typeof value === "object" &&
  typeof value.class === "string" &&
  typeof value.id === "number";

export const countItems = (scenario: Scenario) =>
  Object.entries(scenario)
    .filter(([, items]) => Array.isArray(items))
    .map(([type, items]) => ({ type, count: items.length }));
