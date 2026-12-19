// Remi's page: loads incidents, asks the backend to investigate, and tells the robot how to react.
// Text from the server is always added with textContent, never innerHTML, so logs can't run code here.

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SAMPLES = [
  { label: 'Users logged out', title: 'Users suddenly logged out, 401 errors rising', service: 'auth-service', severity: 'CRITICAL',
    logs: 'JwtException: Signed JWT rejected: no matching key(s) found\n401 rate went from 0.2% to 64% in 3 minutes\nJWT signing key rotated at 03:00' },
  { label: 'Orders stuck', title: 'New orders are not being processed', service: 'order-service', severity: 'HIGH',
    logs: 'Consumer group order-workers lag=81240 on topic orders.created\nDeserializationException: Unexpected character at offset 552019\nRetrying offset 552019 (attempt 4182)' },
  { label: 'Search crashing', title: 'Search pods keep restarting', service: 'search-service', severity: 'HIGH',
    logs: 'Last State: Terminated, Reason: OOMKilled, Exit Code: 137\nHeap usage grows from 400MB to 2GB in about 40 minutes\nRestart count: 11' },
  { label: 'Uploads failing', title: 'Users cannot upload profile photos', service: 'media-service', severity: 'HIGH',
    logs: 'S3Exception: Access Denied (Service: S3, Status Code: 403)\nPUT s3://media-uploads/avatars/u_88123.jpg failed\nUpload error rate 100% since 14:02' },
];

const state = {
  incidents: [],
  selected: null,       // id of the open incident
  useMemory: true,
  busy: false,
  answers: new Map(),   // id -> { on: answer with memory, off: answer without memory }
};

/* ---------- Robot ---------- */

// The page still works if 3D is not available: every call just does nothing
let robot = { setState() {}, setMemory() {}, setOrbs() {}, lookAt() {} };

async function loadRobot() {
  try {
    const { createRobot } = await import('./robot.js');
    robot = createRobot($('robot'), { calm });
    $('robot').classList.add('ready');
    robot.setState('hello', { forMs: 2600 });
  } catch (error) {
    console.warn('3D robot could not start:', error);
    $('robot').classList.add('flat');
  }
}

addEventListener('pointermove', (e) => {
  const box = $('stage').getBoundingClientRect();
  const x = (e.clientX - (box.left + box.width / 2)) / innerWidth;
  const y = (e.clientY - (box.top + box.height * 0.4)) / innerHeight;
  robot.lookAt(clamp(x * 1.8), clamp(y * 1.8));
});
$('robot').addEventListener('click', () => {
  if (!state.busy) robot.setState('hello', { forMs: 1800 });
});

// Mood changes the robot, the background colour and the big word behind it
function setMood(mood, word, options) {
  document.body.dataset.mood = mood;
  robot.setState(mood, options);
  if (word) setGhost(word);
}

function setGhost(word) {
  const box = $('ghost');
  const old = box.lastElementChild;
  if (old?.textContent === word) return;
  const next = el('span', { text: word, style: `--n:${word.length}` });
  box.append(next);
  const time = { duration: calm ? 1 : 700, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' };
  next.animate([{ opacity: 0, transform: 'translateY(35%)' }, { opacity: 1, transform: 'none' }], time);
  if (old) {
    old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-35%)' }], time)
      .finished.then(() => old.remove(), () => {});
  }
}

function say(text) {
  const p = $('speech');
  if (p.dataset.text === text) return;
  p.dataset.text = text;
  p.replaceChildren(...text.split(' ').flatMap((word, i) => [
    el('span', { text: word, style: `--i:${i}` }), document.createTextNode(' '),
  ]));
}

// Short list of what really happened, newest at the bottom
function log(text) {
  const list = $('activity');
  list.append(el('li', { text }));
  while (list.children.length > 6) list.firstElementChild.remove();
}

/* ---------- Backend ---------- */

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  } catch {
    setServer(false);
    throw new Error("I can't reach the server. Check that the app is running, then try again.");
  }
  setServer(true);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || `The server answered with error ${response.status}.`);
  return body;
}
const post = (path, data) => api(path, { method: 'POST', body: data ? JSON.stringify(data) : undefined });

function setServer(online) {
  $('server').dataset.online = online;
  $('server').lastElementChild.textContent = online ? 'Online' : 'Offline';
}

