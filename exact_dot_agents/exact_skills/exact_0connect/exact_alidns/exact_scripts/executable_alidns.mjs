#!/usr/bin/env node
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { domainToASCII } from 'node:url'

const ENDPOINT = process.env.ALIDNS_ENDPOINT || 'https://alidns.aliyuncs.com/'
const VERSION = '2015-01-09'

function loadDotEnv() {
  try {
    for (const line of readFileSync(join(homedir(), '.dsh', '.env'), 'utf8').split('\n')) {
      const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '')
    }
  } catch {}
}

function credentials() {
  if (!process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || !process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET) loadDotEnv()
  const kid = process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || process.env.ALIYUN_ACCESS_KEY_ID || process.env.Ali_Key
  const secret = process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || process.env.ALIYUN_ACCESS_KEY_SECRET || process.env.Ali_Secret
  if (!kid || !secret) {
    console.error('error: set env ALIBABA_CLOUD_ACCESS_KEY_ID and ALIBABA_CLOUD_ACCESS_KEY_SECRET (RAM user AK, alidns Describe/Add/Update/Delete only)')
    process.exit(1)
  }
  return [kid, secret]
}

function idna(name) {
  return name.replace(/\.$/, '').split('.').map(label => {
    if (label === '@' || label === '*' || label === '') return label
    try {
      const ascii = domainToASCII(label)
      return ascii || label
    } catch {
      return label
    }
  }).join('.')
}

const q = s => encodeURIComponent(String(s)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())

async function call(action, params, dryRun = false) {
  const [kid, secret] = credentials()
  const p = {
    AccessKeyId: kid,
    Action: action,
    Format: 'json',
    Version: VERSION,
    SignatureMethod: 'HMAC-SHA1',
    SignatureVersion: '1.0',
    SignatureNonce: randomUUID().replaceAll('-', ''),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Lang: 'en',
    ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)),
  }
  const canonical = Object.keys(p).sort().map(k => `${q(k)}=${q(p[k])}`).join('&')
  const stringToSign = `GET&%2F&${q(canonical)}`
  const signature = createHmac('sha1', secret + '&').update(stringToSign).digest('base64')
  if (dryRun) return { dry_run: true, action, params }
  const url = ENDPOINT + '?' + canonical + '&Signature=' + q(signature)
  const resp = await fetch(url)
  const body = await resp.text()
  let json
  try { json = JSON.parse(body) } catch { json = null }
  if (!resp.ok) {
    console.error(`error: ${json?.Code || resp.status}: ${json?.Message || body.slice(0, 500)} (RequestId=${json?.RequestId || ''})`)
    process.exit(1)
  }
  return json
}

async function listRecords(domain, rr, rtype) {
  const records = []
  for (let page = 1; ; page++) {
    const params = { DomainName: domain, PageNumber: page, PageSize: 500 }
    if (rr) params.RRKeyWord = rr
    if (rtype) params.TypeKeyWord = rtype
    const resp = await call('DescribeDomainRecords', params)
    const batch = resp?.DomainRecords?.Record || resp?.DomainRecords?.DomainRecord || []
    records.push(...batch)
    if (page * 500 >= Number(resp?.TotalCount || 0) || batch.length === 0) return records
  }
}

async function find(domain, rr, rtype, recordId, value) {
  if (recordId) return (await listRecords(domain)).filter(r => r.RecordId === recordId)
  let matched = (await listRecords(domain, rr, rtype)).filter(r => r.RR === rr && r.Type.toUpperCase() === rtype.toUpperCase())
  if (value !== undefined) matched = matched.filter(r => r.Value === value)
  return matched
}

async function resolve(domain, rr, rtype, recordId, value) {
  const matched = await find(domain, rr, rtype, recordId, value)
  if (matched.length === 0) return null
  if (matched.length > 1) {
    console.error(`error: ${matched.length} records match ${rr} ${rtype}; pass --record-id or --value: ` +
      JSON.stringify(matched.map(r => ({ RecordId: r.RecordId, RR: r.RR, Type: r.Type, Value: r.Value }))))
    process.exit(1)
  }
  return matched[0]
}

