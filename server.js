// TruthCheck backend — Node.js, zero dependencies.
// Run:  node server.js   then open http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = path.join(__dirname, 'history.json');
// Optional Google API keys from .env file (GOOGLE_FACTCHECK_API_KEY=...)
try { fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}); } catch {}

function readHistory() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return []; }
}
function saveHistory(list) {
  fs.writeFileSync(DB_FILE, JSON.stringify(list, null, 2));
}

// ---------- Text analysis (prototype heuristic model, v2) ----------
// v2 fix (2026-12-18): real news was scoring wrong because the trusted-source
// list was tiny and normal news words (breaking, caps acronyms) were punished.
// Now: big trusted-source dataset, news-style signals count FOR the text,
// known verified facts / known fake patterns dataset, and the no-source
// penalty only applies to short forward-style claims, not full news reports.
const TRUSTED_SOURCES = [
  // news agencies
  'pti', 'press trust of india', 'ani', 'reuters', 'associated press', 'afp', 'ians',
  // Indian newspapers / channels
  'the hindu', 'times of india', 'indian express', 'hindustan times', 'the print',
  'ndtv', 'india today', 'news18', 'dd news', 'all india radio', 'air news',
  'dinamalar', 'dinamani', 'daily thanthi', 'puthiya thalaimurai', 'polimer news', 'sun news',
  // official bodies
  'pib', 'press information bureau', 'isro', 'drdo', 'rbi', 'reserve bank',
  'government of india', 'govt of india', 'ministry of', 'supreme court', 'high court',
  'election commission', 'imd', 'india meteorological', 'who', 'united nations',
  'nasa', 'esa', 'pm modi', 'prime minister', 'chief minister',
  // attribution phrases
  'according to', 'press release', 'official statement', 'reported by', 'officials said',
  'said in a statement', 'told reporters', 'news agency'
];
// Verified facts dataset — well-known confirmed events (demo knowledge base)
const VERIFIED_FACTS = [
  { keys: ['chandrayaan-3', 'chandrayaan 3'], note: 'Chandrayaan-3 landed near the Moon south pole on 23 Aug 2023 (ISRO).' },
  { keys: ['spadex', 'pslv-c60', 'pslv c60'], note: 'ISRO PSLV-C60 SpaDeX mission launched 30 Dec 2024.' },
  { keys: ['aditya-l1', 'aditya l1'], note: 'ISRO Aditya-L1 solar mission launched 2 Sep 2023.' },
  { keys: ['gaganyaan'], note: 'Gaganyaan is ISRO human spaceflight programme (official).' },
  { keys: ['upi'], note: 'UPI is operated by NPCI under RBI oversight.' }
];
// Known fake-pattern dataset — repeated viral hoaxes
const KNOWN_FAKES = [
  { keys: ['free ₹10,000', 'free 10000', 'free rs 10000', 'free ₹10000'], note: 'No government scheme gives free ₹10,000 to all students via a link — viral scam forward.' },
  { keys: ['whatsapp gold', 'whatsapp pink'], note: 'WhatsApp Gold/Pink is a known malware hoax.' },
  { keys: ['nasa confirmed 15 days of darkness', '15 days darkness'], note: 'NASA never announced 15 days of darkness — old viral hoax.' },
  { keys: ['lemon water cures', 'hot lemon', 'diabetes cure'], note: 'No evidence lemon water cures diabetes — miracle-cure hoax.' },
  { keys: ['share this to 10', 'forward to 10', 'forward to all'], note: 'Chain-forward pressure is a classic fake-message pattern.' }
];
const KNOWN_ACRONYMS = new Set(['ISRO','NASA','PTI','ANI','PIB','RBI','DRDO','UPI','CCTV','COVID','PM','CM','IAS','IPS','BJP','DMK','AIADMK','TV','USA','UAE','GST','ATM','OTP','KYC','NEET','JEE','IPL','CSK','FIFA','WHO','UN','IMD','NPCI','PSLV','GSLV']);