/* ---------- Incident list ---------- */

async function loadIncidents() {
  state.incidents = await api('/api/incidents');
  renderList();
}

function renderList() {
  const open = state.incidents.filter((i) => i.status !== 'RESOLVED').length;
  countTo($('open-count'), open);
  countTo($('done-count'), state.incidents.length - open);

  const list = $('incidents');
  const known = new Set([...list.children].map((li) => li.dataset.id));
  const firstLoad = known.size === 0;

  if (!state.incidents.length) {
    list.replaceChildren(el('li', { class: 'empty', text: 'No incidents yet. Report one and Remi will look into it.' }));
    return;
  }
  list.replaceChildren(...state.incidents.map((incident, index) => {
    const isNew = !known.has(String(incident.id));
    return el('li', { 'data-id': incident.id, class: isNew ? 'enter' : '', style: `--i:${firstLoad ? index : 0}` },
      el('button', {
        type: 'button', class: 'incident', 'data-severity': incident.severity, 'data-status': incident.status,
        'aria-current': incident.id === state.selected ? 'true' : 'false',
        onclick: () => select(incident.id),
      },
        el('span', { class: 'incident-title', text: incident.title }),
        el('span', { class: 'incident-meta' },
          el('span', {}, incident.service, incident.source === 'ALERT' ? el('b', { class: 'tag', text: 'Alert' }) : null),
          el('span', { text: incident.status === 'RESOLVED' ? 'Resolved' : ago(incident.createdAt) }))));
  }));
}

/* ---------- Incident details ---------- */

const current = () => state.incidents.find((i) => i.id === state.selected);

function answersFor(incident) {
  if (!state.answers.has(incident.id)) state.answers.set(incident.id, {});
  const saved = state.answers.get(incident.id);
  // The backend keeps the answer with memory, so opening an old incident costs no AI call
  if (!saved.on && incident.rootCause) {
    saved.on = {
      rootCause: incident.rootCause,
      suggestedFix: incident.suggestedFix,
      memoriesUsed: (incident.memoriesUsed || '').split('\n').filter(Boolean),
      runbookUsed: incident.runbookUsed,
    };
  }
  return saved;
}

function select(id) {
  if (state.busy || (id === state.selected && !$('detail').inert)) return;
  state.selected = id;
  document.body.classList.add('has-incident');
  $('detail').inert = false;
  $('controls').inert = false;
  renderList();
  setMemory(true);
  showSelected();
  renderDetail();
  if (matchMedia('(max-width: 1000px)').matches) $('stage').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
}

// Robot and words that fit the incident which is open now
function showSelected() {
  const incident = current();
  const answer = answersFor(incident)[state.useMemory ? 'on' : 'off'];
  $('activity').replaceChildren();
  log(`Incident ${incident.id} opened`);
  robot.setOrbs(answer ? answer.memoriesUsed.length : 0);
  if (incident.status === 'RESOLVED') {
    setMood('idle', 'Resolved');
    say('This one is fixed, and I remember how.');
  } else if (answer) {
    setMood('present', answer.memoriesUsed.length ? 'Found it' : 'My guess', { forMs: 3200 });
    say(answer.memoriesUsed.length ? "I've seen this before. Here's what I remember." : "I don't have a similar incident, so this is general advice.");
  } else {
    setMood('idle', 'Ready');
    say(state.useMemory ? 'Want me to check if this happened before?' : "My memory is off, so I'll only have these logs.");
  }
}

function setMemory(on) {
  state.useMemory = on;
  document.body.classList.toggle('memory-off', !on);
  for (const b of document.querySelectorAll('[data-memory]')) {
    b.setAttribute('aria-checked', String((b.dataset.memory === 'on') === on));
  }
  robot.setMemory(on);
}

