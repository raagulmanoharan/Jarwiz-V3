import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium, firefox } = createRequire(import.meta.url)('playwright');
const managed = process.env.JARWIZ_TEST_MANAGED === '1';
const dataDir = managed ? await mkdtemp(join(tmpdir(), 'jarwiz-e2e-')) : undefined;
let server;
async function startServer(port = 0) {
  const child = spawn(process.execPath, ['dist/index.js'], {
    cwd: fileURLToPath(new URL('../apps/server/', import.meta.url)),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', JARWIZ_ORIGIN: '',
      JARWIZ_BOARD_DIR: dataDir, JARWIZ_CHAT_DEMO: '1', ANTHROPIC_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  server = child;
  let output = '';
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error('Test server exited with ' + code)));
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const ready = /listening on port (\d+)/.exec(output);
      if (ready) resolve(Number(ready[1]));
    });
  });
}
async function stopServer() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
}
const engine = process.env.JARWIZ_BROWSER === 'firefox' ? firefox : chromium;
let browser;
const role = (page, element, name) => page.getByRole(element, { name, exact: true });
const button = (page, name) => role(page, 'button', name);
const input = (page, name) => role(page, 'textbox', name);
const seen = (page, value) => page.getByText(value, { exact: true }).waitFor({ state: 'visible' });
const cards = (page) => page.locator('[data-jz-card]');

async function createText(page, title, body) {
  await button(page, 'Write').click();
  await input(page, 'Card title').fill(title);
  await page.locator('.jz-lean-card .ProseMirror').fill(body);
  await button(page, 'Done').click();
  await role(page, 'region', title).waitFor();
  await seen(role(page, 'region', title), body);
}

async function send(page, text) {
  await input(page, 'Board message').fill(text);
  await input(page, 'Board message').press('Enter');
}

