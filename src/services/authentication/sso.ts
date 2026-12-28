import { ApolloError } from "../../errors";
import type { AxiosRequestConfig, AxiosResponse } from "axios";
import config from "../../config";
import AxiosInstance from "../../utils/axios-instance";
import { visitorHeaders } from "./visitors";

/** What the SSO tells the owner about. Nothing else needs to know who is asking. */
const CREATES_OR_CONNECTS =
  /^\/(user\/register|auth\/external\/(open|create|connect))$/;

/** A request to the SSO, also when Vercel's protection is in front of it. */
export function sso(
  method: "GET" | "POST" | "DELETE",
  path: string,
  { headers, ...options }: AxiosRequestConfig = {}
): Promise<AxiosResponse> {
  return AxiosInstance.request({
    ...options,
    method,
    url: `${config.ARTA_SSO_URL}${path}`,
    headers: {
      ...(CREATES_OR_CONNECTS.test(path) && visitorHeaders()),
      ...headers,
      ...(config.ARTA_SSO_API_KEY && { "API-KEY": config.ARTA_SSO_API_KEY }),
      ...(config.ARTA_SSO_BYPASS_SECRET && {
        "x-vercel-protection-bypass": config.ARTA_SSO_BYPASS_SECRET,
      }),
    },
  }).catch((error) => {
    if (error?.response?.data?.detail?.[0]?.type === "project") {
      // Nothing that the person can solve
      console.error("[SSO] ARTA_SSO_API_KEY is wrong or missing");
      throw new ApolloError(
        "The login service is not available. Try again soon.",
        "SSO_UNAVAILABLE"
      );
    }
    if (error?.response?.status !== 429) throw error;
    throw new ApolloError(
      error.response.data?.detail?.[0]?.msg ?? "Too many tries. Wait a while.",
      "TOO_MANY_REQUESTS"
    );
  });
}
