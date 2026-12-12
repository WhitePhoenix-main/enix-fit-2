import type { Exercise } from "@enix/api-client";
import registry from "../../../../assets/exercises/registry.json";

const media = new Map(registry.assets.map((asset) => [asset.key, asset]));

// The API provides a key. Only the local, versioned renderer can draw it.
export function hasDiagram(exercise: Exercise) {
  if (exercise.custom) return false;
  const asset = media.get(exercise.media);
  return (
    !!asset &&
    asset.status === "local" &&
    asset.exerciseId === exercise.id &&
    asset.exerciseVersion === exercise.version
  );
}
