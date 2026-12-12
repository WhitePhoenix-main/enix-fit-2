import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  SocialBook,
  SocialCommand,
  ProgramBook,
  ProgramView,
  SharePreview,
} from "@enix/api-client";
const mobile = { width: 390, height: 844 };
test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: mobile,
  hasTouch: true,
  actionTimeout: 10000,
});
test.describe.configure({ timeout: 110000 });
const root = "/api/v1/social",
  operations = "**" + root + "/operations";
const el = (p: Page, k: string) => p.locator("[data-" + k + "]");
const ui = (p: Page, k: string) => el(p, "social-" + k);
const nav = (p: Page, k: string) =>
  p.locator("nav [data-section=" + k + "]").click();
const click = (p: Page, k: string) => ui(p, k).click();
const account = () => ({
  email: randomUUID() + "@example.invalid",
  password: randomUUID(),
});
async function auth(p: Page, user: ReturnType<typeof account>) {
  await p.locator("[name=email]").fill(user.email);
  await p.locator("[name=password]").fill(user.password);
  await p.locator('form [type="submit"]').click();
}
async function friends(p: Page) {
  await nav(p, "profile");
  await el(p, "open-friends").click();
  await expect(ui(p, "book")).toBeVisible();
}
async function owner(p: Page, name: string, zone: string) {
  const user = account();
  await p.goto("/#register");
  await auth(p, user);
  await p.locator("[name=displayName]").fill(name);
  await p.locator("[name=timeZone]").selectOption(zone);
  await p.locator('form [type="submit"]').click();
  await friends(p);
  await expect(ui(p, "visibility")).toHaveAttribute("aria-pressed", "false");
  await expect(ui(p, "empty")).toBeVisible();
  const id = (await (await p.request.get("/api/v1/profile")).json())
    .id as string;
  return { user, headers: { "X-Expected-Actor": id } };
}
async function submit(
  p: Page,
  action: SocialCommand["action"],
  button = "submit",
) {
  const wait = p.waitForResponse(operations);
  await click(p, button);
  const response = await wait;
  expect(response.status(), action).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = response.request().postDataJSON() as SocialCommand;
  expect(body.action).toBe(action);
  if (action !== "invite") await expect(p.getByRole("dialog")).toHaveCount(0);
  return (await response.json()) as SocialBook;
}
async function refresh(p: Page) {
  const result = p.waitForResponse("**" + root);
  await click(p, "refresh");
  expect((await result).status()).toBe(200);
  await expect(ui(p, "book")).toBeVisible();
}
async function photo(p: Page, view: string, anchor = "[data-social]") {
  if (process.env.ENIX_SHOTS !== "1") return;
  // No tokens, personal input, browser storage or real accounts are captured.
  await expect(ui(p, "token")).toHaveCount(0);
  await p
    .locator(anchor)
    .first()
    .evaluate(async (el) => {
      await document.fonts.ready;
      if (!el.closest("[role=dialog]"))
        window.scrollTo({
          top: el.getBoundingClientRect().top + scrollY - 16,
          behavior: "instant",
        });
    });
  await p.mouse.move(0, 0);
  await p.screenshot({
    path: "test-results/social/live-" + view + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
async function invite(p: Page) {
  await click(p, "invite");
  await ui(p, "alias").fill("Север");
  const result = await submit(p, "invite");
  const code = await ui(p, "token").inputValue();
  expect(/^[a-f0-9]{64}$/.test(code)).toBe(true);
  expect(JSON.stringify(result).includes(code)).toBe(false);
  expect(p.url().includes(code)).toBe(false);
  await click(p, "close");
  await expect(ui(p, "token")).toHaveCount(0);
  return code;
}
async function claim(p: Page, code: string) {
  await click(p, "claim");
  await ui(p, "alias").fill("Восток");
  await ui(p, "code").fill(code);
  const book = await submit(p, "claim");
  expect(book.contacts[0]).toMatchObject({
    alias: "Север",
    displayName: null,
    status: "outgoing",
  });
  await expect(ui(p, "contact")).toHaveAttribute("data-status", "outgoing");
  await expect(ui(p, "contact")).toContainText(
    book.contacts[0]!.id.slice(0, 8),
    { ignoreCase: true },
  );
}
async function save(p: Page, name: string) {
  await el(p, "builder-name").fill(name);
  const wait = p.waitForResponse("**/api/v1/programs/operations");
  await el(p, "builder-save").click();
  const result = await wait;
  expect(result.status()).toBe(200);
  await expect(el(p, "plan-detail")).toBeVisible();
  return (await result.json()) as ProgramView;
}
async function list(p: Page) {
  return (
    (await (await p.request.get("/api/v1/programs")).json()) as ProgramBook
  ).programs;
}
test("D01–D02 · closed profile, consent, named recipient, independent copy and revocation", async ({
  page: a,
  browser,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const make = () =>
    browser.newContext({
      serviceWorkers: "block",
      baseURL,
      viewport: mobile,
      hasTouch: true,
    });
  const bob = await make(),
    outsider = await make();
  try {
    const b = await bob.newPage(),
      c = await outsider.newPage();
    const alice = await owner(a, "Алина", "Asia/Irkutsk");
    const boris = await owner(b, "Борис", "Europe/London");
    const stranger = await owner(c, "Михаил", "UTC");
    await claim(b, await invite(a));
    await refresh(a);
    await expect(ui(a, "contact")).toHaveAttribute("data-status", "incoming");
    await expect(ui(a, "contact")).toContainText("Восток");
    await expect(ui(a, "contact")).not.toContainText("Борис");
    await photo(a, "incoming", "[data-social-contact]");
    await click(a, "decline");
    expect((await submit(a, "decline")).contacts).toHaveLength(0);
    await refresh(b);
    await expect(ui(b, "contact")).toHaveCount(0);
    await claim(b, await invite(a));
    await refresh(a);
    await click(a, "accept");
    const accepted = await submit(a, "accept");
    const contact = accepted.contacts[0]!;
    expect(contact).toMatchObject({
      displayName: null,
      status: "friends",
      alias: "Восток",
    });
    await click(a, "visibility");
    expect((await submit(a, "visibility")).showName).toBe(true);
    await refresh(b);
    await expect(ui(b, "contact")).toContainText("Алина");
    await photo(b, "friend", "[data-social-contact]");
    await click(a, "visibility");
    expect((await submit(a, "visibility")).showName).toBe(false);
    await refresh(b);
    await expect(ui(b, "contact")).not.toContainText("Алина");
    const forbidden = await b.request.get("/api/v1/body", {
      headers: alice.headers,
    });
    expect(forbidden.status()).toBe(403);
    await nav(a, "plans");
    await el(a, 'template="cycle"').click();
    const first = await save(a, "Три дня в неделю");
    await el(a, "share-plan").click();
    await expect(ui(a, "program")).toHaveValue(first.id);
    await ui(a, "friend").selectOption(contact.id);
    await expect(ui(a, "consent")).not.toBeChecked();
    await ui(a, "consent").check();
    await photo(a, "share", "[role=dialog]");
    const issued = await submit(a, "share");
    const grant = issued.shares[0]!;
    expect(grant).toMatchObject({
      contactId: contact.id,
      version: 1,
      sent: true,
      copyId: null,
    });
    const direct = root + "/shares/" + grant.id;
    const href = "#friends/" + grant.id;
    await expect(ui(a, "open")).toHaveAttribute("href", href);
    expect(
      (await c.request.get(direct, { headers: stranger.headers })).status(),
    ).toBe(404);
    await c.goto("/" + href);
    await expect(ui(c, "error")).toBeVisible();
    await expect(c.getByText(first.plan.name)).toHaveCount(0);
    await nav(a, "plans");
    await el(a, 'open-program="' + first.id + '"').click();
    await el(a, "edit-plan").click();
    expect((await save(a, "Только для меня")).version).toBe(2);

    await nav(b, "profile");
    await el(b, "signout").click();
    await expect(b.locator("[data-account=login]")).toBeVisible();
    await b.goto("/" + href);
    await b.reload();
    await expect(b.locator("[data-account=login]")).toBeVisible();
    await auth(b, boris.user);
    await expect(ui(b, "preview")).toContainText(first.plan.name);
    await expect(ui(b, "preview")).not.toContainText("Только для меня");
    const res = await b.request.get(direct, { headers: boris.headers });
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const preview = (await res.json()) as SharePreview;
    expect(preview.plan.timeZone).toBe("Europe/London");
    expect(preview.plan.blocks[0]!.id).not.toBe(first.plan.blocks[0]!.id);
    for (const secret of [
      alice.headers["X-Expected-Actor"],
      first.id,
      alice.user.email,
      "Asia/Irkutsk",
      "Алина",
      "slots",
      "sessionId",
      "notes",
    ])
      expect(JSON.stringify(preview).includes(secret)).toBe(false);
    await photo(b, "preview", "[data-social-preview]");
    const commands: SocialCommand[] = [];
    let acceptedOnce = false;
    await b.route(operations, async (route) => {
      commands.push(route.request().postDataJSON());
      if (commands.length === 1) {
        const reply = await route.fetch();
        acceptedOnce = reply.status() === 200;
        return route.abort("failed");
      }
      await route.continue();
    });
    await click(b, "import");
    await click(b, "submit");
    await expect(ui(b, "resend")).toBeVisible();
    expect(acceptedOnce).toBe(true);
    const copied = await submit(b, "import", "resend");
    expect(commands).toHaveLength(2);
    expect(commands[0]).toEqual(commands[1]);
    const copyId = copied.shares[0]!.copyId!;
    await expect(ui(b, "imported")).toHaveAttribute("href", "#plans/" + copyId);
    const copies = await list(b);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.id).toBe(copyId);
    expect(copies[0]!.plan.name).toBe(first.plan.name);
    expect(copies[0]!.plan.blocks[0]!.id).not.toBe(preview.plan.blocks[0]!.id);
    await click(b, "imported");
    await expect(el(b, "plan-detail").locator("h1")).toHaveText(
      first.plan.name,
    );
    await el(b, "edit-plan").click();
    expect((await save(b, "Собственная копия")).id).toBe(copyId);
    await el(b, "plan-back").click();
    await expect(el(b, "open-program")).toHaveCount(1);
    expect((await list(a))[0]!.plan.name).toBe("Только для меня");
    await friends(a);
    await b.goto("/" + href);
    await expect(ui(b, "preview")).toBeVisible();
    await click(a, "revoke");
    await photo(a, "revoke", "[role=dialog]");
    expect((await submit(a, "revoke")).shares).toHaveLength(0);
    expect(
      (await b.request.get(direct, { headers: boris.headers })).status(),
    ).toBe(404);
    await b.bringToFront();
    await b.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(ui(b, "preview")).toHaveCount(0, { timeout: 24000 });
    await expect(ui(b, "error")).toBeVisible();
    await photo(b, "revoked");
    await click(a, "remove");
    expect((await submit(a, "remove")).contacts).toHaveLength(0);
    expect((await list(b))[0]!.plan.name).toBe("Собственная копия");
  } finally {
    await bob.close();
    await outsider.close();
  }
});