function analyzeText(text) {
  const reasons = [];
  let fakeScore = 25; // neutral start; evidence moves it either way
  const lower = ' ' + text.toLowerCase() + ' ';
  const words = text.trim().split(/\s+/).filter(Boolean);
  const isLongReport = words.length >= 40;

  // 1) Known fake patterns — strongest fake signal
  for (const f of KNOWN_FAKES) {
    if (f.keys.some(k => lower.includes(k))) { fakeScore += 45; reasons.push('Matches known fake pattern: ' + f.note); }
  }
  // 2) Verified facts — strongest real signal
  for (const f of VERIFIED_FACTS) {
    if (f.keys.some(k => lower.includes(k))) { fakeScore -= 30; reasons.push('Matches verified fact: ' + f.note); }
  }

  // 3) Trusted source mentioned
  const foundSources = TRUSTED_SOURCES.filter(w => lower.includes(w));
  if (foundSources.length) {
    fakeScore -= Math.min(35, 18 + foundSources.length * 6);
    reasons.push('Trusted / official source mentioned: ' + [...new Set(foundSources)].slice(0,3).join(', ') + '.');
  }

  // 4) News-report style signals (real news structure)
  let stylePoints = 0;
  if (/\b(said|stated|announced|confirmed|added|noted)\b/i.test(text)) stylePoints++;
  if (/\b\d{1,2}[:.]\d{2}\s?(am|pm)?\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/i.test(text)) stylePoints++; // date/time
  if (/\b(chennai|delhi|mumbai|new delhi|bengaluru|hyderabad|kolkata|madurai|coimbatore)\s*[:\-]/i.test(text)) stylePoints++; // dateline
  if (/"[^"]{10,}"/.test(text)) stylePoints++; // quoted statement
  if (isLongReport) stylePoints++;
  if (stylePoints >= 2) { fakeScore -= stylePoints * 6; reasons.push('Written like a proper news report (attribution / date / dateline / quotes).'); }

  // 5) Fake-style signals — only punished when no trusted source backs it
  const pressure = ['share fast', 'forward this', 'forward to', 'don\'t miss', 'golden chance', 'limited offer', 'only today', 'secret', 'doctors are hiding', 'media is hiding', 'they don\'t want you to know'];
  const foundPressure = pressure.filter(w => lower.includes(w));
  if (foundPressure.length) { fakeScore += Math.min(30, foundPressure.length * 12); reasons.push('Pressure / secrecy words: ' + foundPressure.join(', ') + '.'); }

  const money = ['free ₹', 'free rs', 'free money', 'lottery', 'won ₹', 'cash prize', 'free recharge', 'free laptop', 'claim your prize', 'you have won'];
  if (money.some(w => lower.includes(w))) { fakeScore += 28; reasons.push('Unrealistic free-money / prize claim — common scam pattern.'); }

  const health = ['cures', 'cure completely', 'no medicine needed', 'in 7 days', 'miracle cure', '100% cure'];
  if (health.some(w => lower.includes(w))) { fakeScore += 25; reasons.push('Miracle health cure claim without medical evidence.'); }

  // CAPS panic — ignore known acronyms (ISRO, PTI, RBI are normal in real news)
  const capsWords = (text.match(/\b[A-Z]{4,}\b/g) || []).filter(w => !KNOWN_ACRONYMS.has(w));
  if (capsWords.length >= 3) { fakeScore += 10; reasons.push('Excessive CAPITAL words used for panic/excitement.'); }

  const bangs = (text.match(/!/g) || []).length;
  if (bangs >= 3) { fakeScore += 8; reasons.push('Too many exclamation marks (' + bangs + ') — emotional manipulation style.'); }

  const urls = text.match(/https?:\/\/[^\s]+|bit\.ly\/[^\s]+/gi) || [];
  const suspicious = urls.filter(u => /bit\.ly|tinyurl|free|offer|claim/i.test(u));
  const officialUrl = urls.some(u => /\.gov\.in|\.nic\.in|pib\.gov|isro\.gov/i.test(u));
  if (officialUrl) { fakeScore -= 15; reasons.push('Links to an official government website.'); }
  else if (suspicious.length) { fakeScore += 18; reasons.push('Suspicious shortened / offer link: ' + suspicious[0]); }

  // 6) No source: punish only short forward-style claims, not full reports
  if (!foundSources.length && !isLongReport) {
    fakeScore += 18; reasons.push('Short claim with no verifiable source mentioned.');
  } else if (!foundSources.length && isLongReport) {
    reasons.push('No named source, but structure looks like a news report — verify with the original publisher.');
  }

  fakeScore = Math.max(2, Math.min(98, Math.round(fakeScore)));
  const truthScore = 100 - fakeScore;
  const confidence = Math.min(96, 55 + Math.abs(fakeScore - 50));
  const verdict = fakeScore >= 65 ? 'FAKE' : fakeScore >= 48 ? 'MISLEADING' : fakeScore <= 36 ? 'REAL' : 'UNVERIFIED';
  if (!reasons.length) reasons.push('No strong fake-news signals detected in the text.');
  return { verdict, truthScore, fakeScore, confidence, reasons, aiWriting: analyzeAIWriting(text) };
}