const errors = [];
function diagnostics(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', event => {
    if (event.type() === 'error') console.error('Browser:', event.text().slice(0, 180));
  });
}
const checkpoints = [];
function checkpoint(name) { checkpoints.push(name); console.log('PASS ' + name); }
try {
  const port = managed ? await startServer() : 0;
  const origin = managed ? 'http://127.0.0.1:' + port : process.env.JARWIZ_TEST_URL ?? 'http://localhost:5173';
  browser = await engine.launch({ executablePath: process.env.JARWIZ_CHROMIUM });
  const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const a = await owner.newPage();
  a.setDefaultTimeout(12000);
  diagnostics(a);
  await a.goto(origin);
  await role(a, 'heading', 'Empty board').waitFor();
  await createText(a, 'Grounding', 'Initial text');
  await createText(a, 'Open questions', 'What should we try first?');
  checkpoint('Write creates editable notes on the canvas');
  const sidebar = button(a, 'Toggle workspaces');
  await sidebar.click();
  assert.equal(await sidebar.getAttribute('aria-expanded'), 'false');
  assert.equal(await role(a, 'navigation', 'Workspaces and boards').count(), 0);
  await button(a, 'Jarwiz settings').click();
  const settings = role(a, 'dialog', 'Jarwiz settings');
  await role(settings, 'combobox', 'Appearance').selectOption('light');
  assert.equal(await a.locator('html').getAttribute('data-theme'), 'light');
  await role(settings, 'combobox', 'Appearance').selectOption('dark');
  await button(settings, 'OpenAI API key').click();
  await button(role(a, 'dialog', 'OpenAI API key'), 'Close').click();
  await button(settings, 'Edit display name').click();
  await input(a, 'Name').fill('Maya');
  await button(a, 'Save').click();
  await sidebar.click();
  await role(a, 'navigation', 'Workspaces and boards').waitFor();
  checkpoint('Collapsed sidebar keeps appearance, display name and AI settings accessible');
  await send(a, 'A message on this board.');
  await seen(a, 'A message on this board.');
  await input(a, 'Board message').fill('draft kept across the panel');
  await button(a, 'Comments on Grounding').click();
  await input(a, 'Write a comment').fill('An anchored thread.');
  await button(a, 'Post comment').click();
  await seen(a, 'An anchored thread.');
  await input(a, 'Write a reply').fill('A follow-up.');
  await button(a, 'Post comment').click();
  await seen(a, 'A follow-up.');
  await button(a, 'Resolve').click();
  await seen(a, 'Resolved by Maya');
  await button(a, 'Reopen').click();
  await input(a, 'Write a reply').waitFor();
  await button(a, 'Back to board chat').click();
  assert.equal(await input(a, 'Board message').inputValue(), 'draft kept across the panel');
  const chatToggle = button(a, 'Toggle board chat');
  const activityToggle = button(a, 'Toggle Workspace Channel');
  await activityToggle.click();
  await input(a, 'Board message').waitFor();
  await button(a, 'Hide chat panel').click();
  await role(a, 'complementary', 'Workspace Channel').waitFor();
  assert.equal(await a.evaluate(() => document.activeElement?.id), 'board-chat-toggle');
  await a.reload();
  assert.equal(await chatToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await activityToggle.getAttribute('aria-expanded'), 'true');
  await chatToggle.click();
  await button(a, 'Hide Workspace Channel').click();
  await seen(a, 'A message on this board.');
  assert.equal(await input(a, 'Board message').inputValue(), 'draft kept across the panel');
  checkpoint('Chat and activity collapse independently and restore panel states and chat drafts after reload');
  await button(a, 'Reference card').click();
  await button(a, 'Grounding').click();
  await send(a, '@Jarwiz Suggest a clearer title.');
  await activityToggle.click();
  const localRun = role(a, 'article', 'Suggest a clearer title.');
  await seen(localRun, 'Completed');
  assert.deepEqual(await localRun.locator('[data-kind="assigned"] strong').allTextContents(), ['Builder', 'Research', 'Design']);
  await seen(localRun, 'Demo decision. Keep the change focused and send it for review.');
  await input(a, 'Board message').waitFor();
  await button(a, 'Hide Workspace Channel').click();
  await button(a, 'Apply edit').waitFor({ timeout: 16000 });
  assert.equal(await cards(a).count(), 2);
  await button(a, 'Apply edit').click();
  await role(a, 'region', 'Grounding · reviewed').waitFor();
  await seen(a, 'Applied by Maya');
  assert.equal(await cards(a).count(), 2);
  checkpoint('The Workspace Channel records team activity and the demo edit waits for Apply');
  const homeBoard = await a.locator('.jz-board-path h1').textContent();
  await button(a, 'New board in Personal workspace').click();
  await input(a, 'Board name').fill('Team planning');
  await button(a, 'Save').click();
  await role(a, 'heading', 'Team planning').waitFor();
  assert.equal(await activityToggle.getAttribute('aria-expanded'), 'false');
  await activityToggle.click();
  const otherBoardRun = role(a, 'article', 'Suggest a clearer title.');
  await seen(otherBoardRun, 'Completed');
  await button(otherBoardRun, homeBoard).click();
  await role(a, 'heading', homeBoard).waitFor();
  assert.equal(await activityToggle.getAttribute('aria-expanded'), 'false');
  checkpoint('Workspace Channel shows team runs from other boards in the workspace');
  await button(a, 'Share').click();
  await button(a, 'Create invitation link').click();
  const invitation = input(a, 'Board invitation');
  await invitation.waitFor({ timeout: 16000 });
  const invite = await invitation.inputValue();
  const id = new URL(invite).searchParams.get('board');
  assert.ok(id);
  await button(a, 'Close share').click();
  await role(a, 'group', 'People here: Maya').waitFor({ timeout: 16000 });
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const b = await guest.newPage();
  b.setDefaultTimeout(12000);
  diagnostics(b);
  await b.goto(invite);
  await input(b, 'Your name').fill('Leo');
  await button(b, 'Save').click();
  await role(b, 'region', 'Grounding · reviewed').waitFor({ timeout: 16000 });
  assert.ok(!b.url().includes('#'));
  await seen(b, 'Applied by Maya');
  await b.mouse.move(650, 440);
  await a.mouse.move(620, 370);
  await a.getByRole('img', { name: 'Leo', exact: true }).waitFor();
  await b.getByRole('img', { name: 'Maya', exact: true }).waitFor();
  checkpoint('Invited browser joins the same canvas with live presence and history');

  await send(b, 'Leo is here.');
  await seen(a, 'Leo is here.');
  await createText(b, 'Guest card', 'Shared from Leo');
  await role(a, 'group', 'Zoom controls').waitFor();
  await button(a, 'Fit board').click();
  await button(b, 'Fit board').click();
  const shared = role(a, 'region', 'Guest card');
  await shared.waitFor();
  await seen(shared, 'Shared from Leo');
  await button(b, 'Comments on Guest card').click();
  await input(b, 'Write a comment').fill('Review this with Maya.');
  await button(b, 'Post comment').click();
  await seen(b, 'Review this with Maya.');
  await button(a, 'Comments on Guest card').click();
  await a.getByRole('button', { name: /Review this with Maya/ }).click();
  await input(a, 'Write a reply').fill('Maya reviewed.');
  await button(a, 'Post comment').click();
  await seen(b, 'Maya reviewed.');
  if (engine === chromium) {
    await owner.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await button(a, 'Copy thread link').click();
    const threadLink = await a.evaluate(() => navigator.clipboard.readText());
    assert.equal(new URL(threadLink).searchParams.get('board'), id);
    assert.ok(new URL(threadLink).searchParams.get('thread'));
    await b.goto(threadLink);
    await seen(b, 'Maya reviewed.');
    await button(b, 'Fit board').click();
  }
  checkpoint('Two people edit the same board, exchange chat, and reply to a card thread');

  await button(a, 'Edit Guest card').click();
  await button(b, 'Edit Guest card').click();
  const writerA = a.locator('.jz-lean-card .ProseMirror');
  const writerB = b.locator('.jz-lean-card .ProseMirror');
  await writerA.press('Control+End');
  await a.keyboard.insertText(' · Maya');
  await writerB.getByText(/· Maya/).waitFor();
  await writerB.press('Control+End');
  await b.keyboard.insertText(' · Leo');
  await writerA.getByText(/· Leo/).waitFor();
  await button(a, 'Done').click();
  await button(b, 'Done').click();
  await seen(b, 'Shared from Leo · Maya · Leo');
  for (const page of [a, b]) {
    const toggle = button(page, 'Back to board chat');
    if (await toggle.isVisible()) await toggle.click();
  }
  await button(a, 'Fit board').click();
  await a.waitForTimeout(260);
  if (process.env.JARWIZ_SCREENSHOT) await a.screenshot({ path: process.env.JARWIZ_SCREENSHOT });
  checkpoint('Two people coedit the same Text card and preserve both contributions');

  await send(b, '@Jarwiz Create a team summary card.');
  await activityToggle.click();
  const sharedRun = role(a, 'article', 'Create a team summary card.');
  await seen(sharedRun, 'Completed');
  assert.deepEqual(await sharedRun.locator('[data-kind="assigned"] strong').allTextContents(), ['Builder', 'Research', 'Design']);
  await seen(sharedRun, 'Demo decision. Keep the change focused and send it for review.');
  await button(a, 'Hide Workspace Channel').click();
  await button(a, 'Add to board').waitFor();
  const raw = await (await owner.request.get(origin + '/api/boards/' + id)).json();
  const proposal = raw.state.messages.findLast((entry) => entry.proposal?.action === 'add');
  assert.ok(proposal);
  const applyUrl = origin + '/api/boards/' + id + '/action';
  const apply = {
    headers: { Origin: origin },
    data: { id: randomUUID(), type: 'apply', messageId: proposal.id, point: { x: 330, y: 780 } },
  };
  const results = await Promise.all([owner.request.post(applyUrl, apply), owner.request.post(applyUrl, apply)]);
  assert.ok(results.every((result) => result.ok()));
  await button(a, 'Fit board').click();
  await role(a, 'region', 'Draft').waitFor();
  assert.equal(await role(a, 'region', 'Draft').count(), 1);
  const saved = (await results[1].json()).messages.find((entry) => entry.id === proposal.id);
  assert.equal(saved.applied.author.name, 'Maya');
  checkpoint('Concurrent retries apply one shared proposal atomically');


  if (managed) {
    await stopServer();
    await startServer(port);
    await a.reload();
    await b.reload();
    await button(a, 'Fit board').click();
    await button(b, 'Fit board').click();
    await seen(a, 'Shared from Leo · Maya · Leo');
    await seen(b, 'Leo is here.');
    await role(a, 'region', 'Draft').waitFor();
    if (await button(b, 'Back to board chat').isVisible()) await button(b, 'Back to board chat').click();
    await button(b, 'Comments on Guest card').click();
    await b.getByRole('button', { name: /Review this with Maya/ }).click();
    await seen(b, 'Maya reviewed.');
    await button(b, 'Back to board chat').click();
    await button(b, 'Toggle Workspace Channel').click();
    await seen(role(b, 'article', 'Create a team summary card.'), 'Completed');
    checkpoint('Acknowledged canvas, chat, comments, proposal, and team activity survive a server restart');
  }
  const unauthenticated = await browser.newContext();
  const req = await unauthenticated.request.get(origin + '/api/boards/' + id);
  assert.ok([403, 404].includes(req.status()));
  const access = await owner.request.post(origin + '/api/boards/' + id + '/invite', {
    headers: { Origin: 'https://example.com' }, data: {},
  });
  assert.equal(access.status(), 403);
  await button(a, 'Share').click();
  await button(a, 'Manage guest access').click();
  await button(a, 'Revoke guest access').click();
  await seen(a, 'Guest access revoked.');
  await b.getByText('Access to this board has ended.', { exact: true }).first().waitFor();
  assert.equal((await guest.request.get(origin + '/api/boards/' + id)).status(), 403);
  assert.equal((await guest.request.get(origin + '/api/boards/' + id + '/team-activity')).status(), 403);
  checkpoint('Board data is scoped and revocation ends the guest session');
  assert.deepEqual(errors, []);
} catch (error) {
  console.error('Failed after', checkpoints, error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stopServer();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
}
