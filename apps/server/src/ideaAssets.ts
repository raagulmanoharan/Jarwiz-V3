import { fileTypeFromBuffer } from 'file-type';
import sanitizeHtml from 'sanitize-html';
import { BoardError, CARD_BODY_LIMIT, MAX_ASSET_BYTES } from '@jarwiz/shared';
import type { Asset, Content } from './ideas.js';

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function readReference(file: File) {
  if (!file.size || file.size > MAX_ASSET_BYTES) throw new BoardError(413, 'Select a nonempty reference up to 8 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.slice(0, 180) || 'Reference';
  const mime = (await fileTypeFromBuffer(bytes).catch(() => undefined))?.mime;
  if (mime && imageTypes.has(mime)) return { name, bytes, mediaType: mime, text: '' };
  if (mime === 'application/pdf') {
    let text = '';
    let warning: string | undefined;
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loading = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true });
    try {
      const pdf = await loading.promise;
      const pages = Math.min(pdf.numPages, 30);
      for (let i = 1; i <= pages && text.length < CARD_BODY_LIMIT; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const lines = content.items.flatMap((item) => 'str' in item ? [item.str + (item.hasEOL ? '\n' : ' ')] : []).join('').trim();
        if (lines) text += `## Page ${i}\n\n${lines}\n\n`;
        else warning = 'Some pages had no extractable text. Download the original to see the full PDF.';
        page.cleanup();
      }
      if (pages < pdf.numPages || text.length >= CARD_BODY_LIMIT) warning = 'Text extraction was limited. The original PDF is available.';
    } catch { warning = 'Text could not be extracted. The original PDF is available.'; }
    finally { await loading.destroy(); }
    return { name, bytes, mediaType: mime, text: text.trim().slice(0, CARD_BODY_LIMIT), warning };
  }
  if (!mime && /\.(txt|md|markdown)$/i.test(name)) {
    let decoded: string;
    try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new BoardError(400, 'This document must be UTF-8 text.'); }
    if (decoded.includes('\0')) throw new BoardError(400, 'This document must be UTF-8 text.');
    return { name, bytes, mediaType: 'text/plain', text: decoded.slice(0, CARD_BODY_LIMIT),
      warning: decoded.length > CARD_BODY_LIMIT ? 'The card shows an excerpt. Download the original to read the rest.' : undefined };
  }
  throw new BoardError(400, 'Add a PNG, JPEG, WebP, PDF, Markdown, or text file.');
}

export function assetAsData(asset: Asset) {
  return 'data:' + asset.mediaType + ';base64,' + Buffer.from(asset.bytes).toString('base64');
}

export interface PrototypeOutput { title: string; summary: string; html: string; css: string }

export const prototypeInstructions = `
Return HTML and CSS for a visually finished, self-contained prototype with simulated data.
Use semantic HTML forms, buttons, and accessible labels. No JavaScript, markup event handlers, links, inline styles, external dependencies, or network calls.
Use <section data-screen="home"> as the first screen. Each additional screen uses a separate sibling section with a unique data-screen name.
Use <button data-go="name"> to show a screen, data-toggle="element-id" to toggle an element with that id, and <form data-go="name"> to submit locally. Other local forms can use data-feedback="element-id" to show a message in the referenced element. Hide that message initially with hidden.
Reference an available image with <img src="asset:ID" alt="description"> if it should appear. Use CSS classes for layout and styling. Add a clear visual hierarchy and a useful sample flow.
`;