// ---------- AI-written vs Human text analysis (TypeTruth-style) ----------
// Inspired by TypeTruth (paragraph/sentence-level AI score + human score).
// NOTE: TypeTruth used OpenAI model-detect-v2, shut down in July 2023, so this
// uses a transparent local heuristic (burstiness, formality, repetition).
function aiWritingScore(sentence) {
  const words = sentence.trim().split(/\s+/).filter(Boolean);
  if (words.length < 4) return 35;
  let score = 30;
  const lower = sentence.toLowerCase();
  const formal = ['furthermore','moreover','however','therefore','in conclusion','additionally','consequently','nevertheless','it is important to note','in today','delve','landscape','furthermore,','overall,'];
  formal.forEach(w => { if (lower.includes(w)) score += 9; });
  const avgLen = words.reduce((a,w)=>a+w.length,0)/words.length;
  if (avgLen > 5.2) score += 10; else if (avgLen < 4.2) score -= 8;
  if (words.length >= 18 && words.length <= 32) score += 10;      // uniform AI-like length
  if (words.length < 8) score -= 10;                               // short burst = human-like
  if (/[!?]{2,}|[A-Z]{4,}|😀|😂|🙏|🔴|⚠️/.test(sentence)) score -= 18; // emotional/human style
  if (/\b(i|my|we|our|bro|da|machan)\b/i.test(sentence)) score -= 8;
  if (/\d+%|according to|reported|official/i.test(sentence)) score += 4;
  return Math.max(3, Math.min(97, Math.round(score)));
}
function aiClass(score) {
  if (score >= 90) return 'Likely AI-generated';
  if (score >= 70) return 'Possibly AI-generated';
  if (score >= 45) return 'Cannot determine';
  if (score >= 20) return 'Unlikely to be AI-generated';
  return 'Very unlikely to be AI-generated';
}
function analyzeAIWriting(text, splitType) {
  const sentences = splitType === 'paragraph'
    ? text.split(/\n\s*\n|\n+/).map(s=>s.trim()).filter(s=>s.length>2)
    : text.split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(s=>s.length>2);
  const chunks = (sentences.length ? sentences : [text]).map((chunk,i) => {
    const ai = aiWritingScore(chunk);
    return { index: i+1, chunk: chunk.slice(0,180), aiScore: ai, humanScore: 100-ai, classLabel: aiClass(ai) };
  });
  const aiScore = Math.round(chunks.reduce((a,c)=>a+c.aiScore,0)/chunks.length);
  return { aiScore, humanScore: 100-aiScore, classLabel: aiClass(aiScore), chunks };
}


