import words from "./words.json";

/**
 * The files of this folder are the ones of the app (`src/lib/scenario`), which draws the
 * cities in the phone or browser of the person. Here they only speak English, so this
 * takes the place of its translations. What changes in one has to change in the other.
 */
const t = (key: string, values: Record<string, unknown> = {}): string => {
  const read = (name: string) =>
    name
      .split(".")
      .reduce<any>((group, part) => group?.[part], words) as unknown;
  const plural = values.count === 1 ? "one" : "other";
  const text = read(key) ?? read(`${key}_${plural}`) ?? key;
  return String(text).replace(/{{(\w+)}}/g, (_, name) =>
    String(values[name] ?? "")
  );
};

export default { t };
