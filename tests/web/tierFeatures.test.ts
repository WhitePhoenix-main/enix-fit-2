import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test, expect } from "vitest";
import {
  AccountError,
  isFeatureRequired,
  type CoachBook,
  type CoachLink,
  type Profile,
} from "@enix/api-client";
import { example } from "../fixtures/engine";
import { Book } from "../../apps/web/app/coach/Book";
import {
  failureOf,
  initial,
  scopedBook,
  validate,
} from "../../apps/web/app/coach/coachModel";
import { basicStrategy, needsPro } from "../../apps/web/app/programs/tier";
import { Builder } from "../../apps/web/app/programs/Builder";
import {
  draftOf,
  strategies as builderStrategies,
} from "../../apps/web/app/programs/builderModel";
import { template, exampleKeys } from "../../apps/web/app/programs/model";
import { EnginePanel } from "../../apps/web/app/engine/EnginePanel";
import { engineText } from "@enix/i18n";
import {
  canAccept,
  proRules,
  restrictedCard,
  strategies as engineStrategies,
  weightChoices,
} from "../../apps/web/app/engine/engineModel";
import {
  acceptedOnly,
  forNext,
  selectedTargets,
} from "../../apps/web/app/engine/adjustments";
const noop = () => {};
const id = () => crypto.randomUUID();
const free: Profile["entitlements"] = {
  tier: "free",
  pro: false,
  trainer: false,
  expiresAt: null,
};
const pro: Profile["entitlements"] = {
  tier: "pro",
  pro: true,
  trainer: false,
  expiresAt: null,
};
test("manual, linear and double are the only Free choices in both strategy pickers", () => {
  expect(builderStrategies).toEqual(engineStrategies);
  expect(engineStrategies.filter(basicStrategy)).toEqual([
    "manual",
    "linear",
    "double",
  ]);
  expect(basicStrategy(undefined)).toBe(false);
  expect(basicStrategy("future")).toBe(false);
});
test("all built-in templates, including four identical fixed weeks, are available on Free", () => {
  const { profile, library } = example();
  for (const kind of exampleKeys) {
    const plan = template(profile, library, kind);
    expect(needsPro(plan)).toBe(false);
    expect(needsPro(draftOf(plan, "ru"))).toBe(false);
    if (plan.mode === "fixed") expect(plan.blocks[0]!.weeks).toHaveLength(4);
  }
});
test("multiple blocks, deload, nonzero weight changes or any advanced item prevent publication until explicitly simplified", () => {
  const { profile, library } = example();
  const plan = template(profile, library, "body");
  const draft = draftOf(plan, "en"),
    block = draft.blocks[0]!,
    week = block.weeks.at(-1)!;
  draft.blocks.push(structuredClone(block));
  expect(needsPro(draft)).toBe(true);
  draft.blocks.pop();
  week.deload = true;
  expect(needsPro(draft)).toBe(true);
  week.deload = false;
  week.weightDeltaPct = "-10";
  expect(needsPro(draft)).toBe(true);
  week.weightDeltaPct = "0";
  const item = block.days.at(-1)!.items.at(-1)!;
  for (const strategy of builderStrategies) {
    item.strategy = strategy;
    expect(needsPro(draft)).toBe(!basicStrategy(strategy));
  }
  expect(needsPro(plan)).toBe(false);
});
test("a stale cached adjustment cannot seed new Free workouts, while an existing selection can still be reconciled", () => {
  const { engine, card, program } = example();
  card.decision = "accepted";
  card.acceptedWeight = 52.5;
  const saved = acceptedOnly(engine);
  const entry = saved.items[0]!;
  expect(entry.strategy).toBe("double");
  expect(forNext(program, saved, false)).toHaveLength(1);
  entry.strategy = "percentage";
  expect(forNext(program, saved, false)).toEqual([]);
  expect(forNext(program, saved, true)).toHaveLength(1);
  delete entry.strategy;
  expect(forNext(program, saved, false)).toEqual([]);
  expect(forNext(program, saved, true)).toHaveLength(1);
  expect(selectedTargets(program, saved, [card.id])?.[0]?.cardId).toBe(card.id);
  expect(selectedTargets(program, saved, [id()])).toBeNull();
});
test("a feature denial is separate from authentication and authorization failure", () => {
  expect(isFeatureRequired(new AccountError(403, "feature_required"))).toBe(
    true,
  );
  expect(isFeatureRequired(new AccountError(403, "actor_changed"))).toBe(false);
  expect(failureOf(403, "feature_required")).toBe("tier");
  expect(failureOf(403)).toBe("access");
  expect(failureOf(401, "feature_required")).toBe("access");
});
test("a server restriction overrides stale Pro for new targets and leaves a previously recorded selection intact", () => {
  const { engine, card, program } = example();
  card.options.strategy = "percentage";
  card.decision = "accepted";
  card.acceptedWeight = 52.5;
  const previous = acceptedOnly(engine);
  const selected = selectedTargets(program, previous, [card.id]);
  expect(selected).toHaveLength(1);
  card.restricted = true;
  expect(proRules(true, engine)).toBe(false);
  expect(restrictedCard(card, true)).toBe(true);
  const next = acceptedOnly(engine);
  expect(next.items).toEqual([]);
  expect(forNext(program, next, true)).toEqual([]);
  expect(selectedTargets(program, next, [card.id])).toBeNull();
  expect(selectedTargets(program, previous, [card.id])).toEqual(selected);
  expect(card.decision).toBe("accepted");
  card.decision = "open";
  card.acceptedWeight = null;
  expect(weightChoices(card)).toEqual([]);
  expect(canAccept(card, 52.5)).toBe(false);
  card.result.proposedWeight = card.result.originalWeight;
  expect(canAccept(card, card.result.originalWeight)).toBe(false);
});
for (const locale of ["ru", "en"] as const) {
  test(
    "builder keeps normal weeks and existing drafts operable on downgrade in " +
      locale,
    () => {
      const { profile, program, library } = example(locale);
      const html = (entitlements: Profile["entitlements"]) =>
        renderToStaticMarkup(
          createElement(Builder, {
            profile: { ...profile, entitlements },
            library,
            initial: program.plan,
            editing: true,
            resetsCoachEdits: false,
            busy: false,
            error: null,
            onCancel: noop,
            onSave: noop,
          }),
        );
      for (const tier of [free, undefined, null]) {
        const page = html(tier);
        expect(page).toMatch(/<button[^>]*data-builder-add-block[^>]*disabled/);
        expect(page).toMatch(/<input[^>]*data-builder-delta[^>]*disabled/);
        expect(page).toMatch(/<input[^>]*data-builder-deload[^>]*disabled/);
        expect(page).toContain("data-tier-periodization");
        expect(page).toContain("data-builder-add-week");
        expect(page).not.toMatch(
          /<button[^>]*data-builder-add-week[^>]*disabled/,
        );
        expect(page).not.toMatch(/<button[^>]*data-builder-save[^>]*disabled/);
      }
      program.plan.blocks[0]!.weeks[0]!.weightDeltaPct = 5;
      expect(html(free)).toContain("data-tier-simplify");
      expect(html(free)).toMatch(/<button[^>]*data-builder-save[^>]*disabled/);
      expect(html(free)).not.toMatch(
        /<input[^>]*data-builder-delta[^>]*disabled/,
      );
      for (const tier of [pro, profile.entitlements]) {
        expect(html(tier)).not.toContain("data-tier-periodization");
        expect(html(tier)).not.toMatch(
          /<button[^>]*data-builder-save[^>]*disabled/,
        );
      }
    },
  );
  test(
    "advanced engine decisions remain readable on Free without restore or acceptance in " +
      locale,
    () => {
      const { profile, program, library, card, engine, item } = example(locale);
      const html = (entitlements: Profile["entitlements"]) =>
        renderToStaticMarkup(
          createElement(EnginePanel, {
            profile: { ...profile, entitlements },
            program,
            book: engine,
            library,
            busy: false,
            error: null,
            onCommand: noop,
            onRefresh: noop,
          }),
        );
      card.options.strategy = "percentage";
      const basic = html(free);
      expect(basic).toContain("data-tier-engine");
      expect(basic).toContain("data-engine-current");
      expect(basic).toContain("data-engine-reject");
      expect(basic).not.toContain("data-engine-accept");
      expect(basic).not.toContain("data-engine-restore");
      expect(basic).toMatch(/<option[^>]*value="percentage"[^>]*disabled/);
      expect(basic).not.toMatch(/<option[^>]*value="linear"[^>]*disabled/);
      expect(basic).toContain('data-engine-mode="adaptive"');
      expect(basic).not.toMatch(
        /<button[^>]*data-engine-evaluate[^>]*disabled/,
      );
      item.strategy = "percentage";
      expect(html(undefined)).toMatch(
        /<button[^>]*data-engine-evaluate[^>]*disabled/,
      );
      expect(html(pro)).toContain("data-engine-accept");
      expect(html(pro)).not.toContain("data-tier-engine");
      card.restricted = true;
      const paused = html(pro);
      expect(paused).toContain("data-engine-restricted");
      expect(paused).toContain(engineText[locale].pausedOffer);
      expect(paused).toContain("data-engine-reject");
      expect(paused).not.toContain("data-engine-accept");
      expect(paused).not.toContain("data-engine-restore");
      expect(paused).not.toContain("data-engine-weight");
      expect(paused).toMatch(/<button[^>]*data-engine-evaluate[^>]*disabled/);
      card.decision = "accepted";
      card.acceptedWeight = 52.5;
      for (const tier of [free, pro]) {
        const page = html(tier);
        expect(page).toContain('data-engine-decision="accepted"');
        expect(page).toContain("data-engine-restricted");
        expect(page).toContain(engineText[locale].pausedApproval);
        expect(page).toContain("data-engine-prior-weight");
        expect(page).toContain(engineText[locale].revoke);
        expect(page).not.toContain("data-engine-accepted");
        expect(page).not.toContain(engineText[locale].scope);
      }
      delete card.restricted;
      expect(html(free)).toContain(engineText[locale].pausedApproval);
      card.decision = "applied";
      card.sessionId = id();
      const recorded = html(free);
      expect(recorded).toContain("data-engine-accepted");
      expect(recorded).not.toContain("data-engine-restricted");
      expect(recorded).not.toContain("data-engine-reject");
    },
  );
  test(
    "trainer downgrade redacts old clients, preserving exit controls and client-side invitations in " +
      locale,
    () => {
      const { profile } = example(locale);
      const owned: CoachLink = {
        id: id(),
        asCoach: true,
        alias: "ClientPrivate",
        myAlias: "North",
        status: "active",
        results: true,
        feedback: true,
      };
      const pending: CoachLink = { ...owned, status: "pending", id: id() };
      const client: CoachLink = {
        ...owned,
        asCoach: false,
        id: id(),
        alias: "MyCoach",
      };
      const book: CoachBook = {
        userId: profile.id,
        revision: 8,
        links: [owned, pending, client],
        invite: null,
        notices: [owned, client].map((link) => ({
          id: id(),
          kind: "comment",
          linkId: link.id,
          at: "2026-12-10T09:00:00Z",
          seen: false,
        })),
      };
      const scoped = scopedBook(book, false);
      expect(scoped.notices.map((row) => row.linkId)).toEqual([client.id]);
      expect(scoped.links[0]).toMatchObject({
        alias: "",
        myAlias: "North",
        results: false,
        feedback: false,
      });
      expect(book.links[0]!.alias).toBe("ClientPrivate");
      const terminate = { action: "revoke", id: owned.id } as const;
      expect(
        validate(terminate, initial(terminate, null), {
          book: scoped,
          room: null,
        }).fields?.id,
      ).toBe(owned.id);
      const html = (
        entitlements: Profile["entitlements"],
        side: "trainer" | "client",
      ) =>
        renderToStaticMarkup(
          createElement(Book, {
            profile: { ...profile, entitlements },
            book,
            side,
            setSide: noop,
            visit: noop,
            begin: noop,
            locked: false,
          }),
        );
      for (const tier of [free, pro, undefined]) {
        const readOnly = html(tier, "trainer");
        expect(readOnly).toContain("data-tier-trainer");
        expect(readOnly).not.toContain(owned.alias);
        expect(readOnly).not.toContain("data-coach-accept");
        expect(readOnly).not.toContain("data-coach-open");
        expect(readOnly).not.toContain("data-coach-invite");
        expect(readOnly).toContain("data-coach-revoke");
        expect(readOnly).toContain("data-coach-decline");
        const active = html(tier, "client");
        expect(active).toContain("data-coach-claim");
        expect(active).toContain("data-coach-open");
        expect(active).toContain(client.alias);
        expect(active).not.toContain(owned.alias);
      }
      expect(html(profile.entitlements, "trainer")).toContain(
        "data-coach-invite",
      );
      expect(html(profile.entitlements, "trainer")).toContain(
        "data-coach-accept",
      );
    },
  );
}