function renderDetail({ fresh = false } = {}) {
  const incident = current();
  const saved = answersFor(incident);
  const answer = saved[state.useMemory ? 'on' : 'off'];
  const resolved = incident.status === 'RESOLVED';

  $('investigate').textContent = answer ? 'Investigate again' : 'Investigate';

  swap($('detail-scroll'), [
    el('header', { class: 'detail-head' },
      el('h2', { text: incident.title }),
      el('p', { class: 'facts' },
        el('span', { class: 'sev', 'data-severity': incident.severity, text: titleCase(incident.severity) }),
        el('span', { text: incident.service }),
        el('span', { text: resolved ? `Resolved ${ago(incident.resolvedAt)}` : `Reported ${ago(incident.createdAt)}` }),
        incident.source === 'ALERT' ? el('span', { class: 'tag', text: 'Created by an alert' }) : null)),
    el('details', { class: 'logs', open: answer ? null : '' },
      el('summary', { text: 'Error logs' }),
      el('pre', { text: incident.logs })),
    answer ? renderAnswer(answer, state.useMemory, fresh) : null,
    saved.on && saved.off
      ? el('button', { type: 'button', class: 'btn btn-quiet wide', text: 'Compare both answers', onclick: openCompare }) : null,
    renderAttempts(incident),
    resolved ? renderResolution(incident) : answer ? renderFeedback(incident, answer) : null,
  ]);
}

function renderAnswer(answer, withMemory, fresh) {
  let order = 0;
  const next = () => `--i:${order++}`;
  const memories = answer.memoriesUsed || [];

  return el('div', { class: fresh ? 'answer fresh' : 'answer' },
    answer.runbookUsed ? el('p', { class: 'source', style: next(), text: `Based on: ${answer.runbookUsed}` }) : null,
    el('section', { class: 'cause', style: next() },
      el('h3', { text: 'Likely cause' }),
      el('p', { text: answer.rootCause })),
    el('section', { style: next() },
      el('h3', { text: 'What to do' }),
      el('ol', { class: 'steps' }, ...toSteps(answer.suggestedFix).map((s) => el('li', { text: s, style: next() })))),
    withMemory ? el('section', { style: next() },
      el('h3', { text: memories.length ? 'What Remi remembered' : 'Nothing similar in memory' }),
      memories.length
        ? el('ul', { class: 'memories' }, ...memories.map((m) => renderMemory(m, next())))
        : el('p', { class: 'soft', text: 'Tell Remi how you fix this one, and it will know next time.' })) : null);
}

// Hindsight returns "fact | When: date | Where: place". Show the fact big and the rest small.
function renderMemory(text, style) {
  const [fact, ...rest] = text.split(' | ');
  const when = rest.find((r) => r.startsWith('When: '))?.slice(6);
  const where = rest.find((r) => r.startsWith('Where: '))?.slice(7);
  return el('li', { style },
    el('p', { text: fact }),
    when || where ? el('p', { class: 'memory-meta' },
      when ? el('span', { text: niceDate(when) }) : null,
      where ? el('span', { text: where }) : null) : null);
}

// Every fix tried for this incident, failed ones included, oldest first
function renderAttempts(incident) {
  const lines = (incident.attempts || '').split('\n').filter(Boolean);
  const resolved = incident.status === 'RESOLVED';
  if (!lines.length || (resolved && lines.length < 2)) return null; // one fix is already shown below
  return el('section', { class: 'attempts' },
    el('h3', { text: 'Tried so far' }),
    el('ul', {}, ...lines.map((line) => {
      const failed = line.includes('DID NOT WORK');
      const text = line.replace(/^- /, '').replace(/\. Result: (WORKED|DID NOT WORK)/, '');
      return el('li', { class: failed ? 'failed' : 'worked' },
        el('span', { class: 'attempt-mark', text: failed ? "Didn't work" : 'Worked' }),
        el('p', { text }));
    })));
}

function renderResolution(incident) {
  return el('section', { class: 'resolution' },
    el('h3', { text: 'Fixed and remembered' }),
    el('p', { text: incident.actualFix || 'No notes were added.' }));
}

function renderFeedback(incident, answer) {
  const box = el('textarea', { name: 'fix', rows: 3, maxlength: 2000, required: '' });
  const when = el('input', { name: 'when', maxlength: 300, autocomplete: 'off', placeholder: 'e.g. only right after a key rotation' });
  const error = el('p', { class: 'form-error', role: 'alert' });
  const send = async (worked) => {
    if (state.busy) return;
    if (!box.value.trim()) {
      error.textContent = 'Write what you did first, so Remi can remember it.';
      box.focus();
      return;
    }
    await teach(incident.id, box.value.trim(), worked, when.value.trim(), error);
  };
  return el('section', { class: 'feedback' },
    el('h3', { text: 'Teach Remi' }),
    el('label', {}, 'What did you do to fix it?', box),
    el('label', {}, 'When does this fix apply? (optional)', when),
    el('button', { type: 'button', class: 'link', text: 'Use the suggested steps',
      onclick: () => { box.value = toSteps(answer.suggestedFix).join(' '); box.focus(); } }),
    error,
    el('div', { class: 'verdict' },
      el('button', { type: 'button', class: 'btn btn-yes', text: 'It worked', onclick: () => send(true) }),
      el('button', { type: 'button', class: 'btn btn-no', text: "It didn't work", onclick: () => send(false) })));
}

