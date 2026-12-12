import type { Exercise, Gym } from "@enix/api-client";
export type Filters = {
  query: string;
  muscle: string;
  equipment: string;
  gym: string;
  mine: boolean;
};
export const empty: Filters = {
  query: "",
  muscle: "",
  equipment: "",
  gym: "",
  mine: false,
};

function words(input: string) {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function matches(exercises: Exercise[], gyms: Gym[], filters: Filters) {
  const { muscle, equipment, gym, mine } = filters;
  const required = words(filters.query).split(" ");
  const allowed = gyms.find((g) => g.id === gym)?.items.map((i) => i.equipment);
  return exercises.filter((e) => {
    if (mine && !e.custom) return false;
    if (muscle && ![...e.primary, ...e.secondary].includes(muscle))
      return false;
    if (equipment && !e.equipment.includes(equipment)) return false;
    if (
      allowed &&
      !e.equipment.every((key) => key === "none" || allowed.includes(key))
    )
      return false;
    const name = words(e.ru.name + " " + e.en.name);
    return required.every((part) => name.includes(part));
  });
}

// Whitespace separates values, so both a comma and a point can mean a decimal.
export function weightSeries(input: string): number[] | null {
  if (!input.trim()) return [];
  const tokens = input.trim().split(/[;\s]+/u);
  if (
    tokens.length > 60 ||
    tokens.some((v) => !/^\d{1,5}([.,]\d{1,3})?$/.test(v))
  )
    return null;
  const result = tokens.map((v) => Number(v.replace(",", ".")));
  if (
    new Set(result).size !== result.length ||
    result.some((v) => v <= 0 || v >= 100000)
  )
    return null;
  return result.sort((a, b) => a - b);
}
