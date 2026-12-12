import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

export const api = createClient<paths>({
  credentials: "same-origin",
  cache: "no-store",
});
export async function checkReady() {
  const { data } = await api.GET("/api/health/ready", {
    signal: AbortSignal.timeout(6000),
  });
  if (data?.status !== "healthy") throw new Error("Readiness check failed");
  return data.status;
}

type Models = components["schemas"];
export type Profile = Models["Profile"];
export type Settings = Models["UpdateProfile"];
export type Credentials = Models["Credentials"];
export class AccountError extends Error {
  constructor(readonly status: number) {
    super("Account request failed (" + status + ")");
  }
}
const checked = <T>(result: { data?: T; response: Response }) => {
  if (!result.response.ok || result.data == null)
    throw new AccountError(result.response.status);
  return result.data;
};

export async function getProfile(signal: AbortSignal) {
  const request = await api.GET("/api/v1/profile", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  return request.response.status === 401 ? null : checked(request);
}

async function mutation(expectedId: string | null) {
  const { token, id } = checked(
    await api.GET("/api/v1/auth/csrf", { signal: AbortSignal.timeout(8000) }),
  );
  // A different tab may have replaced the cookie while this form was open.
  if (id !== expectedId) throw new AccountError(409);
  return {
    params: { header: { "X-CSRF-TOKEN": token } },
    signal: AbortSignal.timeout(15000),
  };
}

export async function authenticate(
  intent: "login" | "register",
  body: Credentials,
) {
  const options = { ...(await mutation(null)), body };
  return checked(
    intent === "login"
      ? await api.POST("/api/v1/auth/login", options)
      : await api.POST("/api/v1/auth/register", options),
  );
}
export async function putProfile(id: string, body: Settings) {
  return checked(
    await api.PUT("/api/v1/profile", { ...(await mutation(id)), body }),
  );
}
export async function revokeSession(id: string) {
  const { response } = await api.POST(
    "/api/v1/auth/logout",
    await mutation(id),
  );
  if (!response.ok && response.status !== 401)
    throw new AccountError(response.status);
}