/* ---------- Main actions ---------- */

async function investigate() {
  if (state.busy) return;
  const id = state.selected;
  const useMemory = state.useMemory;
  const started = performance.now();
  setBusy(true);
  $('activity').replaceChildren();

  let phase;
  if (useMemory) {
    robot.setOrbs(7);
    setMood('recall', 'Recalling');
    say('Looking through everything we fixed before.');
    log('Searching past incidents');
    phase = setTimeout(() => {
      setMood('think', 'Thinking');
      say('Comparing them with these logs.');
      log('Working out the cause');
    }, 1700);
  } else {
    robot.setOrbs(0);
    setMood('think', 'Guessing');
    say('No memory, so I only have these logs to go on.');
    log('Memory is off');
    log('Working out the cause');
  }

  try {
    const answer = await post(`/api/incidents/${id}/analyze?useMemory=${useMemory}`);
    clearTimeout(phase);
    answersFor(current())[useMemory ? 'on' : 'off'] = answer;

    const found = answer.memoriesUsed.length;
    robot.setOrbs(found);
    if (useMemory) log(found === 1 ? '1 memory used' : `${found} memories used`);
    log(`Answered in ${((performance.now() - started) / 1000).toFixed(1)} seconds`);
    setMood('present', found ? 'Found it' : 'My guess', { forMs: 6000 });
    say(found ? "I've seen this before. Here's what I remember."
      : useMemory ? "I don't have a similar incident, so this is general advice."
        : 'This is my best guess. Turn memory on to see the difference.');
    renderDetail({ fresh: true });
    if (useMemory) loadStats();
  } catch (error) {
    clearTimeout(phase);
    fail(error);
  } finally {
    setBusy(false);
  }
}

async function teach(id, actualFix, worked, conditions, errorBox) {
  setBusy(true);
  errorBox.textContent = '';
  robot.setOrbs(5);
  setMood('recall', 'Learning');
  say('Saving this to my memory.');
  log('Saving your fix');
  try {
    await post(`/api/incidents/${id}/feedback`, { actualFix, worked, conditions: conditions || null });
    await loadIncidents();
    log('Saved to memory');
    robot.setOrbs(worked ? 9 : 2);
    if (worked) {
      setMood('celebrate', 'Learned', { forMs: 2800 });
      say("Got it. Next time this happens, I'll start with your fix.");
    } else {
      setMood('listen', 'Noted', { forMs: 2600 });
      say("Noted. I'll warn the next person not to try that.");
    }
    renderDetail();
    loadStats();
  } catch (error) {
    fail(error);
    errorBox.textContent = error.message;
  } finally {
    setBusy(false);
  }
}

function fail(error) {
  robot.setOrbs(0);
  setMood('sad', 'Hmm', { forMs: 4000 });
  say(error.message);
  log('That did not work');
}

function setBusy(busy) {
  state.busy = busy;
  document.body.classList.toggle('busy', busy);
  $('investigate').disabled = busy;
}

function openCompare() {
  const saved = answersFor(current());
  showCompare(saved.off, saved.on);
}

/* ---------- Report form ---------- */

const form = $('report-pane');

function toggleReport(open) {
  document.body.classList.toggle('reporting', open);
  form.inert = !open;
  $('list-pane').inert = open;
  $('report-error').textContent = '';
  if (open) {
    setMood('listen', 'Listening');
    say("Tell me what broke. I'm listening.");
    setTimeout(() => form.elements.title.focus(), 350);
  } else if (state.selected) {
    showSelected();
  } else {
    greet();
  }
}

