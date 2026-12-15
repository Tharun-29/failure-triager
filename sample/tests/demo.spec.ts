import { test, expect } from "@playwright/test";

/**
 * A self-contained failing suite — no web server or network needed. Each test
 * renders its own HTML with page.setContent() and then fails in a way that
 * exercises a different root-cause category for the triager to classify.
 */

test.describe("checkout demo", () => {
  // Looks like a PRODUCT BUG: the "Add to cart" button has no click handler,
  // so the cart counter never increments.
  test("adds an item to the cart", async ({ page }) => {
    await page.setContent(`
      <button id="add">Add to cart</button>
      <span id="count">0</span>
      <script>
        // BUG: handler never wired up, so the count stays at 0.
      </script>
    `);
    await page.click("#add");
    await expect(page.locator("#count")).toHaveText("1");
  });

  // Looks like FLAKY / TIMING: the banner appears after a delay, but the test
  // asserts visibility with too short a timeout.
  test("shows the welcome banner", async ({ page }) => {
    await page.setContent(`
      <div id="banner" style="display:none">Welcome!</div>
      <script>
        setTimeout(() => {
          document.getElementById('banner').style.display = 'block';
        }, 3000);
      </script>
    `);
    await expect(page.locator("#banner")).toBeVisible({ timeout: 500 });
  });

  // Looks like a TEST BUG: the assertion expects the wrong heading text — the
  // page is correct, the test is stale.
  test("renders the dashboard heading", async ({ page }) => {
    await page.setContent(`<h1 id="title">Dashboard</h1>`);
    await expect(page.locator("#title")).toHaveText("Home");
  });
});
