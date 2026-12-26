import { test, expect } from '@playwright/test';
import { login } from './helpers/auth';

/**
 * E2E-Test für Befinden-Zeitslot-Funktionalität
 * Testet: Symptom öffnen → ganztägige Bewertung → optional Tageszeit
 */
test.describe('Befinden - Zeitslot-Funktionalität', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.goto('/befinden');
    await page.waitForLoadState('networkidle');
  });

  test('Symptom öffnen zeigt zuerst die ganztägige Bewertung', async ({ page }) => {
    const heading = page.locator('h1').filter({ hasText: /Wie geht es dir/i });
    await expect(heading).toBeVisible({ timeout: 10000 });

    const firstSymptom = page.locator('button').filter({ hasText: /Schlaf-Wach-Rhythmus/i }).first();
    await expect(firstSymptom).toBeVisible({ timeout: 5000 });
    await firstSymptom.click();

    const ratingButton = page.locator('button').filter({ hasText: /^5$/ }).first();
    await expect(ratingButton).toBeVisible({ timeout: 3000 });

    await page.getByRole('button', { name: /Genauer nach Tageszeit/i }).click();
    await expect(page.locator('text=Wann war das?')).toBeVisible({ timeout: 3000 });

    const morgen = page.locator('button').filter({ hasText: /^Morgen$/ }).first();
    await expect(morgen).toBeVisible({ timeout: 2000 });
    await morgen.click();
    await expect(page.locator('button').filter({ hasText: /^5$/ }).first()).toBeVisible({ timeout: 2000 });
  });
});
