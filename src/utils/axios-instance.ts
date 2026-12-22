import { getVercelOidcToken } from "@vercel/oidc";
import Axios from "axios";

const AxiosInstance = Axios.create({
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

/**
 * Vercel's Deployment Protection closes the other services to everyone except the
 * projects in their Trusted Sources. This short-lived token proves which one we are.
 */
if (process.env.VERCEL) {
  AxiosInstance.interceptors.request.use(async (request) => {
    const token = await getVercelOidcToken().catch(() => null);
    if (token) request.headers.set("x-vercel-trusted-oidc-idp-token", token);
    return request;
  });
}

export default AxiosInstance;
