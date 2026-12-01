import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'jarwiz-ideation-'));
let server;
let browser;
let logs = '';
let currentPort = 0;
let boardDirectory = directory;
const origin = () => 'http://127.0.0.1:' + currentPort;
async function start() {
  server = spawn(process.execPath, ['dist/index.js'], {
    cwd: fileURLToPath(new URL('../apps/server/', import.meta.url)),
    env: { ...process.env, PORT: String(currentPort), HOST: '127.0.0.1', JARWIZ_ORIGIN: '', JARWIZ_CHAT_DEMO: '1',
      JARWIZ_BOARD_DIR: boardDirectory, OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { logs = (logs + chunk).slice(-8000); });
  const [line] = await Promise.race([once(server.stdout, 'data'), once(server, 'exit')]);
  assert.ok(line, 'The app did not start.');
  currentPort = Number(/listening on port (\d+)/.exec(String(line))?.[1]);
  assert.ok(currentPort);
}
async function stop(signal) {
  if (server?.exitCode === null && server.signalCode === null) { const closed = once(server, 'exit'); server.kill(signal); await closed; }
}

const role = (page, type, name) => page.getByRole(type, { name, exact: true });
const button = (page, label) => role(page, 'button', label);
const field = (page, label) => role(page, 'textbox', label);
const card = (page, title) => role(page, 'region', title);
const see = (page, text) => page.getByText(text, { exact: true }).waitFor();
const errors = [];
const passed = (description) => console.log('PASS ' + description);
function inspect(page) {
  page.setDefaultTimeout(14000);
  page.on('pageerror', (error) => errors.push(error.message));
}
async function send(page, text) {
  await field(page, 'Board message').fill(text);
  await button(page, 'Send message').click();
}
async function check(context, room, condition) {
  const deadline = Date.now() + 14000;
  while (Date.now() < deadline) {
    const response = await context.request.get(origin() + '/api/boards/' + room);
    assert.ok(response.ok(), 'The saved board is accessible.');
    const state = await response.json();
    if (condition(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Saved board did not reach the expected state.');
}

try {
  await start();
  browser = await chromium.launch({ executablePath: process.env.JARWIZ_CHROMIUM });
  const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const a = await owner.newPage(); inspect(a);
  await a.goto(origin());
  await button(a, 'Write').click();
  await card(a, 'Text').locator('.ProseMirror').fill('People struggle to find help with small repairs.');
  await field(a, 'Card title').fill('Repair concept');
  assert.equal(await field(a, 'Card title').inputValue(), 'Repair concept');
  await button(a, 'Done').click();
  await button(a, 'Fit board').click();
  await card(a, 'Repair concept').waitFor();
  await button(a, 'Ask Jarwiz about Repair concept').click();
  await send(a, 'Expand this into a concept.');
  const question = role(a, 'region', 'Who should this concept serve first?');
  await question.waitFor();
  await card(a, 'Repair concept').getByRole('heading', { name: 'Concept', exact: true }).waitFor();
  passed('A local draft becomes a shared board on first use. Jarwiz expands it and raises a decision.');

  await button(a, 'Share').click();
  await button(a, 'Create invitation link').click();
  const invitation = field(a, 'Board invitation'); await invitation.waitFor();
  const url = await invitation.inputValue();
  const room = new URL(url).searchParams.get('board');
  assert.ok(room); await button(a, 'Close share').click();
  const guest = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const b = await guest.newPage(); inspect(b);
  await b.goto(url); await field(b, 'Your name').fill('Leo'); await button(b, 'Save').click();
  await card(b, 'Repair concept').waitFor();
  await button(question, 'Research this').click();
  await see(a, 'Demo research shows how an evidence brief appears on the board. Connect an API key to search the web.');
  const decision = (await check(owner, room, ({ ideation }) => !!ideation.decisions[0]?.evidence?.length)).ideation.decisions[0];
  assert.equal(decision.evidence.length, 1);
  await question.getByRole('radio', { name: /Homeowners/ }).check();
  await role(b, 'region', 'Who should this concept serve first?').locator('input[type=radio]:checked').waitFor();
  assert.equal(await role(b, 'region', 'Who should this concept serve first?').getByRole('radio', { name: /Homeowners/ }).isChecked(), true);
  await button(question, 'Save decision').click();
  await see(b, 'Chosen by You');
  const settled = await check(owner, room, ({ ideation }) => ideation.tasks.some((task) => task.mode === 'decision' && task.status === 'completed'));
  assert.equal(settled.ideation.tasks.filter((task) => task.mode === 'decision').length, 1);
  passed('Decision drafts and attributed answers reach a second person. A saved choice updates the card once.');

  await button(a, 'Fit board').click(); await button(b, 'Fit board').click();
  await button(a, 'Edit Repair concept').click(); await button(b, 'Edit Repair concept').click();
  const richA = card(a, 'Repair concept').locator('.ProseMirror');
  const richB = card(b, 'Repair concept').locator('.ProseMirror');
  await richA.press('Control+End'); await a.keyboard.insertText(' — owner');
  await richB.getByText(/— owner/).waitFor();
  await richB.press('Control+Home'); await b.keyboard.insertText('Guest note: ');
  await richA.getByText(/Guest note/).waitFor();
  await button(card(a, 'Repair concept'), 'Done').click(); await button(card(b, 'Repair concept'), 'Done').click();
  passed('Two browsers coedit the same Text card using the shared document.');

  await button(a, 'Ask Jarwiz about Repair concept').click();
  await send(a, 'Make this more visual.');
  await see(a, 'Created a demo visual of the journey.');
  await card(a, 'Repair concept').locator('.wf').waitFor();
  const fileChooser = a.waitForEvent('filechooser'); await button(a, 'Add reference').click();
  await (await fileChooser).setFiles({ name: 'reference.md', mimeType: 'text/markdown', buffer: Buffer.from('Reference: display available repair times.') });
  await check(owner, room, ({ ideation }) => Object.values(ideation.families).some(({ chosen }) => chosen.title === 'reference.md'));
  await button(a, 'Fit board').click();
  await card(a, 'reference.md').waitFor();
  const tools = role(a, 'group', 'Canvas tools');
  assert.deepEqual(await tools.getByRole('button').allTextContents(), ['', '', 'Write', 'Reference', 'Prototype']);
  const composer = field(a, 'Board message');
  await composer.fill('Keep this draft while I check the activity.');
  await button(a, 'Toggle Workspace Channel').click();
  await button(a, 'Hide chat panel').click();
  await button(tools, 'Create prototype').click();
  assert.equal(await composer.inputValue(), 'Keep this draft while I check the activity.');
  await button(a, 'Hide Workspace Channel').click();
  await composer.clear();
  await button(tools, 'Create prototype').click();
  const starter = 'Create a clickable prototype using the ideas and references on this board.';
  await a.waitForFunction((text) => document.querySelector('textarea[aria-label="Board message"]')?.value === text, starter);
  assert.equal(await card(a, 'Booking prototype').count(), 0);
  await composer.press('Enter');
  await see(a, 'Demo prototype ready. Try the booking flow on the canvas.');
  await button(a, 'Fit board').click();
  await button(b, 'Fit board').click();
  await card(b, 'Booking prototype').waitFor();
  const prototype = card(a, 'Booking prototype');
  await button(prototype, 'Try prototype').click();
  assert.equal(await prototype.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  await button(prototype, 'Open larger preview').click();
  const frame = card(a, 'Variations').frameLocator('iframe');
  await button(frame, 'Start booking').click();
  await role(frame, 'heading', 'Choose a time').waitFor();
  await button(frame, 'Preview booking').click();
  await role(frame, 'heading', 'Booking preview').waitFor();
  await button(card(a, 'Variations'), 'Close variations').click();
  passed('Prototype opens the right-hand chat, preserves drafts, and creates a clickable preview when sent.');

  await button(a, 'Ask Jarwiz about Booking prototype').click();
  await send(a, 'Give me three variations with different navigation.');
  await see(a, 'Created 3 demo variations for comparison.');
  const familyId = await prototype.getAttribute('data-jz-card');
  assert.ok(familyId);
  const before = await check(owner, room, ({ ideation }) => ideation.families[familyId]?.count === 3);
  assert.equal(before.ideation.families[familyId].chosenId, familyId);
  await button(a, 'Show variations for Booking prototype').click();
  const panel = card(a, 'Variations');
  await button(panel, 'Guided flow').click();
  assert.equal(await card(b, 'Variations').count(), 0);
  const shapeCount = await a.locator('[data-jz-card]').count();
  const guestFit = await b.locator('.jz-lean-zoom').innerText();
  await button(panel, 'Compare').click();
  assert.equal(await panel.locator('.jz-variant-preview').count(), 2);
  await button(panel, 'Use this variation').click();
  await card(b, 'Guided flow').waitFor();
  assert.equal(await b.locator('.jz-lean-zoom').innerText(), guestFit);
  assert.equal(await a.locator('[data-jz-card]').count(), shapeCount);
  await button(panel, 'Make a variation').click();
  await panel.getByText('Forked from Guided flow · revision 0', { exact: true }).waitFor();
  await button(panel, 'Comments').click();
  await field(a, 'Write a comment').fill('Keep this as a separate experiment.');
  await button(a, 'Post comment').click();
  await see(a, 'Keep this as a separate experiment.');
  await button(a, 'Back to board chat').click();
  await button(panel, 'Close variations').click();
  await button(a, 'Ask Jarwiz about Guided flow').click();
  await a.locator('.jz-draft-reference').getByText('Guided flow', { exact: true }).waitFor();
  await send(a, 'Tweak the booking button.');
  const latest = await check(owner, room, ({ ideation }) => ideation.tasks.some((task) => task.request === 'Tweak the booking button.' && task.status === 'completed'));
  const current = latest.ideation.families[familyId];
  assert.equal(current.count, 4);
  assert.equal(current.chosen.revision, 1);
  assert.notEqual(latest.state.threads.at(-1).card.cardId, current.chosenId);
  passed('Alternatives collapse by default, reveal locally, compare, fork, and change the shared representative. Tweaks are revisions.');

  const asset = current.chosen.prototype;
  const unauthenticated = await browser.newContext();
  assert.equal((await unauthenticated.request.get(origin() + `/api/boards/${room}/ideas/assets/${asset}`)).status(), 403);
  await unauthenticated.close();
  const dataFile = join(directory, 'backup.sqlite');
  const backup = (action, dest) => spawnSync(process.execPath,
    [fileURLToPath(new URL('./board-backup.mjs', import.meta.url)), action, room, dest, dataFile], { encoding: 'utf8' });
  const savedBackup = backup('save', directory);
  assert.equal(savedBackup.status, 0, savedBackup.stderr);
  await stop();
  boardDirectory = join(directory, 'restored');
  const restored = backup('restore', boardDirectory);
  assert.equal(restored.status, 0, restored.stderr);
  await start();
  await a.reload(); await b.reload();
  await button(a, 'Fit board').click(); await button(b, 'Fit board').click();
  await card(a, 'Guided flow').waitFor(); await card(b, 'Guided flow').waitFor();
  const after = await check(owner, room, ({ ideation }) => ideation.families[familyId]?.count === 4);
  const request = after.ideation.tasks.find(({ request }) => request === 'Tweak the booking button.');
  assert.equal(request.status, 'completed');
  const repeated = await owner.request.post(origin() + `/api/boards/${room}/ideas/task`, {
    data: { messageId: request.promptId }, headers: { Origin: origin() },
  });
  assert.equal(repeated.status(), 202);
  assert.equal((await repeated.json()).attempt, request.attempt);
  assert.ok(after.ideation.decisions.some((item) => item.answer?.values[0]?.choices?.includes('Homeowners')));
  assert.ok(after.state.threads.some((item) => item.notes[0]?.text === 'Keep this as a separate experiment.'));
  assert.deepEqual(errors, []);
  passed('A live SQLite backup restores shared writing, decisions, variants, comments, tasks, and protected assets.');
  const pending = randomUUID();
  const api = origin() + `/api/boards/${room}`;
  const headers = { Origin: origin() };
  const queuedMessage = await owner.request.post(api + '/action', { headers,
    data: { id: pending, type: 'message', text: 'Research restart recovery.', ask: true } });
  assert.ok(queuedMessage.ok());
  const accepted = await owner.request.post(api + '/ideas/task', { headers, data: { messageId: pending, mode: 'research' } });
  assert.equal(accepted.status(), 202);
  assert.equal((await accepted.json()).status, 'queued');
  await stop('SIGKILL');
  await start();
  const recovered = await check(owner, room, ({ ideation }) => ideation.tasks.some((task) => task.id === pending && task.status === 'completed'));
  assert.equal(recovered.state.messages.filter((message) => message.replyTo === pending).length, 1);
  const recoveredTask = recovered.ideation.tasks.find((task) => task.id === pending);
  assert.ok(recoveredTask.attempt >= 2, 'The interrupted task was executed again after restart.');
  assert.equal(recoveredTask.results.length, 1);
  passed('An accepted task interrupted by a process exit resumes and publishes once.');
  if (process.env.JARWIZ_IDEATION_SCREENSHOT) await a.screenshot({ path: process.env.JARWIZ_IDEATION_SCREENSHOT });
} catch (error) {
  console.error(logs, errors);
  if (process.env.JARWIZ_IDEATION_DEBUG) for (const page of browser?.contexts().flatMap((context) => context.pages()) ?? []) {
    console.error((await page.locator('body').innerText()).slice(0, 2400));
  }
  throw error;
} finally {
  await browser?.close(); await stop(); await rm(directory, { recursive: true, force: true });
}
