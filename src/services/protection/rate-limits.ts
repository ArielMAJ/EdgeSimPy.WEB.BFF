import { ApolloError } from "../../errors";
import Redis from "ioredis";
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
} from "rate-limiter-flexible";
import config from "../../config";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** How many times each thing can be done in a number of seconds. */
const LIMITS = {
  /** Requests from one address. Generous, as a whole lab can share one. */
  address: { points: 600, duration: MINUTE },
  /** Requests of one account. The app makes about 60 while it follows runs. */
  account: { points: 300, duration: MINUTE },
  /** Scenarios and runs one account creates, changes, starts or deletes */
  change: { points: 60, duration: MINUTE },
  /** Times the editor asks what is wrong with some code */
  check: { points: 60, duration: MINUTE },
  /** Papers whose details one account asks for */
  papers: { points: 60, duration: HOUR },
  /** Times one account asks an admin to publish something */
  publish: { points: 10, duration: HOUR },
  /** Emails that one account causes, by sharing with others */
  tell: { points: 30, duration: 24 * HOUR },
  /** Tries to log in to one account from one address */
  login: { points: 10, duration: 15 * MINUTE },
  /** Tries to log in to any account from one address */
  loginAddress: { points: 100, duration: 15 * MINUTE },
  /** Emails asked for from one address, to confirm accounts or reset passwords */
  emails: { points: 20, duration: HOUR },
  /** Links of emails opened from one address */
  links: { points: 60, duration: HOUR },
  register: { points: 20, duration: HOUR },
  /** What the assistants of one account ask */
  assistant: { points: 120, duration: MINUTE },
  /** Requests of the login of assistants. All the people of one of them share an address */
  oauth: { points: 300, duration: MINUTE },
};
export type Limit = keyof typeof LIMITS;

/**
 * Counts in Redis, which every instance of the BFF shares. Without it, or while it can't
 * be reached, each instance counts on its own, which is still better than nothing.
 */
const redis = config.REDIS_URL
  ? new Redis(config.REDIS_URL, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
    })
  : null;
redis?.on("error", (error) =>
  console.error("[RateLimits] Redis failed:", error.message)
);
if (!redis && process.env.VERCEL) {
  console.warn("[RateLimits] No REDIS_URL, so each instance counts on its own");
}

const limiters = Object.fromEntries(
  Object.entries(LIMITS).map(([name, { points, duration }]) => {
    const options = {
      points: points * config.LIMITS_MULTIPLIER,
      duration,
      keyPrefix: `limit:${name}`,
    };
    const memory = new RateLimiterMemory(options);
    return [
      name,
      redis
        ? new RateLimiterRedis({
            ...options,
            storeClient: redis,
            insuranceLimiter: memory,
            // Once over the limit, Redis isn't asked again until it ends
            inMemoryBlockOnConsumed: options.points,
          })
        : memory,
    ];
  })
) as unknown as Record<Limit, RateLimiterMemory>;

export class TooManyRequestsError extends ApolloError {
  constructor(readonly seconds: number) {
    super(
      seconds > 90
        ? `Too many tries. Wait ${Math.ceil(seconds / 60)} minutes.`
        : `Too many requests. Wait ${seconds} seconds.`,
      "TOO_MANY_REQUESTS"
    );
  }
}

/** Counts one use, and refuses it when there were too many. */
export async function consume(limit: Limit, key: string): Promise<void> {
  try {
    await limiters[limit].consume(key);
  } catch (result) {
    if (result instanceof RateLimiterRes) {
      throw new TooManyRequestsError(
        Math.ceil(result.msBeforeNext / 1000) || 1
      );
    }
    throw result;
  }
}
