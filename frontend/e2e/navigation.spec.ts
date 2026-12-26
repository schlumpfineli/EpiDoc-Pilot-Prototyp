import { test, expect } from '@playwright/test';
import { login } from './helpers/auth';

/**
 * E2E-Tests für Navigation
 * Testet: Navigation zwischen Seiten, geschützte Routen
 */

test.describe('Navigation', () => {
  test('Benutzer kann zwischen Seiten navigieren', async ({ page }) => {
    await login(page);

    await expect(page).toHaveURL(/.*befinden/, { timeout: 10000 });
    const befindenHeading = page.locator('h1, h2').filter({ hasText: /Wie geht es dir heute|Befinden/i }).first();
    await expect(befindenHeading).toBeVisible({ timeout: 5000 });

    const diaryLink = page.locator('nav a[href*="diary"], a:has-text("Tagebuch"), a:has-text("Anfall")').first();
    await diaryLink.click();
    await expect(page).toHaveURL(/.*diary\/anfaelle/, { timeout: 10000 });
    await page.waitForLoadState('networkidle');

    const diaryHeading = page.locator('h1, h2').filter({ hasText: /Tagebuch|Anfall|Anfälle/i }).first();
    await expect(diaryHeading).toBeVisible({ timeout: 5000 });

    const verlaufLink = page.locator('nav a[href*="verlauf"], a:has-text("Verlauf"), a:has-text("Analyse")').first();
    await verlaufLink.click();
    await expect(page).toHaveURL(/.*verlauf/, { timeout: 10000 });
    await page.waitForLoadState('networkidle');

    const verlaufHeading = page.locator('h1, h2').filter({ hasText: /Was zeigen deine Einträge|Verlauf|Analyse/i }).first();
    await expect(verlaufHeading).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('Für den Arztbesuch')).toBeVisible();
    await expect(page.getByText('Wann gab es Anfälle?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anfallsübersicht' })).toBeVisible();
  });

  test('Alte Tagebuch-Route leitet zum Anfallstagebuch weiter', async ({ page }) => {
    await login(page);
    await page.goto('/diary');
    await expect(page).toHaveURL(/.*diary\/anfaelle/, { timeout: 10000 });
  });

  test('Geschützte Routen leiten nicht-authentifizierte Benutzer um', async ({ page }) => {
    await page.goto('/befinden');
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/.*login/, { timeout: 10000 });
  });

  test('Navbar ist auf geschützten Seiten sichtbar', async ({ page }) => {
    await login(page);
    await page.goto('/befinden');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('nav')).toBeVisible({ timeout: 5000 });
  });

  test('Navbar ist auf öffentlichen Seiten nicht sichtbar', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('nav')).not.toBeVisible();
  });
});
