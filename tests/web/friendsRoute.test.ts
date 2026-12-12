import { it, expect } from "vitest";
import {
  friendsRoute,
  programRoute,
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
