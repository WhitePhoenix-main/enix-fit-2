import { test, expect } from "vitest";
import { syncState } from "../../apps/web/app/offline/syncState";
import { offlineText } from "../../packages/i18n/offline";

for (const locale of ["ru", "en"] as const) {
  const t = offlineText[locale];
  const input = {
    locale,
    phase: "ready" as const,
    pending: 0,
    offline: false,
    saving: false,
  };
  test(locale + " · no pending write is presented as synced", () => {
    expect(syncState(input)).toMatchObject({
      state: "ready",
      label: t.synced,
      retry: false,
      alert: false,
    });
    expect(syncState({ ...input, saving: true })).toMatchObject({
      state: "saving",
      label: t.saving,
    });
    expect(syncState({ ...input, offline: true })).toMatchObject({
      state: "cached",
      label: t.cached,
      detail: t.offline,
    });
    for (const phase of ["syncing", "waiting", "ready"] as const) {
      const queued = syncState({ ...input, phase, pending: 4 });
      expect(queued.label).toBe(t.pending);
      expect(queued.state).toBe("queued");
      expect(queued.detail).toContain(t.queued + " 4");
      expect(queued.retry).toBe(phase !== "syncing");
      if (phase === "waiting") expect(queued.detail).toContain(t.waiting);
    }
    const local = syncState({ ...input, pending: 1, offline: true });
    expect(local.retry).toBe(false);
    expect(local.detail).toContain(t.offline);
  });
  test(
    locale +
      " · a failed foreground edit stays visible alongside older local writes",
    () => {
      for (const pending of [0, 2]) {
        for (const phase of [
          "waiting",
          "ready",
          "syncing",
          "storage",
        ] as const) {
          const failed = syncState({
            ...input,
            pending,
            phase,
            failure: "localError",
          });
          expect(failed).toMatchObject({
            state: "unsaved",
            label: t.notSaved,
            alert: true,
          });
          if (pending) expect(failed.detail).toContain(t.queued + " 2");
          if (phase === "storage") expect(failed.detail).toContain(t.storage);
        }
      }
      // A lost network reply can mean the server already committed this operation.
      expect(syncState({ ...input, failure: "saveError" })).toMatchObject({
        state: "unconfirmed",
        label: t.notConfirmed,
      });
    },
  );
  test(
    locale +
      " · conflict resolution, storage and offline do not suggest a blind retry",
    () => {
      for (const issue of ["stale_revision", "invalid"]) {
        const blocked = syncState({
          ...input,
          issue,
          pending: 2,
          phase: "storage",
        });
        expect(blocked).toMatchObject({
          state: "conflict",
          retry: false,
          alert: true,
          label: issue === "invalid" ? t.invalid : t.conflict,
        });
        expect(blocked.detail).toContain(t.storage);
      }
      expect(
        syncState({ ...input, phase: "storage", pending: 1 }),
      ).toMatchObject({ state: "storage", label: t.storage, alert: true });
      expect(
        syncState({ ...input, offline: true, phase: "waiting", pending: 1 })
          .retry,
      ).toBe(false);
    },
  );
}
