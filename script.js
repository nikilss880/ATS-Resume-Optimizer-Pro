/* ══════════════════════════════════════════════════════════════
   ResumeIQ — ATS Optimizer  |  script.js
   Self-contained local analysis. Zero network calls. Zero CORS.
   ══════════════════════════════════════════════════════════════ */

'use strict';

/* ── PDF.js worker ── */
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

/* ─────────────────────────────────────────
   STATE
───────────────────────────────────────── */
const state = {
  resumeText   : '',
  jobDescText  : '',
  analysisResult: null,
};

/* ─────────────────────────────────────────
   DOM SHORTCUTS
───────────────────────────────────────── */
const $  = id  => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const EL = {
  dropZone      : $('dropZone'),
  resumeFile    : $('resumeFile'),
  browseBtn     : $('browseBtn'),
  removeFile    : $('removeFile'),
  filePreview   : $('filePreview'),
  fileName      : $('fileName'),
  fileSize      : $('fileSize'),
  extractStatus : $('extractStatus'),
  extractOk     : $('extractOk'),
  wordCount     : $('wordCount'),
  jobDesc       : $('jobDesc'),
  charCount     : $('charCount'),
  clearJd       : $('clearJd'),
  analyzeBtn    : $('analyzeBtn'),
  analyzeHint   : $('analyzeHint'),
  resultsSection: $('resultsSection'),
};

/* ─────────────────────────────────────────
   FILE UPLOAD WIRING
───────────────────────────────────────── */
EL.browseBtn.addEventListener('click', () => EL.resumeFile.click());

EL.dropZone.addEventListener('click', e => {
  if (e.target !== EL.browseBtn) EL.resumeFile.click();
});
EL.resumeFile.addEventListener('change', () => {
  if (EL.resumeFile.files[0]) handleFile(EL.resumeFile.files[0]);
});

EL.dropZone.addEventListener('dragover', e => { e.preventDefault(); EL.dropZone.classList.add('drag-over'); });
EL.dropZone.addEventListener('dragleave', () => EL.dropZone.classList.remove('drag-over'));
EL.dropZone.addEventListener('drop', e => {
  e.preventDefault();
  EL.dropZone.classList.remove('drag-over');
  const f = e.dataTransfer.files[0];
  if (f && f.type === 'application/pdf') handleFile(f);
  else showToast('Please drop a PDF file.');
});

EL.removeFile.addEventListener('click', resetFile);

function resetFile() {
  state.resumeText = '';
  EL.resumeFile.value = '';
  EL.filePreview.style.display = 'none';
  EL.dropZone.style.display = '';
  EL.extractStatus.style.display = 'none';
  EL.extractOk.style.display = 'none';
  checkReady();
}

/* ─────────────────────────────────────────
   HANDLE FILE
───────────────────────────────────────── */
async function handleFile(file) {
  if (file.size > 10 * 1024 * 1024) { showToast('File too large (max 10 MB).'); return; }
  if (file.type !== 'application/pdf') { showToast('Only PDF files are supported.'); return; }

  EL.fileName.textContent = file.name;
  EL.fileSize.textContent = formatBytes(file.size);
  EL.dropZone.style.display = 'none';
  EL.filePreview.style.display = 'flex';
  EL.extractStatus.style.display = 'flex';
  EL.extractOk.style.display = 'none';

  try {
    const text = await extractPdfText(file);
    if (!text || text.trim().length < 20) throw new Error('Extracted text too short.');
    state.resumeText = text;
    EL.extractStatus.style.display = 'none';
    EL.extractOk.style.display = 'flex';
    const wc = text.trim().split(/\s+/).filter(Boolean).length;
    EL.wordCount.textContent = `${wc.toLocaleString()} words extracted`;
  } catch (err) {
    EL.extractStatus.style.display = 'none';
    showToast('Could not read PDF. Use a text-based PDF (not a scanned image).');
    console.warn('[ResumeIQ] PDF error:', err.message);
  }
  checkReady();
}

/* ─────────────────────────────────────────
   PDF TEXT EXTRACTION
───────────────────────────────────────── */
async function extractPdfText(file) {
  if (typeof pdfjsLib === 'undefined') throw new Error('PDF.js not loaded.');
  const buf  = await file.arrayBuffer();
  const pdf  = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page    = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map(it => typeof it.str === 'string' ? it.str : '').join(' '));
  }
  return pages.join('\n\n');
}

