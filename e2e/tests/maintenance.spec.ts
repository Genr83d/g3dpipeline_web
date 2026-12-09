import { test, expect, storageStatePath } from '../support/fixtures';
import { SEEDED, uniqueName } from '../support/seed';
import { createCleanup } from '../support/cleanup';
import { addDocument, listDocuments } from '../support/emulator';

/** P1. Machines CRUD plus the procedure checklist and the maintenance log
 *  that depends on it. */
test.use({ storageState: storageStatePath('admin') });

const cleanup = createCleanup();

test.afterEach(async () => {
  await cleanup.run();
});

const CREATED_PREFIX = 'E2E Machine';

function machineCard(page: import('@playwright/test').Page, name: string) {
  return page.locator('article').filter({ hasText: name });
}

/** Picks the signed-in person, listed first as "Me (...)", as the one who
 *  did the work. */
async function creditMe(confirm: import('@playwright/test').Locator) {
  const doneBy = confirm.getByLabel('Who did the maintenance?');
  await expect(doneBy.locator('option').nth(1)).toHaveText(/^Me \(/);
  await doneBy.selectOption({ index: 1 });
}

async function addMachine(page: import('@playwright/test').Page, name: string) {
  await page.goto('/maintenance');
  await page.getByRole('button', { name: 'Add machine', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Machine Name').fill(name);
  await dialog.getByLabel('Location').fill('E2E Bay');
  await dialog.getByRole('button', { name: /Add Machine|Save Changes/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('creates, edits, and deletes a machine', async ({ page }) => {
  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addMachine(page, name);

  const card = machineCard(page, name);
  await expect(card).toBeVisible();
  await expect(card).toContainText('E2E Bay');

  await card.getByRole('button', { name: 'Edit machine' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Location').fill('E2E Bay 2');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(machineCard(page, name)).toContainText('E2E Bay 2');

  await machineCard(page, name).getByRole('button', { name: 'Delete machine' }).click();
  await expect(page.getByRole('heading', { name: 'Delete machine?' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();

  await expect(machineCard(page, name)).toHaveCount(0);
});

test('adds procedures, checks them, and logs the maintenance', async ({ page }) => {
  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addMachine(page, name);
  const card = machineCard(page, name);

  await expect(card.getByText('No procedures yet.')).toBeVisible();
  const logButton = card.getByRole('button', { name: /Log Checked Maintenance/ });
  await expect(logButton).toBeDisabled();

  await card.getByLabel('Add procedure').fill('Grease the rails');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card.getByText('Grease the rails')).toBeVisible();

  // Logging stays disabled until something is actually checked.
  await expect(logButton).toBeDisabled();
  // click(), not check(): the checkbox is controlled by the Firestore
  // snapshot, so its state flips only after the write round-trips and
  // check()'s immediate re-read would race that.
  const procedure = card.getByRole('checkbox').first();
  await procedure.click();
  await expect(procedure).toBeChecked();
  await expect(card.getByText('1 ready')).toBeVisible();
  await expect(logButton).toBeEnabled();

  await logButton.click();
  const confirm = page.getByRole('dialog');
  await expect(confirm.getByRole('heading', { name: 'Confirm Maintenance' })).toBeVisible();
  // Nobody is credited until someone is picked.
  await expect(confirm.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  await creditMe(confirm);
  await confirm.getByLabel(/notes/i).fill('Checked during the E2E run');
  await confirm.getByRole('button', { name: /Log Maintenance|Confirm/ }).click();

  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(machineCard(page, name)).toContainText('Checked during the E2E run');
  // Completing a log clears the checklist for the next round.
  await expect(machineCard(page, name).getByText('0 ready')).toBeVisible();
});

test('removes a procedure', async ({ page }) => {
  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addMachine(page, name);
  const card = machineCard(page, name);

  await card.getByLabel('Add procedure').fill('Temporary check');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card.getByText('Temporary check')).toBeVisible();

  // Removing is a management task, so it lives in the machine panel rather
  // than on every row of the card's checklist.
  await card.getByRole('button', { name: 'Manage procedures' }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('tab', { name: /Procedures/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await panel.getByRole('button', { name: 'Remove Temporary check' }).click();
  await expect(panel.getByText('Temporary check')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await expect(card.getByText('Temporary check')).toHaveCount(0);
  await expect(card.getByText('No procedures yet.')).toBeVisible();
});

test('keeps only the latest log on the card and the full history in the panel', async ({
  page,
}) => {
  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addMachine(page, name);
  const card = machineCard(page, name);

  await card.getByLabel('Add procedure').fill('Oil the rails');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card.getByText('Oil the rails')).toBeVisible();

  for (const note of ['First E2E service', 'Second E2E service']) {
    const procedure = card.getByRole('checkbox').first();
    await procedure.click();
    await expect(procedure).toBeChecked();
    await card.getByRole('button', { name: /Log Checked Maintenance/ }).click();
    const confirm = page.getByRole('dialog');
    await creditMe(confirm);
    await confirm.getByLabel(/notes/i).fill(note);
    await confirm.getByRole('button', { name: /Log Maintenance|Confirm/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(card).toContainText(note);
  }

  // The card carries the newest entry only; the older one is a click away.
  await expect(card).not.toContainText('First E2E service');

  await card.getByRole('button', { name: /History/ }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Second E2E service')).toBeVisible();
  await expect(panel.getByText('First E2E service')).toBeVisible();
});

test('credits the person who did the work, not the one who logged it', async ({ page }) => {
  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addMachine(page, name);
  const card = machineCard(page, name);

  await card.getByLabel('Add procedure').fill('Replace the filter');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  const procedure = card.getByRole('checkbox').first();
  await procedure.click();
  await expect(procedure).toBeChecked();

  // The admin logs work that Sam did.
  await card.getByRole('button', { name: /Log Checked Maintenance/ }).click();
  const confirm = page.getByRole('dialog');
  await confirm.getByLabel('Who did the maintenance?').selectOption({ label: 'Sam Staff' });
  await confirm.getByLabel(/notes/i).fill('Sam swapped the filter');
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await expect(card).toContainText('Sam swapped the filter');
  await expect(card.getByText(/^Completed by Sam Staff · logged by /)).toBeVisible();

  // A second log, by someone outside the team.
  await procedure.click();
  await expect(procedure).toBeChecked();
  await card.getByRole('button', { name: /Log Checked Maintenance/ }).click();
  await confirm.getByLabel('Who did the maintenance?').selectOption({ label: 'Someone else' });
  await expect(confirm.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  await confirm.getByLabel('Their name').fill('Dale from Epson');
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(card.getByText(/^Completed by Dale from Epson · logged by /)).toBeVisible();

  // Both records are stored with who did it and who logged it.
  const saved = (await listDocuments('machines')).find((m) => m.data.name === name)!;
  const history = saved.data.maintenanceHistory as Record<string, unknown>[];
  expect(history).toHaveLength(2);
  const [bySam, byDale] = history;
  expect(bySam).toMatchObject({ completedByName: 'Sam Staff', notes: 'Sam swapped the filter' });
  expect(bySam.completedByUid).toBeTruthy();
  expect(bySam.loggedByUid).toBeTruthy();
  expect(bySam.loggedByUid).not.toBe(bySam.completedByUid);
  expect(byDale).toMatchObject({ completedByName: 'Dale from Epson', completedByUid: '' });
  expect(byDale.loggedByUid).toBe(bySam.loggedByUid);
});

test('search filters machines and reports no matches', async ({ page }) => {
  await page.goto('/maintenance');
  const search = page.getByRole('searchbox', { name: 'Search machines' });

  await search.fill(SEEDED.machine);
  await expect(machineCard(page, SEEDED.machine)).toBeVisible();

  await search.fill('zzz-no-such-machine');
  await expect(page.getByRole('heading', { name: 'No Matching Machines' })).toBeVisible();
});

test.describe('non-admin machine permissions', () => {
  test.use({ storageState: storageStatePath('manager') });

  test('a manager can edit but not delete machines', async ({ page }) => {
    await page.goto('/maintenance');
    const card = machineCard(page, SEEDED.machine);

    await expect(card.getByRole('button', { name: 'Edit machine' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Delete machine' })).toHaveCount(0);
  });
});

test.describe('machine status', () => {
  test('reports a machine down, assigns the repair, and marks it repaired', async ({ page }) => {
    const name = uniqueName(CREATED_PREFIX);
    cleanup.track('machines', name);
    await addMachine(page, name);
    const card = machineCard(page, name);

    // A working machine carries no down pill.
    await expect(card.getByTestId('machine-down-pill')).toHaveCount(0);

    await card.getByRole('button', { name: 'Report down' }).click();
    const reportDialog = page.getByRole('dialog');
    await expect(reportDialog.getByRole('button', { name: 'Report down' })).toBeDisabled();
    await reportDialog.getByLabel('What is wrong?').fill('Spindle will not spin up');
    await reportDialog.getByRole('button', { name: 'Report down' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect(card.getByTestId('machine-down-pill')).toContainText('Down · Unassigned');
    await expect(card).toContainText('Spindle will not spin up');
    await expect(page.getByTestId('nav-machine-alert')).toBeVisible();

    await card.getByRole('button', { name: 'Assign repair' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Sasha Second/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(card.getByTestId('machine-down-pill')).toContainText('Down · Sasha Second');
    await expect(card).toContainText('Repair by');

    await card.getByRole('button', { name: 'Mark repaired' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark repaired' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect(card.getByTestId('machine-down-pill')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Report down' })).toBeVisible();
    await expect(page.getByTestId('nav-machine-alert')).toHaveCount(0);

    // The breakdown was kept, so a report can total the downtime.
    await expect
      .poll(async () => {
        const saved = (await listDocuments('machines')).find((m) => m.data.name === name);
        return saved?.data.downtimeHistory;
      })
      .toEqual([
        expect.objectContaining({
          reason: 'Spindle will not spin up',
          assignedToName: 'Sasha Second',
          repairedByName: 'Ada Admin',
        }),
      ]);
  });

  test.describe('as staff', () => {
    test.use({ storageState: storageStatePath('staff') });

    test('staff can report down and mark repaired but cannot assign', async ({ page }) => {
      const name = uniqueName(CREATED_PREFIX);
      cleanup.track('machines', name);
      // Staff can create machines too; the card is what matters here.
      await addMachine(page, name);
      const card = machineCard(page, name);

      await card.getByRole('button', { name: 'Report down' }).click();
      await page.getByRole('dialog').getByLabel('What is wrong?').fill('Belt snapped');
      await page.getByRole('dialog').getByRole('button', { name: 'Report down' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      await expect(card.getByTestId('machine-down-pill')).toBeVisible();
      await expect(card.getByRole('button', { name: /assign repair/i })).toHaveCount(0);

      await card.getByRole('button', { name: 'Mark repaired' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Mark repaired' }).click();
      await expect(card.getByTestId('machine-down-pill')).toHaveCount(0);
    });
  });
});

test("shows this month's downtime under the machine's History", async ({ page }) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  // A 90-minute repaired breakdown that ended half an hour ago, wholly inside
  // the current month — unless the month is younger than that.
  test.skip(now.getTime() - monthStart.getTime() < 3 * 3_600_000, 'month too young');
  const repairedAt = new Date(now.getTime() - 30 * 60_000);
  const downSince = new Date(repairedAt.getTime() - 90 * 60_000);

  const name = uniqueName(CREATED_PREFIX);
  cleanup.track('machines', name);
  await addDocument('machines', {
    name,
    location: 'E2E Bay',
    notes: '',
    procedures: [],
    maintenanceHistory: [],
    status: 'operational',
    downtimeHistory: [
      {
        downSince,
        repairedAt,
        reason: 'Jammed feeder',
        reportedByName: 'E2E',
        repairedByName: 'E2E',
        assignedToName: '',
      },
    ],
    createdAt: downSince,
    createdByUid: 'e2e',
    createdByName: 'E2E',
    updatedAt: repairedAt,
    updatedByUid: 'e2e',
    updatedByName: 'E2E',
  });

  await page.goto('/maintenance');
  // Not on the card face: History holds it, as the second option.
  await expect(machineCard(page, name).getByTestId('machine-downtime')).toHaveCount(0);
  await machineCard(page, name).getByRole('button', { name: /History/ }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('radio', { name: 'Maintenance log' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await panel.getByRole('radio', { name: 'Downtime' }).click();
  const downtime = panel.getByTestId('machine-downtime');
  const monthName = now.toLocaleString('en-US', { month: 'long' });
  await expect(downtime.getByTestId('machine-downtime-period')).toHaveText(
    `${monthName} ${now.getFullYear()}`,
  );
  await expect(downtime.getByTestId('machine-downtime-hours')).toHaveText('1.5 h down');
  await expect(downtime).toContainText('1 breakdown');
  await expect(downtime).toContainText(`Same figures as the ${monthName} ${now.getFullYear()} report.`);

  await expect(downtime.getByRole('listitem')).toHaveCount(1);
  await expect(downtime).toContainText('Jammed feeder');
  await expect(downtime).toContainText('1.5 h');

  // A machine with no breakdown says so, for the same period.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await machineCard(page, SEEDED.machine).getByRole('button', { name: /History/ }).click();
  await panel.getByRole('radio', { name: 'Downtime' }).click();
  await expect(panel.getByTestId('machine-downtime-hours')).toHaveText('No downtime');
});
