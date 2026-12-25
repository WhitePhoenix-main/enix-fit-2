import { it, expect } from "vitest";
import {
  friendsRoute,
  programRoute,
  gymRoute,
  engineRoute,
} from "../../apps/web/app/account/friendsRoute";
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
