import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { example } from "../fixtures/engine";
import type {
  SocialBook,
  SocialCommand,
  SocialShare,
  SharePreview,
  SocialContact,
} from "@enix/api-client";
test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8500,
  trace: "off",
});
test.describe.configure({ mode: "parallel", timeout: 140000 });
const inspect =
  "[data-social], [data-social] :is(button,h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,a,summary,th,td), [role=dialog] :is(form,fieldset,label,input,button,p,strong,li)";
const id = () => crypto.randomUUID();
const endpoint = "/api/v1/social";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "friends · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, program, library } = example(locale, theme);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        const userId = profile.id,
          ru = locale === "ru";
        const blank: SocialBook = {
          userId,
          revision: 0,
          showName: false,
          invite: null,
          contacts: [],
          shares: [],
        };
        const contact = (
          status: SocialContact["status"],
          alias: string,
        ): SocialContact => ({
          id: id(),
          status,
          alias,
          myAlias: ru ? "Север" : "North",
          displayName: null,
        });
        const friend = contact("friends", ru ? "Восток" : "East");
        friend.displayName = ru ? "Александра Сергеевна" : "Alex Morgan";
        const share = (sent: boolean): SocialShare => ({
          id: id(),
          contactId: friend.id,
          name: program.plan.name,
          version: 3,
          sent,
          copyId: null,
        });
        const received = share(false),
          sent = share(true);
        const full: SocialBook = {
          ...blank,
          revision: 9,
          contacts: [
            friend,
            contact(
              "incoming",
              ru
                ? "Партнёр по тренировкам из Иркутска"
                : "A training partner from Edinburgh",
            ),
            contact("outgoing", "M".repeat(36)),
          ],
          shares: [received, sent],
        };
        const preview: SharePreview = {
          userId,
          share: received,
          plan: program.plan,
          exercises: library.exercises.map((e) => ({
            exerciseId: e.id,
            ru: e.ru.name,
            en: e.en.name,
          })),
        };
        let initial = true,
          book = blank,
          revoked = false,
          expired = false;
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        const commands: SocialCommand[] = [];
        await page.route("**/api/**", async (route) => {
          const req = route.request(),
            path = new URL(req.url()).pathname;
          if (path === "/api/v1/profile")
            return expired
              ? route.fulfill({ status: 401 })
              : route.fulfill({ json: profile });
          if (path === "/api/v1/auth/csrf")
            return route.fulfill({ json: { id: userId, token: "fixture" } });
          if (path === "/api/v1/programs")
            return route.fulfill({ json: { userId, programs: [program] } });
          if (
            path.startsWith(endpoint) &&
            req.headers()["x-expected-actor"] !== userId
          )
            failures.push(path);
          if (path === endpoint) {
            if (initial) {
              initial = false;
              await hold;
              return route.fulfill({ status: 503 });
            }
            if (expired) return route.fulfill({ status: 403 });
            return route.fulfill({ json: book });
          }
          if (path === endpoint + "/operations") {
            const body = req.postDataJSON() as SocialCommand;
            commands.push(body);
            if (body.action === "visibility") {
              if (commands.length === 1) return route.fulfill({ status: 503 });
              return route.fulfill({
                status: 409,
                json: { code: "stale_revision" },
              });
            }
            if (body.action === "share")
              return route.fulfill({
                status: 409,
                json: { code: "private_exercise" },
              });
            failures.push(body.action);
          }
          if (path === endpoint + "/shares/" + received.id)
            return revoked
              ? route.fulfill({ status: 404 })
              : route.fulfill({ json: preview });
          if (req.method() !== "GET") failures.push(path);
          return route.fulfill({ status: 404 });
        });
        const s = (k: string) => page.locator("[data-social-" + k + "]");
        const tap = (k: string) => s(k).click();
        const audit = (name: string, anchor = "[data-social]") =>
          auditScreen("social", inspect, page, info, profile, name, anchor);
        const dialog = '[role="dialog"]';
        const cancel = async () => {
          await page.keyboard.press("Escape");
          await expect(page.locator(dialog)).toHaveCount(0);
        };
        // Exercise the manual fallback without modifying the operating system clipboard.
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "clipboard", { value: undefined });
        });
        await page.goto("/#friends");
        await expect(page.locator("[data-social] h1")).toBeFocused();
        await expect(s("loading")).toBeVisible();
        try {
          await audit("loading");
        } finally {
          release();
        }
        await expect(s("error")).toBeVisible();
        await audit("error");
        await s("retry").focus();
        await page.keyboard.press("Enter");
        await expect(s("empty")).toBeVisible();
        await audit("empty");
        await tap("invite");
        await s("alias").fill(ru ? "Север" : "North");
        await audit("invite", dialog);
        await cancel();
        await tap("claim");
        await s("alias").fill(ru ? "Восток" : "East");
        await s("code").fill("invalid");
        await tap("submit");
        await expect(s("form-error")).toBeVisible();
        await audit("claim", dialog);
        await cancel();
        await tap("visibility");
        await audit("privacy", dialog);
        await tap("submit");
        await expect(s("resend")).toBeVisible();
        await tap("resend");
        await expect(s("reload")).toBeVisible();
        expect(commands).toHaveLength(2);
        expect(commands[0]).toEqual(commands[1]);
        await audit("conflict", dialog);
        book = full;
        await tap("reload");
        await expect(s("contact")).toHaveCount(3);
        await audit("list");
        await tap('copy-link="' + sent.id + '"');
        const manual = s('link="' + sent.id + '"');
        await expect(manual).toHaveValue(
          new URL("/#friends/" + sent.id, page.url()).href,
        );
        await expect(manual).toHaveAttribute("readonly", "");
        await audit("shares", "[data-social-share-row]");
        await tap("accept");
        await audit("consent", dialog);
        await cancel();
        await tap("remove");
        await audit("remove", dialog);
        await cancel();
        await tap("share");
        await s("friend").selectOption(friend.id);
        await s("program").selectOption(program.id);
        await s("consent").check();
        await audit("share", dialog);
        await tap("submit");
        await expect(s("form-error")).toBeVisible();
        expect(commands.at(-1)).toMatchObject({
          action: "share",
          id: friend.id,
          programId: program.id,
          version: 1,
        });
        await audit("private", dialog);
        await cancel();
        await s('share-row="' + received.id + '"')
          .locator("[data-social-open]")
          .click();
        await expect(s("preview")).toBeVisible();
        await audit("preview", "[data-social-preview]");
        await tap("import");
        await audit("copy", dialog);
        await cancel();
        await context.setOffline(true);
        await expect(s("offline")).toBeVisible();
        await expect(s("preview")).toHaveCount(0);
        await expect(s("contact")).toHaveCount(0);
        await audit("offline");
        revoked = true;
        book = { ...full, revision: 10, shares: [sent] };
        await context.setOffline(false);
        await expect(s("error")).toBeVisible();
        await audit("revoked");
        await tap("return");
        await expect(s("contact")).toHaveCount(3);
        expired = true;
        await tap("refresh");
        await expect(page.locator("[data-account=login]")).toBeVisible();
        await expect(s("contact")).toHaveCount(0);
        expect(failures).toEqual([]);
      },
    );
  }