function recordParams(o, existing) {
  const p = { RR: o.rr, Type: o.type.toUpperCase(), Value: o.value }
  if (o.ttl !== undefined) p.TTL = Number(o.ttl)
  else if (existing?.TTL) p.TTL = existing.TTL
  if (o.priority !== undefined) p.Priority = Number(o.priority)
  else if (existing?.Priority) p.Priority = existing.Priority
  if (o.line) p.Line = o.line
  else if (existing?.Line) p.Line = existing.Line
  return p
}

function parseArgs(argv) {
  const dryRun = argv.includes('--dry-run')
  const rest = dryRun ? argv.filter(a => a !== '--dry-run') : argv
  const [cmd, ...args] = rest
  const positional = []
  const opts = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq > -1) opts[a.slice(2, eq)] = a.slice(eq + 1)
      else opts[a.slice(2)] = args[++i]
    } else positional.push(a)
  }
  return { cmd, positional, opts, dryRun }
}

const HELP = `usage: alidns [--dry-run] <list|add|update|set|delete> ...
  list    <domain> [--rr X] [--type A]
  add     <domain> <rr> <type> <value> [--ttl N] [--priority N] [--line X]
  update  <domain> <rr> <type> <value> [--ttl N] [--priority N] [--line X] [--record-id ID] [--match-value V]
  set     <domain> <rr> <type> <value> [--ttl N] [--priority N] [--line X] [--record-id ID] [--match-value V]
  delete  <domain> <rr> <type> [--record-id ID] [--value V]
credentials via env ALIBABA_CLOUD_ACCESS_KEY_ID / ALIBABA_CLOUD_ACCESS_KEY_SECRET`

async function main() {
  const { cmd, positional, opts, dryRun } = parseArgs(process.argv.slice(2))
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(HELP); return }
  const [domainRaw, rrRaw, typeRaw, value] = positional
  if (!domainRaw) { console.error(HELP); process.exit(1) }
  const domain = idna(domainRaw)
  const rr = rrRaw ? idna(rrRaw) : undefined
  const type = typeRaw ? typeRaw.toUpperCase() : undefined
  const o = { rr, type, value, ttl: opts.ttl, priority: opts.priority, line: opts.line }

  if (cmd === 'list') {
    const lrr = rr || opts.rr, ltype = type || opts.type
    let records = await listRecords(domain, lrr, ltype)
    if (lrr || ltype) records = records.filter(r => (!lrr || r.RR === lrr) && (!ltype || r.Type.toUpperCase() === ltype))
    console.log(JSON.stringify(records, null, 2))
    return
  }

  if (!rr || !type) { console.error(HELP); process.exit(1) }

  if (cmd === 'delete') {
    const existing = await resolve(domain, rr, type, opts['record-id'], opts.value)
    if (!existing) { console.error(`error: no record matches ${rr} ${type}`); process.exit(1) }
    console.log(JSON.stringify(await call('DeleteDomainRecord', { DomainName: domain, RecordId: existing.RecordId }, dryRun)))
    return
  }

  if (!['add', 'update', 'set'].includes(cmd) || value === undefined) { console.error(HELP); process.exit(1) }

  if (cmd === 'add') {
    console.log(JSON.stringify(await call('AddDomainRecord', { DomainName: domain, ...recordParams(o) }, dryRun)))
    return
  }

  const existing = await resolve(domain, rr, type, opts['record-id'], opts['match-value'])
  if (cmd === 'update' && !existing) { console.error(`error: no record matches ${rr} ${type}; use set to create it`); process.exit(1) }
  if (existing) {
    console.log(JSON.stringify(await call('UpdateDomainRecord', { DomainName: domain, RecordId: existing.RecordId, ...recordParams(o, existing) }, dryRun)))
  } else {
    console.log(JSON.stringify(await call('AddDomainRecord', { DomainName: domain, ...recordParams(o) }, dryRun)))
  }
}

main().catch(e => { console.error('error:', e.message || e); process.exit(1) })
