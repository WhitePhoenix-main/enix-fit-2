import { it, expect } from "vitest";
import { currentScreen } from "../../apps/web/app/account/session";
import {
  authSwitchHref,
  canOpenNewPlan,
  friendsRoute,
  programRoute,
  gymRoute,
  engineRoute,
} from "../../apps/web/app/account/friendsRoute";
it("carries a request for a blank plan through registration, sign-in and setup", () => {
  for (const hash of ["plans/new", "plans/new/login"]) {
    const registration = hash === "plans/new";
    expect(currentScreen(hash, undefined, false)).toBe("loading");
    expect(currentScreen(hash, undefined, true)).toBe("error");
    expect(currentScreen(hash, null, false)).toBe(
      registration ? "register" : "login",
    );
    expect(authSwitchHref(hash, registration)).toBe(
      registration ? "#plans/new/login" : "#plans/new",
    );
    expect(currentScreen(hash, { onboarded: false }, false)).toBe("setup");
    expect(currentScreen(hash, { onboarded: true }, false)).toBe("plans");
    expect(programRoute(hash)).toBeNull();
    expect(engineRoute(hash)).toBeNull();
  }
});
it("opens once for the current member and refuses stale or consumed requests", () => {
  const owner = crypto.randomUUID();
  const next = crypto.randomUUID();
  const request = "plans/new";
  expect(canOpenNewPlan(request, "#plans/new", owner, owner)).toBe(true);
  expect(canOpenNewPlan(request, "#plans/new", owner, next)).toBe(false);
  expect(canOpenNewPlan(request, "#plans/new", null, next)).toBe(false);
  expect(canOpenNewPlan(request, "#plans/new", owner, undefined)).toBe(false);
  expect(canOpenNewPlan(request, "#home", owner, owner)).toBe(false);
  expect(canOpenNewPlan("plans", "#plans", owner, owner)).toBe(false);
});
it("does not accept a demo payload, a return URL or a nested plan path", () => {
  expect(authSwitchHref("register", true)).toBe("#login");
  expect(authSwitchHref("login", false)).toBe("#register");
  for (const hash of [
    "plans/new/",
    "plans/new?weight=60",
    "plans/new/login?redirect=https://example.org",
    "plans/new/" + crypto.randomUUID(),
    "plans/new%2flogin",
    "plans/new/engine",
  ]) {
    expect(currentScreen(hash, null, false)).toBe("login");
    expect(currentScreen(hash, { onboarded: true }, false)).toBe("home");
    expect(authSwitchHref(hash, false)).toBe("#register");
  }
});
it("limits friend links to explicit resources and keeps grant and program ids separate", () => {
  const id = crypto.randomUUID();
  expect(friendsRoute("friends")).toEqual({ focusId: null, programId: null });
  expect(friendsRoute("friends/" + id.toUpperCase())).toEqual({
    focusId: id,
    programId: null,
  });
  expect(friendsRoute("friends/new/" + id)).toEqual({
    focusId: null,
    programId: id,
  });
  expect(programRoute("plans/" + id)).toBe(id);
  expect(programRoute("plans/" + id + "/engine")).toBe(id);
  expect(engineRoute("plans/" + id.toUpperCase() + "/engine")).toBe(id);
  expect(engineRoute("plans/" + id)).toBeNull();
  expect(gymRoute("library/gym/" + id)).toBe(id);
  for (const invalid of [
    "not-an-id",
    id + "/other",
    id + "?redirect",
    id.slice(1),
  ]) {
    expect(engineRoute("plans/" + invalid + "/engine")).toBeNull();
    expect(gymRoute("library/gym/" + invalid)).toBeNull();
  }
  expect(programRoute("friends/" + id)).toBeNull();
  expect(programRoute("plans/" + id + "/edit")).toBeNull();
  for (const bad of [
    "friends/" + id + "/",
    "friends/new/",
    "friends?invite=" + id,
    "friends//example.org",
    "friends/" + id + "%2f",
    "friends/" + id + "?redirect=x",
    "friends/" + id.repeat(2),
  ])
    expect(friendsRoute(bad)).toBeNull();
});
