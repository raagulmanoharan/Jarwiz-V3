import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const origin = process.env.JARWIZ_TEST_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: process.env.JARWIZ_CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
const button = (name) => page.getByRole('button', { name, exact: true });
const region = (name) => page.getByRole('region', { name, exact: true });
const body = ' # Project\n\n- [x] Prepare\n- [ ] Review'.trim();
const code = '  <script>window.didRun = true</script>\n';
const old = [
  { id: 'document:document', typeName: 'document', name: '', gridSize: 10, meta: {} },
  { id: 'page:page', typeName: 'page', name: 'Page 1', index: 'a1', meta: {} },
];
for (const [type, id, index, x, y, props] of [
  ['doc-card', 'doc', 'a1', 30, 80, { title: 'Planning', text: body, sourcePdfId: '' }],
  ['note-card', 'sticky', 'a2', 450, 90, { text: 'Old sticky', color: '#fffaae' }],
  ['table-card', 'table', 'a3', 30, 320, { columns: ['Name', 'Detail'], rows: [['A | B', ''], ['C', 'Back\\slash']] }],
  ['prototype-card', 'prototype', 'a4', 450, 340, { title: 'Prototype', html: code }],
]) {
  old.push({ id: 'shape:' + id, typeName: 'shape', type, index, x, y, rotation: 0, opacity: 1, isLocked: false,
    parentId: 'page:page', meta: {}, props: { w: 320, h: 198, ...props } });
}
try {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/favicon.svg');
  await page.evaluate(async (records) => {
    localStorage.setItem('jz-boards-v1', JSON.stringify([{ id: 'legacy', name: 'Existing work', isNew: false, createdAt: 123 }]));
    localStorage.setItem('jz-active-board', 'legacy');
    const r = indexedDB.open('TLDRAW_DOCUMENT_v2jarwiz-pdf-v2', 4);
    r.onupgradeneeded = () => ['records', 'schema', 'session_state', 'assets'].forEach((name) => r.result.createObjectStore(name));
    const db = await new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = reject; });
    const tx = db.transaction('records', 'readwrite');
    for (const record of records) tx.objectStore('records').put(record, record.id);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = reject; });
    db.close();
  }, old);
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Existing work' }).waitFor();
  await button('Fit board').click();
  await region('Planning').waitFor();
  await region('Old sticky').waitFor();
  await region('Table').getByText('A | B', { exact: true }).waitFor();
  assert.equal(await region('Table').locator('td').count(), 4);
  assert.equal(await region('Prototype').locator('pre').textContent(), code);
  assert.equal(await page.evaluate(() => window.didRun), undefined);
  await region('Planning').getByRole('checkbox', { name: 'Review' }).check();
  await button('Edit Table').click();
  const cell = region('Table').locator('.ProseMirror td').first();
  await cell.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('!');
  await button('Done').click();
  await region('Table').getByText('A | B!', { exact: true }).waitFor();
  await page.waitForTimeout(430);
  await page.reload();
  await button('Fit board').click();
  assert.equal(await region('Planning').getByRole('checkbox', { name: 'Review' }).isChecked(), true);
  await region('Table').getByText('A | B!', { exact: true }).waitFor();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download legacy board/ }).click();
  const downloaded = await download;
  const reader = await downloaded.createReadStream();
  const chunks = [];
  for await (const chunk of reader) chunks.push(chunk);
  const archive = JSON.parse(Buffer.concat(chunks).toString());
  assert.equal(archive.boards[0].records.find((record) => record.id === 'shape:table').type, 'table-card');
  assert.equal(archive.boards[0].records.find((record) => record.id === 'shape:doc').props.text, body);
  console.log('PASS legacy sticky, checklist, table and prototype source convert with original bytes recoverable');
  await button('Toggle workspaces').click();
  await page.getByRole('navigation', { name: 'Workspaces and boards' }).locator('input[type=file]').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{invalid') });
  await page.getByRole('alert').filter({ hasText: 'That file is not readable as JSON.' }).waitFor();
  await page.getByRole('heading', { name: 'Existing work', exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Workspaces and boards' }).locator('input[type=file]').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)) });
  await page.getByRole('heading', { name: 'Existing work (2)' }).waitFor();
  await button('Fit board').click();
  await region('Table').getByText('A | B', { exact: true }).waitFor();
  await button('New workspace').click();
  await page.getByRole('textbox', { name: 'Workspace name' }).fill('Quarterly work');
  await button('Save').click();
  await button('New board in Quarterly work').click();
  await page.getByRole('textbox', { name: 'Board name' }).fill('Release plan');
  await button('Save').click();
  await page.getByRole('heading', { name: 'Empty board' }).waitFor();
  await page.goBack();
  await page.getByRole('heading', { name: 'Existing work (2)' }).waitFor();
  await page.route('**/api/**', (route) => route.abort());
  await region('Planning').waitFor();
  await page.getByRole('textbox', { name: 'Board message' }).fill('Saved locally with the API offline.');
  await page.getByRole('textbox', { name: 'Board message' }).press('Enter');
  await page.getByText('Saved locally with the API offline.', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS additive backup import, workspace creation and stable browser history at desktop 1024 × 768');
} finally {
  await browser.close();
}
