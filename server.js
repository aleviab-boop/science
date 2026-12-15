'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const MAX_BODY = 16 * 1024;

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith('#') || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}
loadDotEnv();
const PORT = Number(process.env.PORT || 4173);
const PROVIDER = (process.env.AI_PROVIDER || (process.env.GROQ_API_KEY ? 'groq' : 'openai')).toLowerCase();
const IS_GROQ = PROVIDER === 'groq';
const MODEL = IS_GROQ ? (process.env.GROQ_MODEL || 'openai/gpt-oss-20b') : (process.env.OPENAI_MODEL || 'gpt-6.2-astra');
const API_KEY = IS_GROQ ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY;
const PROVIDER_NAME = IS_GROQ ? 'Groq' : 'OpenAI';

const allowedDomains = [
  'ntrs.nasa.gov', 'nasa.gov', 'esa.int', 'spenvis.eu', 'spenvis.oma.be',
  'scaps.elis.ugent.be', 'pubmed.ncbi.nlm.nih.gov', 'nature.com',
  'sciencedirect.com', 'iopscience.iop.org', 'ieeexplore.ieee.org',
  'doi.org', 'onlinelibrary.wiley.com', 'aip.scitation.org', 'mdpi.com'
];

const designSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'efficiencyPct', 'tempCoeffPctPerC', 'arealMassKgM2', 'gaIndex', 'geIndex', 'eolRetentionPct', 'confidencePct', 'evidenceNote', 'sourceUrls'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    efficiencyPct: { type: 'number' },
    tempCoeffPctPerC: { type: 'number' },
    arealMassKgM2: { type: 'number' },
    gaIndex: { type: 'number' },
    geIndex: { type: 'number' },
    eolRetentionPct: { type: 'number' },
    confidencePct: { type: 'number' },
    evidenceNote: { type: 'string' },
    sourceUrls: { type: 'array', items: { type: 'string' } }
  }
};
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'baseline', 'candidates', 'sources'],
  properties: {
    summary: { type: 'string' },
    baseline: designSchema,
    candidates: { type: 'array', minItems: 3, maxItems: 4, items: designSchema },
    sources: {
      type: 'array', maxItems: 12,
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'url', 'use'],
        properties: { title: { type: 'string' }, url: { type: 'string' }, use: { type: 'string' } }
      }
    }
  }
};

