'use strict';

const fs = require('node:fs');
const path = require('node:path');

const allowed = new Set(['offline', 'online', 'both']);
const requested = String(process.env.RICHEST_MODE || process.env.VITE_RICHEST_MODE || 'both').toLowerCase();
const mode = allowed.has(requested) ? requested : 'both';
const target = path.join(__dirname, '..', 'electron', 'build-mode.json');

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ mode }, null, 2) + '\n', 'utf8');
console.log('Embedded RICHEST CBT installer mode:', mode);