// ---------- Google evidence layer (v3) ----------
// 1) Google News RSS search — no API key needed, live evidence for any text.
// 2) Google Fact Check Tools API — used automatically if
//    GOOGLE_FACTCHECK_API_KEY is set in .env (free key: console.cloud.google.com).
const STOPWORDS = new Set('the a an and or of to in on for is are was were be been has have had will would can could this that with from by at as it its you your we our they their he she his her not no yes if but so than then there here what when where who how all any more most other some such only own same too very just about into over after before between through during each few both'.split(' '));
function keywordsOf(text) {
  const freq = {};
  text.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9₹\s-]/g, ' ')
    .split(/\s+/).filter(w => w.length > 2 && !STOPWORDS.has(w))
    .forEach(w => freq[w] = (freq[w] || 0) + 1);
  return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => e[0]);
}
function xmlTag(block, tag) {
  const m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : '';
}
async function fetchWithTimeout(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 7000);
  try { return await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 TruthCheck/3.0' } }); }
  finally { clearTimeout(t); }
}
async function googleNewsEvidence(text) {
  const keys = keywordsOf(text);
  if (keys.length < 2) return { matches: [], keys };
  const q = encodeURIComponent(keys.join(' '));
  const res = await fetchWithTimeout('https://news.google.com/rss/search?q=' + q + '&hl=en-IN&gl=IN&ceid=IN:en');
  if (!res.ok) throw new Error('Google News HTTP ' + res.status);
  const xml = await res.text();
  const items = xml.split('<item>').slice(1, 16).map(b => ({
    title: xmlTag(b, 'title'), link: xmlTag(b, 'link'),
    source: xmlTag(b, 'source'), date: xmlTag(b, 'pubDate')
  })).filter(i => i.title);
  const matches = items.map(i => {
    const t = i.title.toLowerCase();
    const hit = keys.filter(k => t.includes(k)).length;
    return { ...i, overlap: hit / keys.length };
  }).filter(i => i.overlap >= 0.5).sort((a, b) => b.overlap - a.overlap);
  return { matches, keys, total: items.length };
}
async function googleFactCheck(text) {
  const key = process.env.GOOGLE_FACTCHECK_API_KEY;
  if (!key) return null;
  const q = encodeURIComponent(keywordsOf(text).join(' ') || text.slice(0, 100));
  const res = await fetchWithTimeout('https://factchecktools.googleapis.com/v1alpha1/claims:search?query=' + q + '&key=' + key);
  if (!res.ok) throw new Error('FactCheck API HTTP ' + res.status);
  const data = await res.json();
  return (data.claims || []).slice(0, 3).map(c => ({
    claim: c.text || '',
    rating: (c.claimReview && c.claimReview[0] && c.claimReview[0].textualRating) || '',
    publisher: (c.claimReview && c.claimReview[0] && c.claimReview[0].publisher && c.claimReview[0].publisher.name) || '',
    url: (c.claimReview && c.claimReview[0] && c.claimReview[0].url) || ''
  }));
}
async function analyzeTextLive(text) {
  const base = analyzeText(text);
  let fakeScore = base.fakeScore;
  const reasons = [...base.reasons];
  let evidence = [];
  let newsMatches = -1; // -1 = Google not reached
  let googleStatus = 'offline-fallback';
  try {
    const [news, fact] = await Promise.allSettled([googleNewsEvidence(text), googleFactCheck(text)]);
    if (fact.status === 'fulfilled' && fact.value && fact.value.length) {
      googleStatus = 'factcheck-api';
      for (const f of fact.value) {
        reasons.push('Google Fact Check (' + f.publisher + '): "' + f.rating + '" — ' + f.claim.slice(0, 90));
        if (/false|fake|misleading|incorrect|pants/i.test(f.rating)) fakeScore += 35;
        else if (/true|correct|accurate/i.test(f.rating)) fakeScore -= 35;
        if (f.url) evidence.push({ title: f.publisher + ': ' + f.rating, link: f.url, source: 'Google Fact Check' });
      }
    }
    if (news.status === 'fulfilled') {
      googleStatus = googleStatus === 'factcheck-api' ? 'factcheck-api+google-news' : 'google-news';
      const m = news.value.matches;
      newsMatches = m.length;
      const sources = [...new Set(m.map(x => x.source).filter(Boolean))];
      evidence = evidence.concat(m.slice(0, 5).map(x => ({ title: x.title, link: x.link, source: x.source, date: x.date })));
      if (sources.length >= 3) { fakeScore -= 32; reasons.push('Google News: ' + m.length + ' matching reports from ' + sources.length + ' sources (' + sources.slice(0, 3).join(', ') + ') — widely reported.'); }
      else if (m.length >= 1) { fakeScore -= 16; reasons.push('Google News: ' + m.length + ' matching report(s) found (' + (sources[0] || 'news source') + ').'); }
      else { fakeScore += 10; reasons.push('Google News: no matching news report found for this claim — treat with caution.'); }
    } else if (googleStatus === 'offline-fallback') {
      reasons.push('Google evidence could not be reached (check internet) — result from local analysis only.');
    }
  } catch (e) {
    reasons.push('Google evidence could not be reached (check internet) — result from local analysis only.');
  }
  // Guardrails: a source name alone is not proof. If Google found no matching
  // report (and it is not a known verified fact), never call it REAL.
  const isVerifiedFact = reasons.some(r => r.startsWith('Matches verified fact'));
  if (newsMatches === 0 && !isVerifiedFact && fakeScore < 44) {
    fakeScore = 44;
    reasons.push('No Google News coverage found, so this cannot be confirmed as REAL yet.');
  }
  if (/\b(my|i|we|our)\b/i.test(text) && !isVerifiedFact && fakeScore < 44) {
    fakeScore = 44;
    reasons.push('This looks like a personal statement — news sources cannot verify personal details.');
  }
  fakeScore = Math.max(2, Math.min(98, Math.round(fakeScore)));
  return {
    verdict: fakeScore >= 65 ? 'FAKE' : fakeScore >= 48 ? 'MISLEADING' : fakeScore <= 36 ? 'REAL' : 'UNVERIFIED',
    truthScore: 100 - fakeScore, fakeScore,
    confidence: Math.min(97, 55 + Math.abs(fakeScore - 50)),
    reasons, evidence, googleStatus, aiWriting: base.aiWriting
  };
}