$('samples').append(el('span', { text: 'Fill with a sample' }), ...SAMPLES.map((sample) =>
  el('button', { type: 'button', class: 'chip', text: sample.label, onclick: () => {
    for (const key of ['title', 'service', 'logs']) form.elements[key].value = sample[key];
    form.elements.severity.value = sample.severity;
  } })));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  setBusy(true);
  try {
    const { title, service, severity, logs } = Object.fromEntries(new FormData(form));
    const created = await post('/api/incidents', { title, service, severity, logs });
    form.reset();
    await loadIncidents();
    setBusy(false);
    state.selected = created.id;
    toggleReport(false);
    state.selected = null;
    select(created.id);
  } catch (error) {
    $('report-error').textContent = error.message;
    robot.setState('sad', { forMs: 2000, then: 'listen' });
  } finally {
    setBusy(false);
  }
});

/* ---------- Buttons ---------- */

$('open-report').onclick = () => { if (!state.busy) toggleReport(true); };
$('close-report').onclick = () => toggleReport(false);
$('investigate').onclick = investigate;
$('close-compare').onclick = () => $('compare').close();
$('compare').addEventListener('click', (e) => { if (e.target === $('compare')) $('compare').close(); });
for (const button of document.querySelectorAll('[data-memory]')) {
  button.onclick = () => {
    const on = button.dataset.memory === 'on';
    if (state.busy || on === state.useMemory) return;
    setMemory(on);
    showSelected();
    renderDetail();
  };
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('reporting')) toggleReport(false);
  if (e.key === 'Escape' && demo.running) demo.cancel?.();
});

/* ---------- Progress ---------- */
// Shows that Remi gets better: how often answers used past incidents, and how much it has learned

async function loadStats() {
  try {
    const stats = await api('/api/stats');
    $('stat-rate').textContent = `${stats.memoryHitRate}%`;
    $('stat-peek').textContent = `${stats.memoryHitRate}%`;
    $('stat-learned').textContent = stats.fixesLearned;
    $('stat-failed').textContent = stats.failedFixesRemembered;
    $('progress-chart').replaceChildren(...stats.timeline.map((point, index) =>
      el('span', { style: `--h:${Math.min(point.memoriesUsed, 8) / 8}; --j:${index}`, title: `${point.title}: ${point.memoriesUsed} memories used` })));
    $('progress-note').textContent = stats.investigated
      ? `${stats.answeredFromMemory} of ${stats.investigated} investigations found a similar past incident.`
      : 'Investigate an incident to start tracking how Remi improves.';
    $('progress').hidden = false;
  } catch {
    // The numbers are extra, so the page works without them
  }
}

/* ---------- Import post-mortems and runbooks ---------- */
// Teams already have years of these. Saving them to memory makes Remi useful from day one.

const DOC_SAMPLES = [
  { label: 'Sample post-mortem', type: 'POSTMORTEM', title: 'Profile photo uploads failed', service: 'media-service', happenedOn: '2026-07-21',
    content: 'For 52 minutes every profile photo upload failed with S3 Access Denied (403). Cause: a Terraform change replaced the media-uploads bucket policy and removed write access for the media-service role. Restarting media-service did NOT help. Fix: restore the previous bucket policy from git and re-apply Terraform. Lesson: run a policy check in CI before applying bucket changes.' },
  { label: 'Sample runbook', type: 'RUNBOOK', title: 'Redis memory full', service: 'cart-service', happenedOn: '2026-11-30',
    content: '1. Look for "OOM command not allowed" in the cart-service logs. 2. Check memory with redis-cli INFO memory. 3. If used memory is over 90%, delete expired cart keys with the cleanup job. 4. Confirm maxmemory-policy is allkeys-lru. 5. Do NOT flush the whole database, it logs out every user.' },
];

const teachForm = $('teach-form');

function openTeach() {
  if (state.busy) return;
  $('teach-error').textContent = '';
  if (!teachForm.elements.happenedOn.value) teachForm.elements.happenedOn.value = today();
  teachForm.elements.happenedOn.max = today();
  $('teach-dialog').showModal();
}

// The labels change to fit the kind of document
function updateTeachLabels() {
  const runbook = teachForm.elements.type.value === 'RUNBOOK';
  $('teach-date-label').textContent = runbook ? 'Last updated' : 'When it happened';
  $('teach-content-label').textContent = runbook ? 'The steps to follow' : 'What happened, the cause and the fix';
}

