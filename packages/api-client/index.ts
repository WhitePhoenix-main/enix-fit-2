import createClient from "openapi-fetch";
import type { paths } from "./schema";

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
