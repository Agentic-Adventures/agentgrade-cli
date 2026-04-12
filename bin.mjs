#!/usr/bin/env node

/**
 * agentgrade CLI — scan any site for agent capabilities and payment protocols
 *
 * Usage:
 *   npx agentgrade <url>
 *   npx agentgrade <url> --json
 */

const BOLD = '\x1b[1m', DIM = '\x1b[2m', GREEN = '\x1b[32m', YELLOW = '\x1b[33m', CYAN = '\x1b[36m', RED = '\x1b[31m', RESET = '\x1b[0m';
const API = process.env.AGENTGRADE_API || 'https://agentgrade.com';

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flags = new Set(process.argv.slice(2).filter(a => a.startsWith('--')));

if (args.length === 0) {
  console.log(`\n${BOLD}agentgrade${RESET} — scan any site for agent capabilities\n`);
  console.log(`Usage:  npx agentgrade <url>`);
  console.log(`        npx agentgrade <url> --json\n`);
  console.log(`Options:`);
  console.log(`  --json    Output raw JSON from the API\n`);
  console.log(`Web scanner: ${CYAN}https://agentgrade.com${RESET}\n`);
  process.exit(0);
}

const url = args[0];
try { new URL(url); } catch { console.error(`${RED}Invalid URL: ${url}${RESET}`); process.exit(1); }

console.log(`\n${BOLD}agentgrade${RESET} scanning ${CYAN}${url}${RESET} ...\n`);

const res = await fetch(`${API}/api/scan?url=${encodeURIComponent(url)}`, {
  headers: { Accept: 'application/json', 'User-Agent': 'agentgrade-cli' },
});

if (!res.ok) {
  const body = await res.json().catch(() => ({}));
  console.error(`${RED}Error ${res.status}: ${body.error || res.statusText}${RESET}`);
  process.exit(1);
}

const data = await res.json();

if (flags.has('--json')) {
  console.log(JSON.stringify(data, null, 2));
  process.exit(0);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function section(title) { console.log(`${BOLD}${title}${RESET}`); }
function found(label, detail) { console.log(`  ${GREEN}✓ ${label}${RESET}  ${detail}`); }
function notFound(label, detail) { console.log(`  ${DIM}✗ ${label}  ${detail}${RESET}`); }
function info(label, value) { console.log(`  ${CYAN}${label}:${RESET} ${value}`); }
function scoreColor(pct) { return pct >= 50 ? GREEN : pct >= 20 ? YELLOW : DIM; }

// ─── Score ────────────────────────────────────────────────────────────────────

const score = data.score || {};
const color = scoreColor(score.pct || 0);
section(`Score: ${color}${score.pct || 0}%${RESET} (${score.passedChecks || 0}/${score.totalChecks || 0} checks)`);
console.log();

// ─── Score Groups ─────────────────────────────────────────────────────────────

for (const g of (score.groups || [])) {
  if (g.skipped) continue;
  if (!g.applicable && g.passed === 0) continue;
  const gColor = g.passed === g.total ? GREEN : g.passed > 0 ? YELLOW : DIM;
  console.log(`  ${gColor}${g.label}${RESET} ${DIM}${g.passed}/${g.total}${RESET}`);
  for (const ch of g.checks) {
    if (ch.optional && !ch.passed) continue;
    const mark = ch.passed ? `${GREEN}✓${RESET}` : `${DIM}✗${RESET}`;
    console.log(`    ${mark} ${ch.passed ? '' : DIM}${ch.label}${ch.passed ? '' : RESET}`);
  }
}
console.log();

// ─── Payment Rails ────────────────────────────────────────────────────────────

section('Payment Rails');
const confirmed = data.summary?.confirmedRails || [];
const documented = data.summary?.documentedRails || [];
if (confirmed.length > 0) console.log(`  ${GREEN}${BOLD}Confirmed: ${confirmed.join(', ')}${RESET}`);
if (documented.length > 0) console.log(`  ${YELLOW}Documented: ${documented.join(', ')}${RESET}`);
if (confirmed.length === 0 && documented.length === 0) console.log(`  ${DIM}No payment rails detected${RESET}`);
console.log();

// ─── Capabilities ─────────────────────────────────────────────────────────────

section('Capabilities');
const caps = data.capabilities || [];
const capTypes = new Set();
for (const cap of caps) {
  capTypes.add(cap.type);
  switch (cap.type) {
    case 'MCP':
      found('MCP', `${cap.path} — ${cap.name || 'endpoint found'}`);
      if (cap.tools) info('  Tools', `${cap.tools} tool(s)`);
      if (cap.transport) info('  Transport', cap.transport);
      break;
    case 'OpenAPI':
      found('OpenAPI', `${cap.path} — ${cap.version} "${cap.title}" (${cap.paths} paths)`);
      break;
    case 'llms.txt':
      found('llms.txt', `${cap.path} — ${cap.lines} lines`);
      break;
    case 'AI Plugin':
      found('AI Plugin', cap.path);
      if (cap.name) info('  Name', cap.name);
      break;
    case 'Claude Plugin':
      found('Claude Plugin', cap.path);
      if (cap.name) info('  Name', cap.name);
      break;
    case 'Skills':
      found('Skills', `${cap.path} — ${cap.count || 0} skill(s)`);
      break;
    case 'agents.txt':
      found('agents.txt', `${cap.lines} lines`);
      break;
    case 'robots.txt (agent-aware)':
      found('robots.txt', 'agent-relevant directives found');
      break;
    case 'Content Negotiation':
      found('Content Negotiation', 'responds to agent headers');
      break;
    default:
      found(cap.type, cap.path || '');
  }
}
for (const type of ['MCP', 'OpenAPI', 'llms.txt', 'AI Plugin', 'Claude Plugin', 'Skills', 'agents.txt']) {
  if (!capTypes.has(type)) notFound(type, 'not found');
}
console.log();

// ─── Bazaar ───────────────────────────────────────────────────────────────────

if (data.bazaar?.bazaarServices > 0) {
  section('Bazaar');
  info('Discoverable services', data.bazaar.bazaarServices);
  if (data.bazaar.x402Json?.services) {
    for (const svc of data.bazaar.x402Json.services) {
      info(`  ${svc.method || 'GET'} ${svc.path}`, svc.amount || '');
    }
  }
  console.log();
}

// ─── Timings ──────────────────────────────────────────────────────────────────

if (data.timings?.total) {
  console.log(`${DIM}Scanned in ${data.timings.total}ms${RESET}`);
}

// ─── Report Link ──────────────────────────────────────────────────────────────

const domain = new URL(url).hostname;
console.log(`${DIM}Full report: ${CYAN}${API}/s/${domain}${RESET}\n`);
