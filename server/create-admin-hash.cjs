'use strict';
const crypto = require('node:crypto');
const password = process.argv[2] === '--stdin' ? require('node:fs').readFileSync(0, 'utf8').replace(/[\r\n]+$/, '') : process.argv[2];
if (!password || password.length < 12) {
  console.error('Usage: node server/create-admin-hash.cjs "a-strong-password-at-least-12-characters"');
  process.exit(1);
}
const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(password, salt, 64);
console.log('scrypt:' + salt.toString('hex') + ':' + hash.toString('hex'));
