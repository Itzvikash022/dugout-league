import { test, expect } from "@playwright/test";

test("full auction league flow: auth, create, join, ready, bid, sell, squad, leaderboard, rule change", async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  // 1. User A signs in via dev magic link
  await pageA.goto("/auth");
  await pageA.fill('input[placeholder="e.g. Virat Fan"]', "Admin User");
  await pageA.fill('input[type="email"]', "e2e-admin@test.local");
  await pageA.click('button:has-text("Send magic link")');
  await pageA.waitForSelector('a:has-text("dev mode")');
  await pageA.click('a:has-text("dev mode")');
  await pageA.waitForURL(/\/leagues/);

  // 2. User A creates a league
  await pageA.fill('input[placeholder*="League name"]', "E2E Premier League");
  await pageA.click('button:has-text("Create League")');
  await pageA.waitForURL(/\/leagues\/[^/]+\/lobby/);

  const leagueUrl = pageA.url();
  const leagueId = leagueUrl.match(/\/leagues\/([^/]+)\//)?.[1]!;
  const code = (await pageA.locator(".text-tertiary").first().textContent())?.trim()!;
  expect(code.length).toBe(6);

  // Import 2 players via CSV API (short timer configured)
  await pageA.evaluate(async (id) => {
    await fetch(`/api/leagues/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        settings: { bidTimerSeconds: 5, bidResetSeconds: 3, interstitialSeconds: 1, minSquad: 1, maxSquad: 5 },
      }),
    });
    await fetch(`/api/leagues/${id}/players/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csv: "name,franchise,role,basePrice,cricsheetId\nTest Star,MI,Batter,1.0,e2e_star\nTest Bowler,RCB,Bowler,1.0,e2e_bowl",
      }),
    });
  }, leagueId);

  // 3. User B signs in via dev magic link & joins by code
  await pageB.goto("/auth");
  await pageB.fill('input[placeholder="e.g. Virat Fan"]', "Manager User");
  await pageB.fill('input[type="email"]', "e2e-mgr@test.local");
  await pageB.click('button:has-text("Send magic link")');
  await pageB.waitForSelector('a:has-text("dev mode")');
  await pageB.click('a:has-text("dev mode")');
  await pageB.waitForURL(/\/leagues/);

  await pageB.fill('input[placeholder="6-CHAR CODE"]', code);
  await pageB.click('button:has-text("Join League")');
  await pageB.waitForURL(new RegExp(`/leagues/${leagueId}/lobby`));

  // 4. Both mark ready
  await pageB.click('button:has-text("Mark Ready")');
  await pageA.reload();

  // 5. Admin starts Round 1
  await pageA.click('button:has-text("Start Round 1 Auction")');
  await pageA.waitForURL(new RegExp(`/leagues/${leagueId}/auction`));
  await pageB.goto(`/leagues/${leagueId}/auction`);

  // 6. Both bid on the live lot
  await pageA.waitForSelector('button:has-text("Place Bid")');
  await pageA.click('button:has-text("Place Bid")');
  await pageB.waitForSelector('button:has-text("Place Bid")');
  await pageB.click('button:has-text("Place Bid")');

  // 7. Wait for lot to sell
  await pageB.waitForTimeout(4500);

  // 8. Check squad & leaderboard & rule change
  await pageB.goto(`/leagues/${leagueId}/squad`);
  await expect(pageB.locator("table")).toBeVisible();

  await pageA.goto(`/leagues/${leagueId}`);
  await expect(pageA.locator("text=Season Standings")).toBeVisible();

  await pageA.goto(`/leagues/${leagueId}/admin`);
  await expect(pageA.locator("text=Scoring Rules Editor")).toBeVisible();
  await pageA.click('button:has-text("Save New Rule Version")');
  await expect(pageA.locator("text=Saved rules v2")).toBeVisible();

  await ctxA.close();
  await ctxB.close();
});