$('teach-samples').append(el('span', { text: 'Fill with a sample' }), ...DOC_SAMPLES.map((sample) =>
  el('button', { type: 'button', class: 'chip', text: sample.label, onclick: () => {
    for (const key of ['type', 'title', 'service', 'happenedOn', 'content']) teachForm.elements[key].value = sample[key];
    updateTeachLabels();
  } })));

teachForm.addEventListener('change', updateTeachLabels);

teachForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  setBusy(true);
  $('teach-error').textContent = '';
  const data = Object.fromEntries(new FormData(teachForm));
  try {
    await post('/api/knowledge', data);
    teachForm.reset();
    updateTeachLabels();
    $('teach-dialog').close();
    robot.setOrbs(9);
    setMood('celebrate', 'Learned', { forMs: 3000 });
    say(data.type === 'RUNBOOK'
      ? "Runbook saved. I'll follow it the next time this breaks."
      : "Post-mortem saved. I'll remember what happened and what fixed it.");
  } catch (error) {
    $('teach-error').textContent = error.message;
  } finally {
    setBusy(false);
  }
});

$('open-teach').onclick = openTeach;
$('close-teach').onclick = () => $('teach-dialog').close();
$('teach-dialog').addEventListener('click', (e) => { if (e.target === $('teach-dialog')) $('teach-dialog').close(); });

/* ---------- Test alert ---------- */
// In production, Prometheus Alertmanager calls /api/alerts by itself with a secret token.
// This button sends a fixed sample alert through the same code, so anyone can watch an
// incident appear without typing it.

const TEST_ALERT_TITLE = 'Notification pods crash looping'; // the sample alert in AlertController

async function sendTestAlert() {
  if (state.busy) return;
  setBusy(true);
  robot.setOrbs(0);
  setMood('listen', 'Alert');
  say('An alert just came in from monitoring.');
  try {
    const result = await post('/api/alerts/test');
    await loadIncidents();
    setBusy(false);
    const incident = state.incidents.find((i) => i.source === 'ALERT' && i.status !== 'RESOLVED' && i.title === TEST_ALERT_TITLE);
    if (incident) select(incident.id);
    say(result.created
      ? 'Monitoring sent an alert, so I opened this incident by myself.'
      : 'This alert is already open, so I did not make a duplicate.');
  } catch (error) {
    fail(error);
  } finally {
    setBusy(false);
  }
}

$('test-alert').onclick = sendTestAlert;

/* ---------- Guided demo ---------- */
// A scripted replay of one real story from the seeded memories. It makes no AI calls,
// so it works even when the daily AI limit is used up.

const DEMO_INCIDENT = {
  title: 'Users suddenly logged out, 401 errors rising',
  service: 'auth-service',
  severity: 'CRITICAL',
  logs: SAMPLES[0].logs,
};

const DEMO_WITHOUT_MEMORY = {
  rootCause: 'The auth service is rejecting tokens. It could be a configuration problem, expired tokens or a bad deployment.',
  suggestedFix: '1. Check the auth-service configuration 2. Restart auth-service 3. Roll back the latest deployment if errors continue 4. Monitor the 401 rate',
  memoriesUsed: [],
};

const DEMO_WITH_MEMORY = {
  rootCause: 'The JWT signing key was rotated, but api-gateway still has the old public key in its JWKS cache, so it rejects every new token.',
  suggestedFix: '1. Clear the JWKS cache on api-gateway. This fixed the same problem on 8 Oct and 19 Nov 2. Check that the gateway now loads the new key 3. Watch the 401 rate drop back to normal 4. Do not restart or roll back auth-service. Neither helped before',
  memoriesUsed: [
    'Clearing the JWKS cache on api-gateway fixed 401 errors after a JWT signing key rotation | When: 2026-10-08 | Where: api-gateway',
    'Restarting auth-service did not help with the 401 errors | When: 2026-10-08 | Where: auth-service',
    'The same 401 errors came back after a key rotation, and clearing the JWKS cache fixed them again | When: 2026-11-19 | Where: api-gateway',
    'Rolling back the auth-service deployment did not help and wasted 25 minutes | When: 2026-11-19 | Where: auth-service',
  ],
};

const DEMO_TEACHING = [
  'Restarted auth-service. It did not work.',
  'Cleared the JWKS cache on api-gateway. Logins work again.',
];

