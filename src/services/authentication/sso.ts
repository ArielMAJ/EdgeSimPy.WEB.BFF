import { ApolloError } from "apollo-server-express";
import type { AxiosRequestConfig, AxiosResponse } from "axios";
import config from "../../config";
import AxiosInstance from "../../utils/axios-instance";

/** A request to the SSO, also when Vercel's protection is in front of it. */
export function sso(
  method: "GET" | "POST",
  path: string,
  { headers, ...options }: AxiosRequestConfig = {}
): Promise<AxiosResponse> {
  return AxiosInstance.request({
    ...options,
    method,
    url: `${config.ARTA_SSO_URL}${path}`,
    headers: {
      ...headers,
      ...(config.ARTA_SSO_BYPASS_SECRET && {
        "x-vercel-protection-bypass": config.ARTA_SSO_BYPASS_SECRET,
      }),
    },
  }).catch((error) => {
    if (error?.response?.status !== 429) throw error;
    throw new ApolloError(
      error.response.data?.detail?.[0]?.msg ?? "Too many tries. Wait a while.",
      "TOO_MANY_REQUESTS"
    );
  });
}