const previewScript = `
const screens = Array.from(document.querySelectorAll('section[data-screen]'));
function go(id) {
  const next = screens.find(screen => screen.dataset.screen === id);
  if (!next) return;
  for (const screen of screens) screen.hidden = screen !== next;
  window.scrollTo(0, 0);
  next.setAttribute('tabindex', '-1');
  next.focus();
}
for (const [index, screen] of screens.entries()) screen.hidden = index !== 0;
function submitSample(form) {
  if (!form.reportValidity()) return;
  if (form.dataset.go) go(form.dataset.go);
  const message = document.getElementById(form.dataset.feedback || '');
  if (message) message.hidden = false;
}
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.go) { event.preventDefault(); go(button.dataset.go); }
  if (button.dataset.toggle) {
    event.preventDefault();
    const target = document.getElementById(button.dataset.toggle);
    if (target) { target.hidden = !target.hidden; button.setAttribute('aria-expanded', String(!target.hidden)); }
    return;
  }
  // A sandboxed form cannot submit. Handle its sample interaction in the preview.
  if (button.type === 'submit' && button.form) { event.preventDefault(); submitSample(button.form); }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || event.target.tagName !== 'INPUT' || !event.target.form) return;
  event.preventDefault(); submitSample(event.target.form);
});
document.addEventListener('submit', event => { event.preventDefault(); submitSample(event.target); });`;

export function prototypeDocument(output: PrototypeOutput, lookup: (id: string) => Asset | undefined) {
  const embedded = new Map<string, string>();
  let total = 0;
  const screens = new Set<string>();
  const destinations = new Set<string>();
  const body = sanitizeHtml(output.html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags.filter((tag) => tag !== 'a'), 'button', 'img', 'form', 'label', 'input', 'select', 'option', 'textarea', 'details', 'summary'],
    allowedAttributes: {
      '*': ['id', 'class', 'role', 'hidden', 'aria-label', 'aria-live', 'aria-describedby'],
      section: ['data-screen'], button: ['type', 'data-go', 'data-toggle'], form: ['data-go', 'data-feedback'],
      label: ['for'], input: ['id', 'name', 'type', 'value', 'placeholder', 'required', 'checked', 'min', 'max'],
      select: ['id', 'name', 'required'], option: ['value', 'selected'], textarea: ['id', 'name', 'placeholder', 'required'], img: ['src', 'alt'],
    },
    disallowedTagsMode: 'discard',
    allowedSchemes: ['data'],
    allowProtocolRelative: false,
    transformTags: {
      section(tagName, attribs) {
        if (attribs['data-screen']) screens.add(attribs['data-screen']);
        return { tagName, attribs };
      },
      button(tagName, attribs) {
        if (attribs['data-go']) destinations.add(attribs['data-go']);
        return { tagName, attribs };
      },
      form(tagName, attribs) {
        if (attribs['data-go']) destinations.add(attribs['data-go']);
        return { tagName, attribs };
      },
      img(tagName, attribs) {
        const id = /^asset:([a-f0-9]{64})$/.exec(attribs.src ?? '')?.[1];
        const asset = id && lookup(id);
        if (!asset || !imageTypes.has(asset.mediaType)) return { tagName, attribs: { alt: attribs.alt ?? '', src: '' } };
        if (!embedded.has(asset.id) && total + asset.bytes.length <= 2 * 1024 * 1024) {
          total += asset.bytes.length;
          embedded.set(asset.id, assetAsData(asset));
        }
        return { tagName, attribs: { alt: attribs.alt ?? '', src: embedded.get(asset.id) ?? '' } };
      },
    },
  });
  if (!screens.size || [...destinations].some((name) => !screens.has(name))) {
    throw new BoardError(502, 'The prototype has a missing screen. Try generating it again.');
  }
  // The CSS never reaches HTML markup. The only script is the fixed preview controller above.
  const css = output.css.replaceAll('<', '\\3c ');
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-preview'; form-action 'none'; base-uri 'none'">` +
    '<style>*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui,sans-serif}button,input,select,textarea{font:inherit}img{max-width:100%}' + css +
    '[hidden]{display:none!important}</style></head><body>' + body + '<script nonce="preview">' + previewScript + '</script></body></html>';
}

export function previewContent(output: PrototypeOutput, store: (html: string) => string, lookup: (id: string) => Asset | undefined): Content {
  return { title: output.title, text: output.summary, language: 'html', prototype: store(prototypeDocument(output, lookup)) };
}