function json(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > MAX_BODY) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { reject(Object.assign(new Error('Request must contain valid JSON.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function responseText(response) {
  for (const item of response.output || []) {
    if (item.type !== 'message') continue;
    for (const part of item.content || []) {
      if (part.type === 'output_text' && typeof part.text === 'string') return part.text;
      if (part.type === 'refusal') throw new Error(part.refusal || 'The AI could not complete the research request.');
    }
  }
  throw new Error('The AI response did not include structured output.');
}

function searchedSources(response) {
  const found = new Map();
  const add = source => {
    if (!source?.url || typeof source.url !== 'string') return;
    try {
      const parsed = new URL(source.url);
      if (parsed.protocol !== 'https:') return;
      if (!allowedDomains.some(domain => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`))) return;
      const key = parsed.href.replace(/\/$/, '');
      found.set(key, { title: source.title || parsed.hostname, url: parsed.href, use: source.snippet || '' });
    } catch {}
  };
  for (const item of response.output || []) {
    if (item.type === 'web_search_call' || item.type === 'browser_search_call') {
      const sources = item.action?.sources || item.action?.search?.sources || item.sources || item.results || [];
      for (const source of sources) add(source);
    }
    if (item.type === 'message') {
      for (const part of item.content || []) {
        for (const annotation of part.annotations || []) {
          if (annotation.type === 'url_citation') add(annotation.url_citation || annotation);
        }
      }
    }
  }
  return found;
}

function validateDataset(data) {
  const errors = [];
  const checkDesign = (design, label) => {
    if (!design || typeof design !== 'object') { errors.push(`${label} is missing.`); return; }
    for (const [field, low, high] of [
      ['efficiencyPct', 0.1, 80], ['tempCoeffPctPerC', -3, 3], ['arealMassKgM2', 0.01, 100],
      ['gaIndex', 0, 100], ['geIndex', 0, 100], ['eolRetentionPct', 0, 100], ['confidencePct', 0, 100]
    ]) {
      const value = design[field];
      if (!Number.isFinite(value) || value < low || value > high) errors.push(`${label}: ${field} is outside the accepted range.`);
    }
    if (!String(design.name || '').trim()) errors.push(`${label}: name is missing.`);
    if (!String(design.evidenceNote || '').trim()) errors.push(`${label}: evidence note is missing.`);
    if (!Array.isArray(design.sourceUrls)) errors.push(`${label}: source URLs must be a list.`);
  };
  checkDesign(data.baseline, 'Reference cell');
  if (!Array.isArray(data.candidates) || data.candidates.length < 3 || data.candidates.length > 4) errors.push('The AI must return between three and four candidates.');
  else data.candidates.forEach((candidate, index) => checkDesign(candidate, `Candidate ${index + 1}`));
  if (!Array.isArray(data.sources)) errors.push('The source list is missing.');
  if (errors.length) throw new Error(`The AI returned values that failed validation: ${errors.join(' ')}`);

  data.baseline.id = 'ai-reference';
  data.baseline.gaIndex = 100;
  data.baseline.geIndex = 100;
  data.candidates = data.candidates.map((c, i) => ({ ...c, id: `ai-candidate-${i + 1}` }));
  data.sources = data.sources.filter(s => {
    try { const u = new URL(s.url); return u.protocol === 'https:'; } catch { return false; }
  }).slice(0, 12);
  return data;
}

async function runAiResearch() {
  if (!API_KEY) {
    const keyName = IS_GROQ ? 'GROQ_API_KEY' : 'OPENAI_API_KEY';
    const error = new Error(`${PROVIDER_NAME} API key is not configured. Add a fresh key as ${keyName} in the local .env file, then restart the server.`);
    error.status = 503;
    throw error;
  }
  const instructions = [
    'You are a research assistant preparing a preliminary material-screening dataset for a space solar-cell calculator.',
    'Search the web. Prefer NASA/ESA records and peer-reviewed papers. Return one III-V multijunction reference and three materially distinct candidate designs relevant to reducing gallium and/or germanium use.',
    'Provide numeric preliminary estimates for efficiency at 25 C, temperature coefficient (% per C), cell areal mass (kg/m2), end-of-life power retention (%) for a five-year LEO example, and normalized Ga/Ge indices. The reference indices must be 100. Candidate indices must be relative to that reference.',
    'Search for evidence for each property. Do not present estimates as measured values. If a value is inferred or not directly reported, say so in evidenceNote and lower confidencePct. Do not claim that a source supports a value unless it does. Include only URLs actually found in web search; use an empty sourceUrls list when none support the design.',
    'Radiation retention is strongly mission- and shielding-dependent. For any estimated retention, say that the value is an illustrative model estimate, not an output from SPENVIS or a radiation test. Do not imply that the mission-duration estimate is validated.',
    'Keep all values within physically plausible screening ranges. If credible values are not found, still return preliminary AI estimates, mark them clearly as estimated, and set confidencePct low. Keep the summary short and explain the biggest evidence gaps.'
  ].join('\n');
  const input = `Research a preliminary, source-linked starter dataset for space solar-cell material screening. No user-provided material values are available. The example run assumes a 200 cm2 cell area, 1361 W/m2 incident solar input, a five-year low-Earth-orbit context, and temperature sensitivity points at 0 C, 25 C, and 60 C. Return the required reference and candidate parameters plus source links. Search only for evidence from these preferred domains where possible: ${allowedDomains.join(', ')}.`;
  const requestBody = IS_GROQ ? {
    model: MODEL,
    reasoning: { effort: 'low' },
    max_output_tokens: 4200,
    tools: [{ type: 'browser_search' }],
    tool_choice: 'required',
    instructions: `${instructions}\n\nReturn exactly one JSON object and no Markdown. It must match this JSON schema. Do not invent source URLs; include only URLs you actually found during search.\n${JSON.stringify(schema)}`,
    input
  } : {
    model: MODEL,
    reasoning: { effort: 'low' },
    max_output_tokens: 3200,
    store: false,
    tools: [{ type: 'web_search', search_context_size: 'medium', filters: { allowed_domains: allowedDomains } }],
    tool_choice: 'required',
    include: ['web_search_call.action.sources'],
    text: { format: { type: 'json_schema', name: 'space_solar_cell_screen', strict: true, schema } },
    instructions,
    input
  };
  const endpoint = IS_GROQ ? 'https://api.groq.com/openai/v1/responses' : 'https://api.openai.com/v1/responses';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  let apiResponse;
  try {
    apiResponse = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
  } finally { clearTimeout(timeout); }
  const raw = await apiResponse.json().catch(() => ({}));
  if (!apiResponse.ok) {
    const message = raw?.error?.message || `${PROVIDER_NAME} API request failed (${apiResponse.status}).`;
    const error = new Error(message); error.status = 502; throw error;
  }
  let outputText = responseText(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = validateDataset(JSON.parse(outputText));
  const verifiedSources = searchedSources(raw);
  parsed.sources = parsed.sources.filter(source => verifiedSources.has(source.url.replace(/\/$/, ''))).map(source => verifiedSources.get(source.url.replace(/\/$/, '')));
  for (const design of [parsed.baseline, ...parsed.candidates]) {
    design.sourceUrls = design.sourceUrls.filter(sourceUrl => verifiedSources.has(sourceUrl.replace(/\/$/, '')));
  }
  return parsed;
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/status' && req.method === 'GET') {
    return json(res, 200, { configured: Boolean(API_KEY), model: MODEL, provider: PROVIDER_NAME });
  }
  if (url.pathname === '/api/ai-screen' && req.method === 'POST') {
    try {
      await readBody(req);
      const dataset = await runAiResearch();
      return json(res, 200, { ...dataset, provider: `${PROVIDER_NAME} Responses API`, model: MODEL, generatedAt: new Date().toISOString(), disclaimer: 'AI research estimates are preliminary. Verify every property against its cited paper, a device simulator, and a mission-specific radiation analysis before using the results as scientific findings.' });
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      return json(res, error.status || 502, { error: error.message || 'AI research request failed.' });
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed.' });
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'Invalid path.' }); }
  if (pathname === '/') pathname = '/index.html';
  const target = path.resolve(ROOT, `.${pathname}`);
  if (!target.startsWith(`${ROOT}${path.sep}`)) return json(res, 403, { error: 'Forbidden.' });
  fs.stat(target, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': mime[path.extname(target)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`Space PV Lab running at http://localhost:${PORT} (${API_KEY ? `${PROVIDER_NAME} API configured` : `${PROVIDER_NAME} API key not set`})`));
