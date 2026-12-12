import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Private form input, cookies and CSRF tokens do not belong in traces.
test.use({ trace: "off", video: "off", screenshot: "off" });
test("register, configure, sign out across tabs and sign back in through the web origin", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect([
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "https://127.0.0.1:35443",
  ]).toContain(new URL(baseURL!).origin);
  const email = randomUUID() + "@example.invalid";
  const password = randomUUID();
  const form = page.locator("form");
  const account = page.locator("[data-account]");
  const credentials = async (secret: string) => {
    await form.locator('[name="email"]').fill(email);
    await form.locator('[name="password"]').fill(secret);
    await form.locator('[type="submit"]').click();
  };
  await page.goto("/");
  await expect(account).toHaveAttribute("data-account", "login");
  await page.getByRole("link", { name: "Создать аккаунт" }).click();
  await expect(account).toHaveAttribute("data-account", "register");
  const registering = page.waitForResponse("**/api/v1/auth/register");
  await credentials(password);
  expect((await registering).status()).toBe(200);
  await expect(account).toHaveAttribute("data-account", "setup");
  const session = (await context.cookies()).find(
    (c) => c.name === "__Host-enix",
  );
  expect(
    !!session?.httpOnly &&
      session.secure &&
      session.sameSite === "Lax" &&
      session.path === "/",
  ).toBe(true);
  await form.locator('[name="displayName"]').fill("Кира");
  await form.getByRole("button", { name: "English" }).click();
  await form.getByRole("button", { name: "Light", exact: true }).click();
  await form.getByRole("button", { name: "Pounds" }).click();
  await form.locator("select").selectOption("Asia/Irkutsk");
  await form.locator('[type="submit"]').click();
  await expect(account).toHaveAttribute("data-account", "home");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(page.locator("h1")).toHaveText("Hello, Кира");
  await expect(page.getByText("No workouts yet")).toBeVisible();
  await expect(page.getByText("12,420")).toHaveCount(0);
  await page.reload();
  await expect(account).toHaveAttribute("data-theme", "light");
  const second = await context.newPage();
  await second.goto("/#profile");
  await expect(second.getByText(email)).toBeVisible();
  await page.locator('[data-section="profile"]').focus();
  await page.keyboard.press("Enter");
  await expect(form.locator("select")).toHaveValue("Asia/Irkutsk");
  await expect(form.getByRole("button", { name: "Pounds" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("[data-signout]").click();
  await expect(account).toHaveAttribute("data-account", "login");
  await expect(second.getByText(email)).toHaveCount(0);
  await credentials(password);
  await expect(account).toHaveAttribute("data-account", "home");
  await page.locator('[data-section="profile"]').click();
  await expect(form.getByRole("button", { name: "Pounds" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(account).toHaveAttribute("data-theme", "light");
  await second.goto("/#profile");
  await expect(second.getByText(email)).toBeVisible();
  await form.getByRole("button", { name: "Kilograms" }).click();
  await form.locator('[type="submit"]').click();
  await expect(page.getByRole("status")).toHaveText("Changes saved");
  await expect(
    second.getByRole("button", { name: "Kilograms" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-signout]").click();
  await expect(account).toHaveAttribute("data-account", "login");
  await expect(second.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
  await expect(second.getByText(email)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByText(email)).toHaveCount(0);
  if ((await account.getAttribute("data-account")) !== "login")
    await page.goto("/#login");
  await credentials(randomUUID());
  await expect(form.getByRole("alert")).toBeVisible();
  await credentials(password);
  await expect(account).toHaveAttribute("data-account", "home");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(account).toHaveAttribute("data-theme", "light");
  await page.locator('[data-section="profile"]').click();
  await expect(form.getByRole("button", { name: "Kilograms" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(form.locator("select")).toHaveValue("Asia/Irkutsk");
  await form.getByRole("button", { name: "Русский" }).click();
  await form.getByRole("button", { name: "Тёмная", exact: true }).click();
  await form.locator('[type="submit"]').click();
  await expect(page.getByRole("status")).toHaveText("Изменения сохранены");
  await page.reload();
  await expect(account).toHaveAttribute("data-account", "profile");
  await expect(account).toHaveAttribute("lang", "ru");
  await expect(account).toHaveAttribute("data-theme", "dark");
  await expect(
    form.getByRole("button", { name: "Килограммы" }),
  ).toHaveAttribute("aria-pressed", "true");
  const privateCached = await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const entries = await (await caches.open(name)).keys();
      if (
        entries.some((entry) => new URL(entry.url).pathname.startsWith("/api/"))
      )
        return true;
    }
    return false;
  });
  expect(privateCached).toBe(false);
  await page.locator("[data-signout]").click();
  await expect(account).toHaveAttribute("data-account", "login");
});

test("stale form cannot update a profile when the current identity has changed", async ({
  page,
}) => {
  const profile = {
    id: randomUUID(),
    email: "case@example.invalid",
    displayName: "Taylor",
    locale: "en",
    theme: "dark",
    unit: "kg",
    timeZone: "UTC",
    onboarded: true,
  };
  let edits = 0;
  await page.route("**/api/v1/profile", (route) => {
    if (route.request().method() === "PUT") edits++;
    return route.fulfill({ json: profile });
  });
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({ json: { token: "fixture", id: randomUUID() } }),
  );
  await page.goto("/#profile");
  await page.locator('[name="displayName"]').fill("New name");
  await page.locator("form [type=submit]").click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Your session has changed. Please reopen the page.",
  );
  expect(edits).toBe(0);
});