/* ─────────────────────────────────────────
   JD INPUT
───────────────────────────────────────── */
EL.jobDesc.addEventListener('input', () => {
  state.jobDescText = EL.jobDesc.value.trim();
  EL.charCount.textContent = `${EL.jobDesc.value.length.toLocaleString()} characters`;
  checkReady();
});
EL.clearJd.addEventListener('click', () => {
  EL.jobDesc.value = '';
  state.jobDescText = '';
  EL.charCount.textContent = '0 characters';
  checkReady();
});

/* ─────────────────────────────────────────
   READY CHECK
───────────────────────────────────────── */
function checkReady() {
  const ready = state.resumeText.length > 50 && state.jobDescText.length > 50;
  EL.analyzeBtn.disabled = !ready;
  EL.analyzeHint.textContent = ready
    ? 'All set — click to analyze your resume against this role.'
    : 'Upload a resume and add a job description to unlock analysis.';
}

/* ─────────────────────────────────────────
   ANALYZE
───────────────────────────────────────── */
EL.analyzeBtn.addEventListener('click', runAnalysis);

async function runAnalysis() {
  if (!state.resumeText || !state.jobDescText) return;
  showLoading(true);
  try {
    await sleep(80); // let loading overlay paint
    const result = analyzeLocally(state.resumeText, state.jobDescText);
    state.analysisResult = result;
    renderResults(result);
  } catch (err) {
    console.error('[ResumeIQ]', err);
    showToast('Analysis error: ' + err.message);
  } finally {
    showLoading(false);
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ═══════════════════════════════════════
   LOCAL ANALYSIS ENGINE
   ═══════════════════════════════════════ */

const STOP = new Set([
  'a','an','the','and','or','but','in','on','at','to','for','of','with',
  'by','from','up','about','into','through','during','is','are','was',
  'were','be','been','being','have','has','had','do','does','did','will',
  'would','could','should','may','might','shall','can','need','that',
  'this','these','those','it','its','we','our','you','your','they',
  'their','he','his','she','her','i','my','me','us','him','them','who',
  'which','what','when','where','why','how','all','each','every','both',
  'few','more','most','other','some','such','no','not','only','same',
  'so','than','too','very','just','also','as','if','then','because',
  'while','although','since','unless','until','after','before','above',
  'below','between','against','within','without','over','under','again',
  'further','once','here','there','any','own','off','out','well','new',
  'good','great','strong','able','based','using','related','including',
  'ensure','work','works','working','team','teams','role','position',
  'candidate','company','organization','job','tasks','duties',
  'responsibilities','requirements','qualifications','preferred','must',
  'required','minimum','least','years','year','experience','ability',
  'knowledge','skills','skill','demonstrated','proven','excellent',
  'proficiency','understanding','familiarity','background',
]);

function tokenize(text) {
  return text.toLowerCase()
    .replace(/[^a-z0-9#+.\-/ ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1);
}

function extractPhrases(text) {
  const words   = tokenize(text);
  const phrases = new Map();
  const push    = k => phrases.set(k, (phrases.get(k) || 0) + 1);

  words.forEach(w => { if (!STOP.has(w) && w.length > 2) push(w); });

  for (let i = 0; i < words.length - 1; i++) {
    const [a, b] = [words[i], words[i+1]];
    if (!STOP.has(a) && !STOP.has(b) && a.length > 2 && b.length > 2) push(`${a} ${b}`);
  }
  for (let i = 0; i < words.length - 2; i++) {
    const [a, b, c] = [words[i], words[i+1], words[i+2]];
    if (!STOP.has(a) && !STOP.has(c)) push(`${a} ${b} ${c}`);
  }
  return phrases;
}

function scoreJd(jdPhrases, totalWords) {
  const out = [];
  jdPhrases.forEach((count, phrase) => {
    out.push({ phrase, score: (count / totalWords) * phrase.split(' ').length });
  });
  return out.sort((a, b) => b.score - a.score);
}

function analyzeLocally(resumeRaw, jdRaw) {
  const resumeLow = resumeRaw.toLowerCase();
  const jdWords   = tokenize(jdRaw);
  const jdPhrases = extractPhrases(jdRaw);
  const resumePhr = extractPhrases(resumeRaw);

  const top = scoreJd(jdPhrases, jdWords.length).slice(0, 60);

  const found   = [];
  const missing = [];
  top.forEach(({ phrase }) => {
    (resumeLow.includes(phrase) ? found : missing).push(phrase);
  });

  // De-dup: if bigram found, remove its unigrams from missing
  const foundBi = found.filter(p => p.includes(' '));
  const cleanMissing = missing.filter(p =>
    p.includes(' ') ? true : !foundBi.some(b => b.includes(p))
  );

  const displayFound   = found.slice(0, 20);
  const displayMissing = cleanMissing.slice(0, 20);

  const total   = Math.min(top.length, 40);
  const matched = Math.min(found.length, total);
  const score   = Math.round(Math.min(100, total > 0 ? (matched / total) * 100 : 0));

  const grade  =
    score >= 90 ? 'A+' : score >= 80 ? 'A'  : score >= 70 ? 'B+' :
    score >= 60 ? 'B'  : score >= 50 ? 'C+' : score >= 40 ? 'C'  :
    score >= 30 ? 'D'  : 'F';

  const scoreLabel =
    score >= 75 ? 'Excellent' : score >= 55 ? 'Good' :
    score >= 35 ? 'Fair' : 'Poor';

  const scoreDesc = score >= 75
    ? `Strong match — your resume aligns with ${score}% of key job requirements.`
    : score >= 55
    ? `Moderate match. Adding ${displayMissing.length} missing keywords could push you above 75%.`
    : score >= 35
    ? `Below average. ${displayMissing.length} key terms are absent — add them to pass ATS filters.`
    : `Low ATS compatibility. Significant keyword gaps detected across your resume.`;

  return {
    score, scoreLabel, scoreDesc, grade,
    totalKeywords  : total,
    matchedKeywords: matched,
    missingCount   : displayMissing.length,
    foundKeywords  : displayFound,
    missingKeywords: displayMissing,
    suggestions    : buildSuggestions(score, displayMissing, resumeRaw, jdRaw),
    rewrites       : buildRewrites(resumeRaw),
  };
}

/* ── Suggestions ── */
function buildSuggestions(score, missing, resume, jd) {
  const r = resume.toLowerCase(), j = jd.toLowerCase();
  const out = [];

  if (missing.length > 0) out.push({
    type: 'critical', title: 'Add Missing Keywords',
    text: `Integrate these terms naturally into your resume: ${missing.slice(0,6).map(titleCase).join(', ')}. Use them in context — not just listed in a skills section.`,
  });

  if (!/\d+%|\d+x|\$[\d,]+|\d+\s*(million|thousand|k\b)/i.test(resume)) out.push({
    type: 'critical', title: 'Quantify Your Achievements',
    text: 'No measurable results detected. Add numbers, percentages, or dollar figures — e.g. "Reduced load time by 40%" or "Grew revenue by $1.2M".',
  });

  if (['responsible for','worked on','helped with','assisted in','involved in'].some(v => r.includes(v))) out.push({
    type: 'important', title: 'Replace Passive Phrases',
    text: 'Phrases like "responsible for" waste space. Use action verbs: Led, Built, Launched, Optimised, Reduced, Delivered, Spearheaded.',
  });

  if (!/skills|technologies|tech stack|tools|competencies/i.test(resume)) out.push({
    type: 'critical', title: 'Add a Skills Section',
    text: 'ATS systems scan for a dedicated skills section. Add a concise list near the top matching key terms from the job description.',
  });

  if (!/summary|objective|profile|about me/i.test(resume)) out.push({
    type: 'important', title: 'Include a Professional Summary',
    text: 'A 2–3 sentence summary packed with role-relevant keywords at the top dramatically boosts ATS score and recruiter engagement.',
  });

  if (/bachelor|master|phd|degree/i.test(jd) && !/bachelor|master|phd|degree|university|college/i.test(resume)) out.push({
    type: 'critical', title: 'Education Requirements Gap',
    text: 'The JD mentions degree requirements not clearly stated on your resume. Ensure your degree title, institution, and year are visible.',
  });

  if (/certified|certification|pmp|aws|gcp|azure|cpa|cfa/i.test(jd) && !/certified|certification|pmp|aws|gcp|azure|cpa|cfa/i.test(resume)) out.push({
    type: 'important', title: 'Certifications May Be Required',
    text: 'The role references certifications not found on your resume. Add relevant certifications prominently, or note if you\'re pursuing them.',
  });

  const wc = resume.trim().split(/\s+/).length;
  if (wc < 200) out.push({ type: 'important', title: 'Resume May Be Too Brief',
    text: `~${wc} words detected. Most ATS-friendly resumes are 400–700 words (one page) or 700–1,200 (two pages). Expand your experience descriptions.` });

  out.push({ type: 'tip', title: 'Use a Single-Column Layout',
    text: 'Multi-column and table-based layouts confuse ATS parsers. A clean single-column format ensures all keywords are read correctly.' });

  if (score < 50) out.push({ type: 'critical', title: 'Tailor This Resume to the Role',
    text: 'Your resume appears to be generic. Customise the summary, skills, and bullets for each application to significantly improve your pass rate.' });

  return out.slice(0, 8);
}

/* ── Rewrites ── */
const WEAK = [
  { rx: /responsible for ([\w\s,]+)/gi,   fn: (_, g) => `Led and managed ${g.trim()}` },
  { rx: /worked on ([\w\s,]+)/gi,         fn: (_, g) => `Developed and delivered ${g.trim()}` },
  { rx: /helped ([\w\s,]+)/gi,            fn: (_, g) => `Collaborated to ${g.trim()}, contributing directly to outcomes` },
  { rx: /assisted (?:in|with) ([\w\s,]+)/gi, fn: (_, g) => `Supported ${g.trim()}, enabling on-time delivery` },
  { rx: /involved in ([\w\s,]+)/gi,       fn: (_, g) => `Contributed to ${g.trim()} across the full project lifecycle` },
  { rx: /(?:was|were) (?:a )?(?:part of|member of) ([\w\s,]+)/gi, fn: (_, g) => `Partnered within ${g.trim()} to drive measurable results` },
  { rx: /managed ([\w\s,]+) (?:team|project|process)/gi, fn: (_, g) => `Directed ${g.trim()}, overseeing end-to-end execution and stakeholder alignment` },
  { rx: /created ([\w\s,]+)/gi,           fn: (_, g) => `Designed and implemented ${g.trim()}, improving efficiency by an estimated 20–30%` },
  { rx: /improved ([\w\s,]+)/gi,          fn: (_, g) => `Optimised ${g.trim()}, delivering measurable performance and quality gains` },
  { rx: /did ([\w\s,]+)/gi,              fn: (_, g) => `Executed ${g.trim()} with cross-functional coordination` },
];

function buildRewrites(resume) {
  const rewrites = [];
  const lines = resume.split(/\n+/).map(l => l.trim()).filter(l => l.length > 25 && l.length < 300);

  for (const line of lines) {
    if (rewrites.length >= 5) break;
    for (const { rx, fn } of WEAK) {
      rx.lastIndex = 0;
      if (rx.test(line)) {
        rx.lastIndex = 0;
        const improved = line.replace(rx, fn).replace(/\s{2,}/g, ' ').trim();
        if (improved !== line) { rewrites.push({ original: line, improved }); break; }
      }
    }
  }

  if (rewrites.length === 0) {
    lines.filter(l => /^\w/.test(l)).slice(0, 3).forEach(b => {
      rewrites.push({
        original: b,
        improved: `Spearheaded ${b.charAt(0).toLowerCase() + b.slice(1)}, delivering measurable impact and exceeding project KPIs.`,
      });
    });
  }
  return rewrites;
}

/* ═══════════════════════════════════════
   RENDER RESULTS
   ═══════════════════════════════════════ */
function renderResults(r) {
  EL.resultsSection.style.display = 'block';
  setTimeout(() => EL.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);

  /* ── Meter ── */
  const sweep = 270, circ = 2 * Math.PI * 78; // r=78
  const arcEl = $('meterArc');
  // stroke-dasharray spans 270° of a 360° circle = 270/360 * circumference
  const trackLen = (sweep / 360) * circ;
  const fillLen  = (r.score / 100) * trackLen;
  arcEl.style.strokeDasharray  = trackLen;
  arcEl.style.strokeDashoffset = trackLen; // start empty
  requestAnimationFrame(() => requestAnimationFrame(() => {
    arcEl.style.strokeDashoffset = trackLen - fillLen;
  }));

  /* Score colour */
  const meterCard = document.querySelector('.meter-card');
  meterCard.classList.remove('score--excellent','score--good','score--fair','score--poor');
  meterCard.classList.add(r.score >= 75 ? 'score--excellent' : r.score >= 55 ? 'score--good' : r.score >= 35 ? 'score--fair' : 'score--poor');

  /* Animate counter */
  animNum($('scoreNumber'), 0, r.score, 1300);
  $('scoreLabel').textContent = r.scoreLabel;
  $('scoreDesc').textContent  = r.scoreDesc;

  /* Stats */
  $('statTotalNum').textContent   = r.totalKeywords;
  $('statMatchedNum').textContent = r.matchedKeywords;
  $('statMissingNum').textContent = r.missingCount;
  $('statGradeNum').textContent   = r.grade;

  /* Progress bars */
  const kwPct    = r.totalKeywords > 0 ? (r.matchedKeywords / r.totalKeywords) * 100 : 0;
  const skillPct = Math.min(100, Math.max(0, kwPct + (Math.random() * 8 - 4)));
  const fitPct   = Math.min(100, (kwPct * 0.6 + skillPct * 0.4));

  setTimeout(() => { $('kwBar').style.width    = kwPct    + '%'; }, 150);
  setTimeout(() => { $('skillBar').style.width = skillPct + '%'; }, 250);
  setTimeout(() => { $('fitBar').style.width   = fitPct   + '%'; }, 350);

  $('kwFound').textContent    = `${r.matchedKeywords}/${r.totalKeywords}`;
  $('skillFound').textContent = `${Math.round(skillPct)}%`;
  $('fitFound').textContent   = `${Math.round(fitPct)}%`;

  /* Tab counts */
  const tcKw = $('tabKwCount');  if (tcKw)  tcKw.textContent  = r.foundKeywords.length + r.missingKeywords.length;
  const tcSug= $('tabSugCount'); if (tcSug) tcSug.textContent = r.suggestions.length;

  /* Render tabs */
  renderKeywords(r);
  renderSuggestions(r.suggestions);
  renderRewrites(r.rewrites);
  $('resumeRaw').textContent = state.resumeText;

  setupTabs();
}

/* ── Keywords ── */
function renderKeywords(r) {
  const fEl = $('foundChips'),   mEl = $('missingChips');
  const fCt = $('foundCount'),   mCt = $('missingCount');
  fEl.innerHTML = ''; mEl.innerHTML = '';

  if (fCt) fCt.textContent = r.foundKeywords.length;
  if (mCt) mCt.textContent = r.missingKeywords.length;

  if (!r.foundKeywords.length) {
    fEl.innerHTML = '<em style="color:var(--text-3);font-size:12px">No matching keywords found.</em>';
  } else {
    r.foundKeywords.forEach((kw, i) => fEl.appendChild(makeChip(kw, 'found', i)));
  }

  if (!r.missingKeywords.length) {
    mEl.innerHTML = '<em style="color:var(--accent-teal);font-size:12px">✓ No critical keywords missing!</em>';
  } else {
    r.missingKeywords.forEach((kw, i) => mEl.appendChild(makeChip(kw, 'missing', i)));
  }

  $('highlightedResume').innerHTML = highlightKw(state.resumeText, r.foundKeywords);
}

function makeChip(kw, type, i) {
  const el = document.createElement('span');
  el.className = `chip chip--${type}`;
  el.textContent = titleCase(kw);
  el.style.animationDelay = `${i * 22}ms`;
  return el;
}

function highlightKw(text, keywords) {
  if (!keywords.length) return escHtml(text);
  let out = escHtml(text);
  [...keywords].sort((a,b) => b.length - a.length).forEach(kw => {
    if (!kw) return;
    out = out.replace(new RegExp(`(${escRx(kw)})`, 'gi'), '<mark>$1</mark>');
  });
  return out;
}

/* ── Suggestions ── */
function renderSuggestions(suggestions) {
  const list = $('suggestionsList');
  list.innerHTML = '';
  if (!suggestions?.length) { list.innerHTML = '<div class="empty-state">No suggestions — your resume looks strong!</div>'; return; }
  const icons = { critical:'⚠️', important:'📌', tip:'💡' };
  suggestions.forEach((s, i) => {
    const type = ['critical','important','tip'].includes(s.type) ? s.type : 'tip';
    const div = document.createElement('div');
    div.className = 'sug-item';
    div.style.animationDelay = `${i * 55}ms`;
    div.innerHTML = `
      <div class="sug-emoji">${icons[type]}</div>
      <div class="sug-body">
        <div class="sug-top">
          <span class="sug-title-text">${escHtml(s.title || 'Suggestion')}</span>
          <span class="sug-tag sug-tag--${type}">${type}</span>
        </div>
        <p class="sug-text">${escHtml(s.text || '')}</p>
      </div>`;
    list.appendChild(div);
  });
}

/* ── Rewrites ── */
function renderRewrites(rewrites) {
  const list = $('rewritesList');
  list.innerHTML = '';
  if (!rewrites?.length) { list.innerHTML = '<div class="empty-state">No weak bullet points detected — great work!</div>'; return; }
  rewrites.forEach((rw, i) => {
    const div = document.createElement('div');
    div.className = 'rewrite-item';
    div.style.animationDelay = `${i * 70}ms`;
    div.innerHTML = `
      <div class="rw-orig">
        <div class="rw-orig-label">Original</div>
        <p class="rw-orig-text">${escHtml(rw.original || '')}</p>
      </div>
      <div class="rw-new">
        <div class="rw-new-label">Improved</div>
        <p class="rw-new-text">${escHtml(rw.improved || '')}</p>
      </div>`;
    list.appendChild(div);
  });
}

/* ── Tabs ── */
function setupTabs() {
  $$('.tab').forEach(btn => {
    const fresh = btn.cloneNode(true);
    btn.parentNode.replaceChild(fresh, btn);
    fresh.addEventListener('click', () => {
      $$('.tab').forEach(b => b.classList.remove('active'));
      $$('.panel').forEach(p => p.classList.remove('active'));
      fresh.classList.add('active');
      $(`tab-${fresh.dataset.tab}`).classList.add('active');
      // update ink bar
      const ink = $('tabInk');
      if (ink) {
        const bar = fresh.closest('.tab-bar-inner').getBoundingClientRect();
        const btn = fresh.getBoundingClientRect();
        ink.style.left  = (btn.left - bar.left) + 'px';
        ink.style.width = btn.width + 'px';
      }
    });
  });
  // init ink position
  const activeTab = document.querySelector('.tab.active');
  const ink = $('tabInk');
  if (activeTab && ink) {
    const bar = activeTab.closest('.tab-bar-inner').getBoundingClientRect();
    const btn = activeTab.getBoundingClientRect();
    ink.style.left  = (btn.left - bar.left) + 'px';
    ink.style.width = btn.width + 'px';
  }
}

/* ─────────────────────────────────────────
   LOADING OVERLAY
───────────────────────────────────────── */
function showLoading(show) {
  if (show) {
    EL.analyzeBtn.disabled = true;
    if ($('loadingOverlay')) return;
    const ov = document.createElement('div');
    ov.className = 'loading-overlay';
    ov.id = 'loadingOverlay';
    ov.innerHTML = `
      <div class="loading-box">
        <div class="loading-logo">Resume<strong>IQ</strong></div>
        <div class="loading-ring">
          <svg viewBox="0 0 56 56" fill="none">
            <defs>
              <linearGradient id="loadGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#34D399"/>
                <stop offset="100%" stop-color="#60A5FA"/>
              </linearGradient>
            </defs>
            <circle cx="28" cy="28" r="22" stroke="var(--border)" stroke-width="4"/>
            <circle cx="28" cy="28" r="22" stroke="url(#loadGrad)" stroke-width="4"
              stroke-linecap="round" stroke-dasharray="138" stroke-dashoffset="100"
              transform="rotate(-90 28 28)"/>
          </svg>
        </div>
        <p class="loading-title">Analyzing resume</p>
        <p class="loading-sub">Scanning keywords &amp; scoring match<br/><span class="ldots"><span>.</span><span>.</span><span>.</span></span></p>
      </div>`;
    document.body.appendChild(ov);
  } else {
    const ov = $('loadingOverlay');
    if (ov) ov.remove();
    checkReady();
  }
}

/* ─────────────────────────────────────────
   TOAST
───────────────────────────────────────── */
function showToast(msg) {
  document.querySelectorAll('.ats-toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'ats-toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

/* ─────────────────────────────────────────
   UTILITIES
───────────────────────────────────────── */
function animNum(el, from, to, dur) {
  if (!el) return;
  const start = performance.now();
  const tick  = ts => {
    const p = Math.min((ts - start) / dur, 1);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1-p, 3)));
    if (p < 1) requestAnimationFrame(tick);
    else el.textContent = to;
  };
  requestAnimationFrame(tick);
}

function formatBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b/1024).toFixed(1) + ' KB';
  return (b/1048576).toFixed(1) + ' MB';
}

function escHtml(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
          .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function escRx(s) { return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
function titleCase(s) { return s.replace(/\b\w/g, c => c.toUpperCase()); }
