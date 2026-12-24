import { notFound } from "../../errors";

/**
 * An id to write in an address. Encoding isn't enough, as ".." stays the same and goes
 * to another address.
 */
export function idIn(id: string): string {
  if (!/^[\w-]{1,64}$/.test(id)) throw notFound();
  return id;
}