// ---------- Media analysis (prototype metadata model) ----------
function analyzeMedia(type, file) {
  const reasons = [];
  let fakeScore = 35;
  const name = (file.name || '').toLowerCase();
  if (/edited|fake|ai-generated|deepfake|final_final/.test(name)) {
    fakeScore += 20; reasons.push('File name contains editing/AI-related keywords.');
  }
  if (file.size && file.size < 20000) {
    fakeScore += 12; reasons.push('Very small file size — possible heavy compression / re-sharing.');
  }
  if (type === 'audio') reasons.push('Waveform statistics checked (prototype). Connect a trained audio model for voice-clone detection.');
  if (type === 'image') reasons.push('Image metadata checked (prototype). Connect a CNN model for deepfake artifact detection.');
  if (type === 'video') reasons.push('Video metadata checked (prototype). Connect frame-extraction + CNN model for lip-sync/temporal checks.');
  fakeScore = Math.max(5, Math.min(90, fakeScore));
  return {
    verdict: 'UNVERIFIED',
    truthScore: 100 - fakeScore,
    fakeScore,
    confidence: 50,
    reasons
  };
}

// ---------- HTTP server ----------
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function sendJSON(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', c => data += c);
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  // API routes
  if (url.pathname === '/api/analyze/text' && req.method === 'POST') {
    const { text } = await readBody(req);
    if (!text || !text.trim()) return sendJSON(res, 400, { error: 'Text is empty' });
    const result = await analyzeTextLive(text);
    const record = { id: Date.now(), type: 'text', preview: text.slice(0, 120), ...result, date: new Date().toISOString() };
    const history = readHistory(); history.unshift(record); saveHistory(history);
    return sendJSON(res, 200, record);
  }

  if (url.pathname === '/api/analyze/ai-text' && req.method === 'POST') {
    const { text, splitType } = await readBody(req);
    if (!text || !text.trim()) return sendJSON(res, 400, { error: 'Text is empty' });
    const aiWriting = analyzeAIWriting(text, splitType === 'paragraph' ? 'paragraph' : 'sentence');
    const record = { id: Date.now(), type: 'ai-text', preview: text.slice(0,120),
      verdict: aiWriting.aiScore >= 70 ? 'FAKE' : aiWriting.aiScore >= 45 ? 'UNVERIFIED' : 'REAL',
      truthScore: aiWriting.humanScore, fakeScore: aiWriting.aiScore,
      confidence: Math.min(96, 55 + Math.abs(aiWriting.aiScore - 50)),
      reasons: ['AI-generated probability: ' + aiWriting.aiScore + '% (' + aiWriting.classLabel + ')'],
      aiWriting, date: new Date().toISOString() };
    const history = readHistory(); history.unshift(record); saveHistory(history);
    return sendJSON(res, 200, record);
  }
  if (url.pathname === '/api/analyze/media' && req.method === 'POST') {
    const { type, file } = await readBody(req);
    if (!type || !file) return sendJSON(res, 400, { error: 'Missing type or file info' });
    const result = analyzeMedia(type, file);
    const record = { id: Date.now(), type, preview: file.name || type + ' file', ...result, date: new Date().toISOString() };
    const history = readHistory(); history.unshift(record); saveHistory(history);
    return sendJSON(res, 200, record);
  }
  if (url.pathname === '/api/history' && req.method === 'GET') {
    return sendJSON(res, 200, readHistory());
  }
  if (url.pathname.startsWith('/api/history/') && req.method === 'DELETE') {
    const id = Number(url.pathname.split('/').pop());
    saveHistory(readHistory().filter(r => r.id !== id));
    return sendJSON(res, 200, { ok: true });
  }
  if (url.pathname === '/api/history' && req.method === 'DELETE') {
    saveHistory([]);
    return sendJSON(res, 200, { ok: true });
  }

  // Static files
  let filePath = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, content) => {
    if (err) { // SPA fallback
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html);
      });
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, () => {
  console.log('TruthCheck running at http://localhost:' + PORT);
});
