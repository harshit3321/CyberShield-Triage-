import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

export function parsePdfObjects(latin1) {
  const objects = new Map();
  for (const match of latin1.matchAll(/(\d+) 0 obj\r?\n([\s\S]*?)endobj/g)) {
    objects.set(Number(match[1]), match[2]);
  }
  return objects;
}

export function decodeStream(body) {
  const marker = body.indexOf('stream');
  if (marker === -1) return null;
  const dict = body.slice(0, marker);
  const length = /\/Length (\d+)/.exec(dict);
  if (!length) return null;
  const offset = marker + 'stream'.length + (body[marker + 6] === '\r' ? 2 : 1);
  const raw = Buffer.from(body.slice(offset, offset + Number(length[1])), 'latin1');
  return dict.includes('/FlateDecode') ? inflateSync(raw) : raw;
}

function decodeHex(raw) {
  const clean = raw.replace(/\s+/g, '');
  let text = '';
  for (let i = 0; i < clean.length; i += 4) {
    text += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
  }
  return text;
}

function parseToUnicode(cmapText) {
  const map = new Map();
  for (const block of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f\s]+)>/g)) {
      map.set(pair[1].toUpperCase(), decodeHex(pair[2]));
    }
  }
  for (const block of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const entry of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g)) {
      const start = parseInt(entry[1], 16);
      const width = entry[1].length;
      const values = entry[3].match(/<[0-9A-Fa-f\s]+>/g) || [];
      values.forEach((value, index) => {
        map.set((start + index).toString(16).toUpperCase().padStart(width, '0'), decodeHex(value.slice(1, -1)));
      });
    }
  }
  return map;
}

export function parsePdf(bytes, attachmentName = 'ticket-evidence.txt') {
  const latin1 = bytes.toString('latin1');
  assert.match(latin1, /^%PDF-/);
  assert.match(latin1, /%%EOF\s*$/);
  const objects = parsePdfObjects(latin1);

  const fontMaps = new Map();
  const fontKinds = new Map();
  for (const [id, body] of objects) {
    if (/\/BaseFont \/.*Devanagari/.test(body)) fontKinds.set(id, 'Hindi');
    else if (/\/BaseFont \/.*NotoSans-Bold/.test(body)) fontKinds.set(id, 'Bold');
    else if (/\/BaseFont \/.*NotoSans-Regular/.test(body)) fontKinds.set(id, 'Regular');
    const ref = /\/ToUnicode (\d+) 0 R/.exec(body);
    if (!ref) continue;
    const cmap = decodeStream(objects.get(Number(ref[1])) ?? '');
    if (cmap) fontMaps.set(id, parseToUnicode(cmap.toString('utf8')));
  }

  const pages = [];
  for (const [, body] of objects) {
    if (!/\/Type \/Page\b/.test(body)) continue;
    const resourcesRef = /\/Resources (\d+) 0 R/.exec(body);
    const resources = resourcesRef ? objects.get(Number(resourcesRef[1])) : body;
    const fonts = new Map();
    const kinds = new Map();
    const fontBlock = /\/Font\s*<<([\s\S]*?)>>/.exec(resources ?? '');
    if (fontBlock) {
      for (const ref of fontBlock[1].matchAll(/\/(F\d+)\s+(\d+) 0 R/g)) {
        fonts.set(ref[1], fontMaps.get(Number(ref[2])) ?? new Map());
        kinds.set(ref[1], fontKinds.get(Number(ref[2])) ?? 'Other');
      }
    }
    const contentRef = /\/Contents (\d+) 0 R/.exec(body);
    const content = contentRef ? decodeStream(objects.get(Number(contentRef[1])) ?? '').toString('latin1') : '';
    const items = [];
    const fontSequence = [];
    let currentFont = null;
    let x = 0;
    let y = 0;
    for (const token of content.match(/\/F\d+ [\d.]+ Tf|[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ Tm|[\d.-]+ [\d.-]+ Td|\[[\s\S]*?\] TJ|<[0-9A-Fa-f]+> Tj/g) || []) {
      if (token.endsWith('Tf')) {
        currentFont = token.split(' ')[0].slice(1);
        fontSequence.push(kinds.get(currentFont) ?? 'Other');
      } else if (token.endsWith('Tm')) {
        const parts = token.split(' ').map(Number);
        x = parts[4];
        y = parts[5];
      } else if (token.endsWith('Td')) {
        const parts = token.split(' ').map(Number);
        x += parts[0];
        y += parts[1];
      } else {
        const map = fonts.get(currentFont) ?? new Map();
        const hexes = token.match(/<[0-9A-Fa-f]+>/g) || [];
        let text = '';
        for (const hex of hexes) {
          const glyphs = hex.slice(1, -1).toUpperCase();
          for (let i = 0; i < glyphs.length; i += 4) {
            text += map.get(glyphs.slice(i, i + 4)) ?? '';
          }
        }
        items.push({ x, y, font: kinds.get(currentFont) ?? 'Other', text });
      }
    }
    pages.push({ items, fontSequence, text: items.map(item => item.text).join('\n'), raw: content });
  }

  let attachment = null;
  if (attachmentName) {
    assert.match(latin1, /\/Type \/EmbeddedFile/);
    assert.ok(latin1.includes('/F (' + attachmentName + ')'), 'PDF includes attachment ' + attachmentName);
    const embedded = latin1.slice(latin1.indexOf('/Type /EmbeddedFile'));
    const stream = /\/Length (\d+)[\s\S]*?stream\r?\n/.exec(embedded);
    assert.ok(stream, 'PDF contains the UTF-8 ' + attachmentName + ' attachment');
    const start = stream.index + stream[0].length;
    attachment = inflateSync(Buffer.from(embedded.slice(start, start + Number(stream[1])), 'latin1')).toString('utf8');
  }

  return { pages, attachment, pageCount: pages.length };
}

export function assertFooters(pages, expectedPrefix) {
  assert.ok(pages.length >= 1, 'Expected at least one page');
  const total = pages.length;
  pages.forEach((page, index) => {
    const pageLabel = 'Page ' + (index + 1) + ' of ' + total;
    const footerItems = page.items.filter(item => item.y < 40);
    const left = footerItems.find(item => item.text.startsWith(expectedPrefix));
    const right = footerItems.find(item => item.text === pageLabel);
    assert.ok(left, 'Page ' + (index + 1) + ' includes footer starting with "' + expectedPrefix + '"');
    assert.ok(right, 'Page ' + (index + 1) + ' includes readable label "' + pageLabel + '"');
    assert.ok(left.x < right.x, 'Footer text sits to the left of the page number');
    assert.ok(page.raw.includes('0.7 w'), 'Page ' + (index + 1) + ' includes footer divider rule');
    const bodyItems = page.items.filter(item => item.y >= 40);
    assert.ok(bodyItems.length > 0, 'Page ' + (index + 1) + ' is not blank');
  });
}
