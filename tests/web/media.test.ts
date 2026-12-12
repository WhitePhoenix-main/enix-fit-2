import { expect, it } from "vitest";
import registry from "../../assets/exercises/registry.json";
import cards from "../../backend/Modules/Exercises/Content/exercises.json";
import { hasDiagram } from "../../apps/web/app/library/media";
import { movements } from "../../apps/web/app/library/motionGeometry";

it("maps every catalog entry to one versioned local asset or explicit retirement", () => {
  const keys = registry.assets.map((asset) => asset.key);
  expect(new Set(keys).size).toBe(keys.length);
  expect(new Set(keys)).toEqual(new Set(movements));
  for (const card of cards) {
    const link = registry.assets.find((asset) => asset.key === card.media);
    expect(link?.exerciseId).toBe(card.id);
    expect(link?.exerciseVersion).toBe(card.version);
    expect(link?.version).toBeGreaterThan(0);
    expect(["local", "retired"]).toContain(link?.status);
    expect(hasDiagram({ ...card, custom: false })).toBe(
      link?.status === "local",
    );
  }
});

it("does not display arbitrary media names or the wrong movement, version or owner", () => {
  const entry = { ...cards[0]!, custom: false };
  expect(
    hasDiagram({ ...entry, media: "https://example.invalid/clip.svg" }),
  ).toBe(false);
  expect(hasDiagram({ ...entry, media: cards[1]!.media })).toBe(false);
  expect(hasDiagram({ ...entry, custom: true })).toBe(false);
  expect(hasDiagram({ ...entry, version: entry.version + 1 })).toBe(false);
});
