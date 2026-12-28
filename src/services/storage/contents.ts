import axios from "axios";
import { promisify } from "util";
import { gunzip } from "zlib";
import { ApolloError, UserInputError } from "../../errors";
import storage from ".";

const MEGABYTE = 1024 * 1024;
/** The memory of this service is shared by everyone who is asking */
const MOST_READ = 60 * MEGABYTE;
const MOST_UNPACKED = 200 * MEGABYTE;
const unzip = promisify(gunzip);

const unavailable = () =>
  new ApolloError(
    "The file is not available. Try again soon.",
    "SERVICE_UNAVAILABLE"
  );

/**
 * The files usually go straight between the storage and the browser of the person. Only
 * assistants, which have no screen, need this service to read and write them.
 */
export async function readText(path: string): Promise<string> {
  const url = await storage.createLink("get", path, {
    audience: "services",
    fresh: true,
  });
  const { data } = await axios
    .get<Buffer>(url, {
      responseType: "arraybuffer",
      timeout: 30_000,
      maxContentLength: MOST_READ,
      // Some come packed, and only what is asked below unpacks them
      decompress: false,
    })
    .catch((error) => {
      console.error(
        "[Storage] Reading failed:",
        error?.response?.status ?? error?.code
      );
      throw unavailable();
    });
  const buffer = Buffer.from(data);
  if (buffer[0] !== 0x1f || buffer[1] !== 0x8b) return buffer.toString("utf8");
  const unpacked = await unzip(buffer, {
    maxOutputLength: MOST_UNPACKED,
  }).catch(() => {
    throw new UserInputError("These results are too large to read here.");
  });
  return unpacked.toString("utf8");
}

export async function writeText(
  path: string,
  text: string,
  maxBytes: number
): Promise<void> {
  const url = await storage.createLink("put", path, {
    audience: "services",
    maxBytes,
    lifetimeMs: 5 * 60 * 1000,
  });
  await axios
    .put(url, Buffer.from(text), {
      headers: { "Content-Type": "application/json" },
      timeout: 60_000,
      maxBodyLength: maxBytes,
    })
    .catch((error) => {
      console.error(
        "[Storage] Writing failed:",
        error?.response?.status ?? error?.code
      );
      throw unavailable();
    });
}
