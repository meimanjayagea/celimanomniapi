'use strict';

const httpHeaderPattern = /^[!#$%&'*+.^_`|~\w-]+:[^\r\n]*$/;
const httpDirective = /^\s*(<\s|>>|>\s)/;

function folderPath(value) {
 const parts = value.split('/').map(part => part.trim()).filter(Boolean);
 if (parts.length > 20 || parts.some(part => part === '.' || part === '..' || /[\r\n\\]/.test(part))) {
  throw Error('Nama atau kedalaman folder tidak valid.');
 }
 return parts.join(' / ');
}

function parseHTTP(raw, filename) {
 const fallback = filename.replace(/\.http$/i, '');
 const blocks = [{ name: fallback, lines: [] }];
 const variables = new Map();
 const requests = [];
 for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/)) {
  const marker = /^###[ \t]*(.*)$/.exec(line);
  if (marker) blocks.push({ name: marker[1].trim(), lines: [] });
  else blocks.at(-1).lines.push(line);
 }
 for (const block of blocks) {
  let name = block.name;
  let index = 0;
  for (; index < block.lines.length; index++) {
   const line = block.lines[index].trim();
   if (!line) continue;
   const named = /^(?:#|\/\/)\s*@name\s+(.+)$/.exec(line);
   if (named) { name = named[1].trim(); continue; }
   if (/^(?:#|\/\/)\s*@/.test(line)) throw Error('Direktif .http ini belum didukung.');
   if (/^(#|\/\/)/.test(line)) continue;
   const variable = /^@([\w.-]+)\s*=\s*(.*)$/.exec(line);
   if (variable) { variables.set(variable[1], variable[2]); continue; }
   break;
  }
  if (index === block.lines.length) continue;
  if (requests.length === 200) throw Error('Maksimal 200 request per file .http.');
  const start = /^([A-Z]+)\s+(.+?)(?:\s+HTTP\/[12](?:\.[01])?)?$/i.exec(block.lines[index++].trim());
  const url = start?.[2].replace(/\{\{\s*([\w.-]+)\s*\}\}/g, '{{$1}}') ?? '';
  if (!start || !methods.includes(start[1].toUpperCase()) || !/^(https?:\/\/|\{\{)/i.test(url) || /\s/.test(url)) {
   throw Error('Baris request .http harus berisi metode HTTP dan URL lengkap.');
  }
  const draft = blank(name || fallback + ' ' + (requests.length + 1));
  draft.method = start[1].toUpperCase();
  draft.url = url;
  const headers = [];
  for (; index < block.lines.length && block.lines[index].trim(); index++) {
   const line = block.lines[index];
   if (!httpHeaderPattern.test(line)) throw Error('Header atau direktif file .http tidak didukung.');
   headers.push(line);
  }
  const body = block.lines.slice(index + 1);
  if (body.some(line => httpDirective.test(line))) {
   throw Error('Referensi file, output ke file, dan skrip .http belum didukung.');
  }
  draft.headers = headers.join('\n');
  draft.body = body.join('\n');
  draft.env = [...variables].map(([key, value]) => key + '=' + value).join('\n');
  requests.push(normalize(draft));
 }
 if (!requests.length) throw Error('File .http tidak berisi request.');
 return requests;
}

function formatHTTP(draft) {
 const d = makeSafe(draft);
 if (!/^(https?:\/\/|\{\{)/i.test(d.url.trim())) throw Error('Isi URL HTTP(S) sebelum mengekspor .http.');
 if (/^###/m.test(d.body) || d.body.split(/\r?\n/).some(line => httpDirective.test(line))) {
  throw Error('Body mengandung direktif atau pemisah request .http.');
 }
 const encode = value => value.split(/(\{\{\s*[\w.-]+\s*\}\})/).map((part, i) => i % 2 ? part.replace(/\s/g, '') : encodeURIComponent(part)).join('');
 const query = pairs(d.params, '=').map(([k, v]) => encode(k) + '=' + encode(v)).join('&');
 const match = /^([^#]*)(#.*)?$/.exec(d.url.trim().replace(/\{\{\s*([\w.-]+)\s*\}\}/g, '{{$1}}'));
 if (!match || /\s/.test(match[0])) throw Error('URL .http mengandung karakter spasi.');
 const [, address, fragment = ''] = match;
 const joiner = !address.includes('?') ? '?' : address.endsWith('?') || address.endsWith('&') ? '' : '&';
 const url = withPathVariables(address + (query ? joiner + query : '') + fragment,d.pathValues??{},value=>value)
  .replace(/%7B%7B([\w.-]+)%7D%7D/g,'{{$1}}');
 const vars = pairs(d.env, '=').map(([k, v]) => {
  if (!/^[\w.-]+$/.test(k)) throw Error('Nama variabel .http tidak valid: ' + k);
  return '@' + k + ' = ' + v;
 });
 const headers = headerPairs(d).map(([k, v]) => k + ': ' + v);
 if (headers.some(line => !httpHeaderPattern.test(line))) throw Error('Nama header .http tidak valid.');
 const lines = ['# @name ' + d.name.replace(/[\r\n]/g, ' '), ...vars, d.method + ' ' + url, ...headers];
 if (d.body) lines.push('', d.body);
 return lines.join('\n');
}

function parseAssertions(source) {
 const rules = rows(source);
 if (rules.length > 50) throw Error('Maksimal 50 assertion per request.');
 return rules.map((rule, index) => {
  const match = /^(?:res\.)?(status|duration|body(?:\.[\w-]+|\[\d+\])*|headers\.[\w-]+)\s+(isDefined|contains|==|!=|>=|<=|>|<)(?:\s+(.+))?$/.exec(rule.trim());
  const message = 'Periksa format assertion ' + (index + 1) + '.';
  if (!match) throw Error(message);
  const [, field, op, literal] = match;
  if (op === 'isDefined') {
   if (literal !== undefined) throw Error(message);
   return { rule, field, op };
  }
  let expected;
  try { expected = JSON.parse(literal); } catch { throw Error(message + ' Gunakan nilai JSON.'); }
  if (expected !== null && typeof expected === 'object') throw Error(message + ' Gunakan nilai JSON skalar.');
  return { rule, field, op, expected };
 });
}

function evaluateAssertions(rules, reply) {
 let json;
 let bodyParseError = false;
 if (rules.some(({ field }) => field.startsWith('body'))) {
  try { json = JSON.parse(reply.body); } catch { bodyParseError = true; }
 }
 return rules.map(({ rule, field, op, expected }) => {
  let actual;
  if (field === 'status') actual = Number(reply.status.split(' ')[0]);
  else if (field === 'duration') actual = reply.duration;
  else if (field.startsWith('headers.')) {
   const name = field.slice(8).toLowerCase();
   const entry = Object.entries(reply.headers).find(([k]) => k.toLowerCase() === name);
   actual = entry?.[1].join(', ');
  } else {
   if (bodyParseError || reply.truncated) return { rule, passed: false, detail: 'Body JSON tidak tersedia secara utuh.' };
   actual = json;
   for (const part of field.slice(4).match(/[\w-]+/g) || []) {
    actual = actual !== null && typeof actual === 'object' && Object.hasOwn(actual, part) ? actual[part] : undefined;
   }
  }
  let passed = false;
  if (op === 'isDefined') passed = actual !== undefined;
  else if (actual !== undefined) {
   if (op === '==') passed = actual === expected;
   else if (op === '!=') passed = actual !== expected;
   else if (op === 'contains') {
    if (typeof actual === 'string' && typeof expected === 'string') passed = actual.includes(expected);
    if (Array.isArray(actual)) passed = actual.includes(expected);
   } else if (typeof actual === 'number' && typeof expected === 'number') {
    if (op === '>') passed = actual > expected;
    if (op === '<') passed = actual < expected;
    if (op === '>=') passed = actual >= expected;
    if (op === '<=') passed = actual <= expected;
   }
  }
  return { rule, passed, detail: actual === undefined ? 'Nilai tidak ditemukan.' : '' };
 });
}