const demo = { running: false, cancel: null };

// Each step shows one caption. Steps wait with pause(), so "Skip" can stop them at any point.
const DEMO_STEPS = [
  async () => {
    caption('Meet Remi, an on-call agent that remembers every incident.');
    robot.setOrbs(6);
    setMood('hello', 'Remi', { forMs: 2600 });
    say("Let me show you how I learn. It takes about a minute.");
    await pause(5000);
  },
  async () => {
    caption('2:14 AM. Users are logged out everywhere, and 401 errors jump to 64%.');
    setMemory(false);
    robot.setOrbs(0);
    showDemo({});
    setMood('listen', 'Alert');
    say('A new incident just came in.');
    await pause(6000);
  },
  async () => {
    caption('Without memory, the AI only has these logs. The advice is generic.');
    setMood('think', 'Guessing');
    say('My memory is off, so I can only guess from the logs.');
    await pause(2500);
    showDemo({ answer: DEMO_WITHOUT_MEMORY, withMemory: false });
    setMood('present', 'My guess', { forMs: 6000 });
    say('Restart it and hope? That is all I have.');
    await pause(7000);
  },
  async () => {
    caption('The engineer tries a restart. It fails. Remi saves that too.');
    showDemo({ teaching: DEMO_TEACHING.slice(0, 1) });
    robot.setOrbs(2);
    setMood('listen', 'Noted', { forMs: 3000 });
    say("Noted. I'll warn the next person not to try that.");
    await pause(5500);
  },
  async () => {
    caption('Then they find the real fix, and Remi saves it into Hindsight memory.');
    showDemo({ teaching: DEMO_TEACHING });
    robot.setOrbs(9);
    setMood('celebrate', 'Learned', { forMs: 3000 });
    say("Got it. Next time this happens, I'll start with your fix.");
    await pause(6000);
  },
  async () => {
    caption('Weeks later, the same thing happens again. This time memory is on.');
    setMemory(true);
    showDemo({});
    robot.setOrbs(7);
    setMood('recall', 'Recalling');
    say('Looking through everything we fixed before.');
    await pause(5000);
  },
  async () => {
    caption('Remi answers with the exact fix, when it worked, and what not to try.');
    showDemo({ answer: DEMO_WITH_MEMORY, withMemory: true });
    robot.setOrbs(DEMO_WITH_MEMORY.memoriesUsed.length);
    setMood('present', 'Found it', { forMs: 8000 });
    say("I've seen this before. Here's what I remember.");
    await pause(9000);
  },
  async () => {
    caption('Same logs. Same model. The only difference is memory.');
    showCompare(DEMO_WITHOUT_MEMORY, DEMO_WITH_MEMORY);
    await pause(8000);
    $('compare').close();
  },
  async () => {
    caption('Every incident makes the next one faster. Now try it yourself.');
    setMood('celebrate', 'Your turn', { forMs: 3000 });
    say('Pick an incident, or report a new one.');
    await pause(4500);
  },
];

async function playDemo() {
  if (state.busy || demo.running) return;
  demo.running = true;
  setBusy(true);
  document.body.classList.add('demo', 'has-incident');
  $('detail').inert = false;
  $('controls').inert = true;
  $('story').hidden = false;
  $('story-skip').focus();

  try {
    for (let i = 0; i < DEMO_STEPS.length; i++) {
      $('story-step').textContent = `Step ${i + 1} of ${DEMO_STEPS.length}`;
      $('story-fill').style.width = `${((i + 1) / DEMO_STEPS.length) * 100}%`;
      await DEMO_STEPS[i]();
    }
  } catch {
    // "Skip demo" was pressed
  } finally {
    endDemo();
  }
}

function endDemo() {
  demo.running = false;
  demo.cancel = null;
  if ($('compare').open) $('compare').close();
  $('story').hidden = true;
  document.body.classList.remove('demo');
  setBusy(false);
  setMemory(true);
  $('activity').replaceChildren();

  if (state.selected) { // go back to the incident that was open before
    $('controls').inert = false;
    showSelected();
    renderDetail();
  } else {
    document.body.classList.remove('has-incident');
    $('detail').inert = true;
    $('detail-scroll').replaceChildren();
    greet();
  }
}

