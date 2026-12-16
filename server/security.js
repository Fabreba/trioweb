'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { isIP } = require('node:net');
const { DEFAULT_RULES } = require('./game');
const derive = promisify(crypto.scrypt);

const local = host => ['localhost', '127.0.0.1', '[::1]'].includes(host);
function originAllowed(req, configured = process.env.ALLOWED_ORIGINS) {
  const { origin, host } = req.headers;
  if (!host || !/^[a-z0-9.:[\]-]+$/i.test(host)) return false;
  const production = process.env.RENDER || process.env.NODE_ENV === 'production';
  const sites = configured ? configured.split(',').map(v => v.trim()) : ['https://' + host];
  if (!configured && !production) sites.push('http://' + host);
  // Same-origin polling GETs may omit Origin. WebSocket upgrades must supply it.
  if (!origin) {
    if (req.headers.upgrade || req.headers['sec-fetch-site'] !== 'same-origin') return false;
    return sites.includes('https://' + host) || (!production && sites.includes('http://' + host));
  }
  try {
    const url = new URL(origin);
    return url.origin === origin && sites.includes(origin) &&
      (url.protocol === 'https:' || (!production && url.protocol === 'http:' && local(url.hostname)));
  } catch { return false; }
}

function source(req) {
  // Only trust an explicitly configured proxy chain, counted from the right.
  const hops = Number(process.env.TRUST_PROXY_HOPS || 0);
  if (Number.isInteger(hops) && hops > 0 && hops <= 8) {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',').at(-hops)?.trim();
    if (ip && isIP(ip)) return ip;
  }
  return req.socket.remoteAddress;
}

class Quota {
  constructor(maxKeys = 10000) {
    this.buckets = new Map();
    this.maxKeys = maxKeys;
  }
  take(key, capacity, interval, now = Date.now()) {
    const item = this.buckets.get(key);
    if (!item && this.buckets.size >= this.maxKeys) return false;
    const tokens = item ? Math.min(capacity, item.tokens + Math.max(0, now - item.time)*capacity/interval) : capacity;
    if (tokens < 1) return false;
    this.buckets.set(key, { tokens: tokens - 1, time: now, expires: now + interval });
    return true;
  }
  prune(now = Date.now()) {
    for (const [k,b] of this.buckets) if (b.expires <= now) this.buckets.delete(k);
  }
}

let jobs = 0;
async function hashPassword(password, salt) {
  if (jobs >= 2) throw new Error('Servidor ocupado. Tente novamente em alguns segundos.');
  jobs++;
  try { return await derive(password, salt, 32); }
  finally { jobs--; }
}

const obj = v => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const keys = (v, names) => obj(v) && Object.keys(v).every(k => names.includes(k));
const str = (v,max) => typeof v === 'string' && v.length <= max;
const optional = (v,max) => v === undefined || str(v,max);
const id = n => Number.isSafeInteger(n) && n > 0;
const round = n => Number.isSafeInteger(n) && n >= 0;
const gameRef = v => str(v.game,64) && round(v.round);
const rules = v => obj(v) && Object.entries(v).every(([k,x]) => Object.hasOwn(DEFAULT_RULES,k) &&
  (k === 'mode' ? ['simple','spicy'].includes(x) : typeof DEFAULT_RULES[k] === 'number' ?
    Number.isSafeInteger(x) : typeof x === 'boolean'));
const empty = v => v == null;
const schemas = {
  create: v => keys(v,['name','password','rules']) && str(v.name,20) && optional(v.password,128) &&
    (v.rules === undefined || rules(v.rules)),
  join: v => obj(v) && str(v.code,5) && /^[A-Z2-9]{5}$/i.test(v.code) &&
    (v.token !== undefined ? keys(v,['code','token']) && str(v.token,64) && v.token.length >= 32 :
      keys(v,['code','name','password']) && str(v.name,20) && optional(v.password,128)),
  chat: v => str(v,300),
  rules,
  eventRule: v => keys(v,['key','value']) && (['windEvery','macawEvery','monkeyEvery','jaguarEvery'].includes(v.key)
    ? Number.isInteger(v.value) && v.value >= 0 && v.value <= 20
    : ['macawChance','monkeyChance','jaguarChance','windChance'].includes(v.key)
      ? Number.isInteger(v.value) && v.value >= 0 && v.value <= 100
      : ['macaw','monkey','jaguar','wind','windRandom','macawRandom','monkeyRandom','jaguarRandom'].includes(v.key) && typeof v.value === 'boolean'),
  setPassword: v => str(v,128),
  seat: v => keys(v,['action','playerId']) && str(v.playerId,64) &&
    ['play','spectate','up','down','host','kick'].includes(v.action),
  start: empty, stop: empty, leave: empty,
  reveal: v => obj(v) && gameRef(v) && round(v.step) && (v.type === 'middle' ?
    keys(v,['game','round','step','type','idx']) && round(v.idx) && v.idx < 80 :
    keys(v,['game','round','step','type','playerId','end']) && v.type === 'hand' &&
    str(v.playerId,64) && ['low','high'].includes(v.end)),
  swap: v => keys(v,['game','round','cardId']) && gameRef(v) && id(v.cardId),
  cartada: v => keys(v,['game','round','ids']) && gameRef(v) && Array.isArray(v.ids) &&
    v.ids.length >= 2 && v.ids.length <= 4 && v.ids.every(id),
};

function valid(event, value) {
  return Object.hasOwn(schemas,event) && schemas[event](value);
}

function headers(req,res,next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", "connect-src 'self'", "object-src 'none'",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'"
  ].join('; '));
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (process.env.RENDER || req.socket.encrypted) res.setHeader('Strict-Transport-Security','max-age=31536000');
  next();
}

module.exports = { Quota, source, valid, hashPassword, originAllowed, headers };