// Waits, but stops straight away if "Skip demo" is pressed
function pause(ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, calm ? Math.min(ms, 4000) : ms);
    demo.cancel = () => { clearTimeout(timer); reject(new Error('skipped')); };
  });
}

function caption(text) {
  $('story-text').textContent = text;
}

function showDemo({ answer = null, withMemory = true, teaching = null }) {
  swap($('detail-scroll'), [
    el('header', { class: 'detail-head' },
      el('h2', { text: DEMO_INCIDENT.title }),
      el('p', { class: 'facts' },
        el('span', { class: 'sev', 'data-severity': DEMO_INCIDENT.severity, text: 'Critical' }),
        el('span', { text: DEMO_INCIDENT.service }),
        el('span', { text: 'Guided demo' }))),
    el('details', { class: 'logs', open: answer ? null : '' },
      el('summary', { text: 'Error logs' }),
      el('pre', { text: DEMO_INCIDENT.logs })),
    answer ? renderAnswer(answer, withMemory, true) : null,
    teaching ? el('section', { class: 'resolution' },
      el('h3', { text: 'The engineer teaches Remi' }),
      ...teaching.map((t) => el('p', { text: t }))) : null,
  ]);
}

function showCompare(withoutMemory, withMemory) {
  $('compare-grid').replaceChildren(...[[withoutMemory, 'off', 'Without memory'], [withMemory, 'on', 'With memory']].map(([answer, key, title]) =>
    el('article', { class: `side side-${key}` }, el('h3', { class: 'side-title', text: title }), renderAnswer(answer, key === 'on', true))));
  $('compare').showModal();
}

$('play-demo').onclick = playDemo;
$('progress-toggle').onclick = () => {
  const open = $('progress').classList.toggle('open');
  $('progress-toggle').setAttribute('aria-expanded', String(open));
  $('progress-body').inert = !open;
};
$('story-skip').onclick = () => demo.cancel?.();

/* ---------- Helpers ---------- */

// el('p', { class: 'x', text: 'Hi' }, child, child)
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

// Fade the old content out, then the new content in
let swapNumber = 0;
async function swap(box, nodes) {
  const mine = ++swapNumber;
  if (box.children.length && !calm) {
    await box.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 130, easing: 'ease-in' }).finished;
    if (mine !== swapNumber) return; // something newer is already on its way
  }
  box.replaceChildren(...nodes.filter(Boolean));
  box.scrollTop = 0;
  if (!calm) {
    box.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

// "1. Do this 2. Do that" -> ["Do this", "Do that"]. Only splits on the number that should come next,
// so "from 10 to 30" stays in one piece.
function toSteps(text) {
  const steps = [];
  let rest = text.trim();
  for (let n = 1; ; n++) {
    const here = rest.match(new RegExp(`^${n}[.)]\\s+`));
    if (here) rest = rest.slice(here[0].length);
    const next = rest.search(new RegExp(`\\s${n + 1}[.)]\\s+`));
    if (next < 0) { steps.push(rest.trim()); break; }
    steps.push(rest.slice(0, next).trim());
    rest = rest.slice(next).trim();
  }
  return steps.filter(Boolean);
}

function countTo(node, value) {
  const from = Number(node.textContent) || 0;
  if (from === value || calm) { node.textContent = pad(value); return; }
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min(1, Math.max(0, (now - start) / 600));
    node.textContent = pad(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function pad(n) { return String(n).padStart(2, '0'); }

function ago(iso) {
  const seconds = (new Date(iso) - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}
function niceDate(text) {
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
function titleCase(s) { return s[0] + s.slice(1).toLowerCase(); }
function today() { return new Date().toISOString().slice(0, 10); }
function clamp(v) { return Math.min(1, Math.max(-1, v)); }

/* ---------- Start ---------- */

function greet() {
  setMood('idle', 'Remi');
  robot.setOrbs(6);
  say("Hi, I'm Remi. I remember every incident your team has fixed. New here? Press Play demo.");
}

greet();
loadRobot().then(() => {
  robot.setOrbs(6);
  if (new URLSearchParams(location.search).has('demo')) playDemo(); // share a link that starts the demo
});
loadStats();
loadIncidents().catch((error) => {
  $('incidents').replaceChildren(
    el('li', { class: 'empty' }, error.message,
      el('button', { type: 'button', class: 'link', text: 'Try again', onclick: () => location.reload() })));
});