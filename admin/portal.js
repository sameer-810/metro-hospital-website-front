'use strict';
const el = id => document.getElementById(id);
const pageTitle = document.title;
const hospitalTimeZone = 'Asia/Kolkata';
const refreshEvery = 60 * 1000;
const statusLabels = { pending: 'To confirm', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' };
const slots = ['Morning', 'Afternoon', 'Evening'];
const filterIds = ['search', 'department', 'when', 'date'];
// Every status can be reached from every other, so mistakes can be corrected.
// The first action is the usual next step.
const statusActions = {
  pending: [['confirmed', 'Confirm appointment'], ['completed', 'Mark as completed'], ['cancelled', 'Cancel appointment']],
  confirmed: [['completed', 'Mark as completed'], ['pending', 'Move back to “To confirm”'], ['cancelled', 'Cancel appointment']],
  completed: [['confirmed', 'Change back to confirmed'], ['pending', 'Move back to “To confirm”'], ['cancelled', 'Cancel appointment']],
  cancelled: [['pending', 'Reopen request'], ['confirmed', 'Reopen as confirmed'], ['completed', 'Mark as completed']]
};
let appointments = [];
let activeStatus = 'pending';
let selected;
let session = 0;
let changes = 0; // bumped by every status change so an older list response is never applied over it
let saving = false;
let toastTimer;
let undoChange;
const isLocalPage = ['localhost', '127.0.0.1', ''].includes(location.hostname);
el('demoHelp').hidden = !isLocalPage || location.port === '5001';

/* ---------- Small helpers ---------- */
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  return node;
}

function setNotice(id, text = '', isError = false) {
  el(id).textContent = text;
  el(id).classList.toggle('error', isError);
}

function hideToast() {
  clearTimeout(toastTimer);
  undoChange = null;
  el('toast').classList.remove('show');
  el('toastText').textContent = '';
  el('undo').hidden = true;
}

function showToast(text, undo) {
  hideToast();
  undoChange = undo;
  el('toastText').textContent = text;
  el('undo').hidden = !undo;
  el('toast').classList.add('show');
  toastTimer = setTimeout(hideToast, undo ? 10000 : 5000);
}

const statusOf = item => item.status || 'pending';
const hospitalDay = date => new Intl.DateTimeFormat('en-CA', { timeZone: hospitalTimeZone }).format(date);
const today = () => hospitalDay(new Date());

function addDays(isoDate, days) {
  const date = new Date(isoDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatDate(isoDate, now) {
  const options = { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' };
  if (isoDate.slice(0, 4) !== now.slice(0, 4)) options.year = 'numeric';
  return new Date(isoDate + 'T00:00:00Z').toLocaleDateString('en-IN', options);
}

function formatDay(isoDate, now) {
  if (isoDate === now) return 'Today';
  if (isoDate === addDays(now, 1)) return 'Tomorrow';
  if (isoDate === addDays(now, -1)) return 'Yesterday';
  return formatDate(isoDate, now);
}

function formatMoment(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return formatDay(hospitalDay(date), now) + ', ' +
    date.toLocaleTimeString('en-IN', { timeZone: hospitalTimeZone, hour: 'numeric', minute: '2-digit' });
}

const formatPhone = phone => String(phone).replace(/^(\d{5})(\d{5})$/, '$1 $2');
const phoneLink = phone => 'tel:' + (/^\d{10}$/.test(phone) ? '+91' : '') + phone;
const isLate = (item, now) => statusOf(item) === 'pending' && item.preferredDate < now;

/* ---------- Navigation and session ---------- */
function showPage(page, focus = true) {
  el('desk').hidden = page !== 'desk';
  el('editor').hidden = page !== 'editor';
  for (const [id, target] of [['openDesk', 'desk'], ['openEditor', 'editor']]) {
    if (target === page) el(id).setAttribute('aria-current', 'page');
    else el(id).removeAttribute('aria-current');
  }
  if (focus) el(page === 'desk' ? 'deskTitle' : 'editorTitle').focus();
}

function setSignedIn(signedIn) {
  el('login').hidden = signedIn;
  for (const id of ['workspace', 'staffNav', 'account']) el(id).hidden = !signedIn;
}

function setPasswordVisible(visible) {
  el('password').type = visible ? 'text' : 'password';
  el('showPassword').textContent = visible ? 'Hide' : 'Show';
  el('showPassword').setAttribute('aria-label', (visible ? 'Hide' : 'Show') + ' password');
}

function clearWorkspace() {
  session++;
  resetContentEditor();
  hideToast();
  appointments = [];
  selected = null;
  activeStatus = 'pending';
  el('detail').close();
  for (const id of ['fields', 'list', 'statusTabs', 'statusActions']) el(id).replaceChildren();
  for (const id of ['patient', 'staffName', 'updated', 'count', 'callPatient']) el(id).textContent = '';
  el('callPatient').removeAttribute('href');
  el('signin').reset();
  setPasswordVisible(false);
  for (const id of filterIds) el(id).value = '';
  el('department').length = 1;
  el('dateLabel').hidden = true;
  el('sort').value = 'visit';
  for (const id of ['message', 'loginMessage', 'detailMessage']) setNotice(id);
  document.title = pageTitle;
  setSignedIn(false);
  el('username').focus();
}

async function request(path, options = {}) {
  const current = session;
  const response = await fetch(window.metroApiBase + '/api/' + path, {
    ...options,
    credentials: 'include',
    headers: { 'x-staff-request': '1', ...(options.headers || {}) },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  const body = await response.json();
  if (current !== session) throw new Error('Session closed.');
  if (response.status === 401 && path !== 'staff/login') {
    clearWorkspace();
    setNotice('loginMessage', 'Your session has ended. Sign in again.', true);
  }
  if (!response.ok) throw Object.assign(new Error(body.message || 'Request failed.'), { status: response.status });
  return body.data;
}

function describeError(error) {
  if (!(error instanceof TypeError) && error.name !== 'TimeoutError') return error.message;
  const api = window.metroApiBase || location.origin;
  return 'Could not reach the appointment server at ' + api + '. ' +
    (isLocalPage && location.port === '5001' ? 'Run npm run demo from the backend folder, then try again.' : 'Check the server connection and try again.');
}

/* ---------- Appointment list ---------- */
function matchesFilters(item, now) {
  const query = el('search').value.trim().toLowerCase();
  // "98765 43210" and "+91 98765 43210" both find the stored 10-digit number.
  const digits = /^[\d\s+()-]+$/.test(query) ? query.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '') : '';
  const when = el('when').value;
  const visit = item.preferredDate;
  return (!query || [item.name, item.phone, item.referenceId].some(value => String(value).toLowerCase().includes(query)) ||
      (digits && String(item.phone).includes(digits))) &&
    (!el('department').value || el('department').value === item.department) &&
    (!when ||
      (when === 'today' && visit === now) ||
      (when === 'tomorrow' && visit === addDays(now, 1)) ||
      (when === 'week' && visit >= now && visit <= addDays(now, 6)) ||
      (when === 'past' && visit < now) ||
      (when === 'pick' && (!el('date').value || visit === el('date').value)));
}

// Missed requests first, then upcoming visits soonest first, then past visits latest first.
function compareVisits(a, b, now) {
  const rank = item => isLate(item, now) ? 0 : item.preferredDate >= now ? 1 : 2;
  const order = rank(a) - rank(b);
  if (order) return order;
  const byDay = a.preferredDate.localeCompare(b.preferredDate) || slots.indexOf(a.timeSlot) - slots.indexOf(b.timeSlot);
  return rank(a) === 2 ? -byDay : byDay;
}

function buildRow(item, now) {
  const status = statusOf(item);
  const row = make('li', 'row');
  row.dataset.id = item.id;

  const patient = make('div', 'patient');
  const open = make('button', 'open', item.name);
  open.dataset.control = 'open';
  open.setAttribute('aria-haspopup', 'dialog');
  open.addEventListener('click', () => showDetails(item));
  const phone = make('a', 'phone', formatPhone(item.phone));
  phone.href = phoneLink(item.phone);
  phone.dataset.control = 'phone';
  phone.setAttribute('aria-label', 'Call ' + item.name + ' on ' + formatPhone(item.phone));
  patient.append(open, make('br'), phone);

  const department = make('div', 'dept', item.department);
  if (item.doctor) department.append(make('small', '', item.doctor));

  const visit = make('div', 'visit-cell');
  const day = formatDay(item.preferredDate, now);
  const date = formatDate(item.preferredDate, now);
  // "Today" alone would be wrong on a printed list, so the date is always shown.
  visit.append(make('span', 'visit', day), make('small', '', day === date ? item.timeSlot : date + ', ' + item.timeSlot.toLowerCase()));
  if (isLate(item, now)) visit.append(make('small', 'late', 'Date has passed'));

  const received = make('div', 'received', formatMoment(item.createdAt, now));
  received.append(make('small', '', item.referenceId));

  row.append(patient, department, visit, received, make('span', 'badge ' + status, statusLabels[status]));

  const next = status === 'pending' ? ['confirmed', 'Confirm'] :
    status === 'confirmed' && item.preferredDate <= now ? ['completed', 'Complete'] : null;
  if (next) {
    const quick = make('button', 'quick', next[1]);
    quick.dataset.control = 'quick';
    quick.setAttribute('aria-label', next[1] + ' appointment for ' + item.name);
    quick.addEventListener('click', () => changeStatus(item, next[0]));
    row.append(quick);
  }
  return row;
}

function focusRow(id, control = 'open') {
  const row = [...el('list').children].find(node => node.dataset.id === id);
  (row?.querySelector('[data-control="' + control + '"]') || row?.querySelector('.open'))?.focus();
  return Boolean(row);
}

function renderTabs(matches) {
  const options = [['', 'All'], ...Object.entries(statusLabels)];
  const hadFocus = el('statusTabs').contains(document.activeElement);
  el('statusTabs').replaceChildren(...options.map(([status, label]) => {
    const tab = make('button', '', label);
    const total = matches.filter(item => !status || statusOf(item) === status).length;
    tab.append(' ', make('strong', '', total));
    tab.setAttribute('aria-pressed', String(status === activeStatus));
    tab.addEventListener('click', () => { activeStatus = status; render(); });
    return tab;
  }));
  if (hadFocus) el('statusTabs').querySelector('[aria-pressed="true"]').focus();
}

function renderDepartments() {
  const chosen = el('department').value;
  const names = [...new Set(appointments.map(item => item.department))].sort();
  if (chosen && !names.includes(chosen)) names.push(chosen);
  el('department').length = 1;
  for (const name of names) el('department').add(new Option(name, name));
  el('department').value = chosen;
}

function renderEmpty(hasFilters, elsewhere) {
  let title = 'No matching requests';
  let text = 'Check the spelling or clear the filters.';
  if (!appointments.length) {
    title = 'No appointment requests yet';
    text = 'Requests from the website’s booking form appear here automatically.';
  } else if (hasFilters && elsewhere) {
    text = (elsewhere === 1 ? '1 request with another status matches' : elsewhere + ' requests with other statuses match') + ' these filters.';
  } else if (!hasFilters && activeStatus === 'pending') {
    title = 'Nothing to confirm';
    text = 'Every request has been handled. New ones appear here automatically.';
  } else if (!hasFilters) {
    title = 'No ' + statusLabels[activeStatus].toLowerCase() + ' appointments';
    text = 'Appointments appear here when you change their status.';
  }
  el('emptyTitle').textContent = title;
  el('emptyText').textContent = text;
  el('emptyAction').hidden = !elsewhere || !activeStatus;
}

function render() {
  const now = today();
  const waiting = appointments.filter(item => statusOf(item) === 'pending').length;
  el('navPending').textContent = waiting;
  el('navPending').hidden = !waiting;
  document.title = (waiting ? '(' + waiting + ') ' : '') + pageTitle;

  // Rebuilding the list would drop keyboard focus, so remember where it was.
  const focusedRow = document.activeElement.closest('#list .row');
  const focusedControl = document.activeElement.dataset.control;
  const focusedIndex = focusedRow ? [...el('list').children].indexOf(focusedRow) : -1;

  el('dateLabel').hidden = el('when').value !== 'pick';
  const filtered = appointments.filter(item => matchesFilters(item, now));
  renderTabs(filtered);
  const matches = filtered.filter(item => !activeStatus || statusOf(item) === activeStatus);
  if (el('sort').value === 'visit') matches.sort((a, b) => compareVisits(a, b, now));
  el('list').replaceChildren(...matches.map(item => buildRow(item, now)));

  const hasFilters = Boolean(el('search').value.trim() || el('department').value || el('when').value);
  el('clearFilters').hidden = !hasFilters;
  el('listHead').hidden = !matches.length;
  el('count').textContent = matches.length + (matches.length === 1 ? ' request' : ' requests');
  el('empty').hidden = matches.length > 0;
  if (!matches.length) renderEmpty(hasFilters, filtered.length);

  if (focusedRow && !focusRow(focusedRow.dataset.id, focusedControl)) {
    const next = el('list').children[Math.min(focusedIndex, matches.length - 1)];
    if (next) focusRow(next.dataset.id, focusedControl);
    else el('deskTitle').focus();
  }
}

function applyAppointments(data) {
  const changed = JSON.stringify(data) !== JSON.stringify(appointments);
  appointments = data;
  const time = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  el('updated').textContent = 'Updates automatically. Last checked at ' + time + '.';
  if (changed) {
    renderDepartments();
    render();
  }
}

async function load(signingIn, restore = false) {
  const current = session;
  const version = changes;
  const button = signingIn ? el('signin').querySelector('[type="submit"]') : el('refresh');
  const notice = signingIn ? 'loginMessage' : 'message';
  button.disabled = true;
  setNotice(notice, signingIn ? 'Signing in…' : '');
  if (restore) {
    el('login').hidden = true;
    el('checking').hidden = false;
  }
  try {
    let staff;
    if (restore) {
      staff = await request('staff/session');
      if (!staff.signedIn) {
        setNotice(notice);
        return;
      }
    } else if (signingIn) {
      staff = await request('staff/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: el('username').value, password: el('password').value })
      });
      el('password').value = '';
      setPasswordVisible(false);
    }
    const data = await request('appointments');
    if (current !== session) return;
    if (version === changes) applyAppointments(data);
    if (signingIn) {
      render();
      el('staffName').textContent = staff.username || '';
      el('staffName').title = staff.username ? 'Signed in as ' + staff.username : '';
      setNotice(notice);
      setSignedIn(true);
      showPage('desk');
    } else {
      showToast('List refreshed.');
    }
  } catch (error) {
    if (current === session) setNotice(notice, describeError(error), true);
  } finally {
    button.disabled = false;
    if (restore) {
      el('checking').hidden = true;
      if (el('workspace').hidden) {
        el('login').hidden = false;
        el('username').focus();
      }
    }
  }
}

/** Background check for new requests while the portal is open and visible. */
async function checkForUpdates() {
  if (document.hidden || el('workspace').hidden || el('detail').open || saving) return;
  const current = session;
  const version = changes;
  try {
    const data = await request('appointments');
    if (current !== session || version !== changes || saving || el('detail').open) return;
    const known = new Set(appointments.map(item => item.id));
    const added = data.filter(item => !known.has(item.id)).length;
    applyAppointments(data);
    if (added && !undoChange) showToast(added === 1 ? '1 new appointment request.' : added + ' new appointment requests.');
  } catch {
    if (current === session) el('updated').textContent = 'Could not check for new requests. The list may be out of date.';
  }
}
setInterval(checkForUpdates, refreshEvery);
document.addEventListener('visibilitychange', checkForUpdates);

/* ---------- Details and status changes ---------- */
function showDetails(item) {
  const now = today();
  const status = statusOf(item);
  selected = item;
  el('patient').textContent = item.name;
  el('detailStatus').className = 'badge ' + status;
  el('detailStatus').textContent = statusLabels[status];
  el('callPatient').href = phoneLink(item.phone);
  el('callPatient').textContent = 'Call ' + formatPhone(item.phone);
  el('copyPhone').textContent = 'Copy number';
  const details = {
    Visit: [...new Set([formatDay(item.preferredDate, now), formatDate(item.preferredDate, now)])].join(', ') + ', ' + item.timeSlot.toLowerCase() + (isLate(item, now) ? ' (date has passed)' : ''),
    Department: item.department,
    Doctor: item.doctor || 'No preference',
    Notes: item.notes || 'None',
    Reference: item.referenceId,
    Requested: formatMoment(item.createdAt, now)
  };
  el('fields').replaceChildren(...Object.entries(details).map(([label, value]) => {
    const group = make('div');
    group.append(make('dt', '', label), make('dd', '', value));
    return group;
  }));
  el('statusActions').replaceChildren(...statusActions[status].map(([target, label], index) => {
    const button = make('button', index === 0 ? 'primary' : target === 'cancelled' ? 'danger' : '', label);
    button.addEventListener('click', () => changeStatus(item, target));
    return button;
  }));
  setNotice('detailMessage');
  if (!el('detail').open) el('detail').showModal();
}

function setSaving(value) {
  saving = value;
  for (const button of document.querySelectorAll('#statusActions button, #closeDetail')) button.disabled = value;
}

async function changeStatus(item, status, isUndo = false) {
  if (saving) return;
  const current = session;
  const previous = statusOf(item);
  const inDetail = el('detail').open;
  const notice = inDetail ? 'detailMessage' : 'message';
  hideToast();
  setNotice('message');
  if (inDetail) setNotice(notice, 'Saving…');
  setSaving(true);
  try {
    const updated = await request('appointments/' + encodeURIComponent(item.id), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, previousStatus: previous })
    });
    if (current !== session) return;
    changes++;
    appointments = appointments.map(entry => entry.id === updated.id ? updated : entry);
    render();
    if (inDetail) el('detail').close();
    if (isUndo && !el('desk').hidden) focusRow(updated.id);
    showToast(updated.name + ' moved ' + (isUndo ? 'back ' : '') + 'to “' + statusLabels[status] + '”.',
      isUndo ? null : () => changeStatus(updated, previous, true));
  } catch (error) {
    if (current !== session) return;
    if (error.status !== 409) {
      setNotice(notice, describeError(error), true);
      return;
    }
    // Someone else got there first: show their change instead of asking for a manual refresh.
    try {
      const data = await request('appointments');
      if (current !== session) return;
      changes++;
      applyAppointments(data);
      const latest = data.find(entry => entry.id === item.id);
      if (inDetail && latest) showDetails(latest);
      setNotice(notice, 'Another staff member already changed this request. The latest status is shown.', true);
    } catch {
      if (current === session) setNotice(notice, error.message, true);
    }
  } finally {
    setSaving(false);
  }
}

/* ---------- Events ---------- */
el('signin').addEventListener('submit', event => {
  event.preventDefault();
  load(true);
});
el('showPassword').addEventListener('click', () => setPasswordVisible(el('password').type === 'password'));
el('openDesk').addEventListener('click', () => showPage('desk'));
el('logout').addEventListener('click', async () => {
  if (contentDrafts.size && !confirm('You have unpublished website changes. Sign out and discard them?')) return;
  el('logout').disabled = true;
  try {
    await request('staff/logout', { method: 'POST' });
    clearWorkspace();
  } catch {
    // An expired session has already returned to the sign-in form.
    if (!el('workspace').hidden) setNotice(el('editor').hidden ? 'message' : 'editorMessage', 'Sign-out failed. Check your connection and try again.', true);
  } finally {
    el('logout').disabled = false;
  }
});
window.addEventListener('pagehide', clearWorkspace);
window.addEventListener('pageshow', () => load(true, true));

el('clearFilters').addEventListener('click', () => {
  for (const id of filterIds) el(id).value = '';
  render();
  el('search').focus();
});
el('emptyAction').addEventListener('click', () => {
  activeStatus = '';
  render();
  el('deskTitle').focus();
});
el('refresh').addEventListener('click', () => load(false));
el('print').addEventListener('click', () => window.print());
for (const id of [...filterIds, 'sort']) el(id).addEventListener('input', render);

el('undo').addEventListener('click', () => undoChange?.());
el('closeDetail').addEventListener('click', () => el('detail').close());
el('copyPhone').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(String(selected.phone));
    el('copyPhone').textContent = 'Copied';
  } catch {
    el('copyPhone').textContent = 'Copy failed';
  }
});
el('detail').addEventListener('click', event => {
  // A click left of the panel landed on the backdrop.
  if (event.target === el('detail') && event.clientX < el('detail').getBoundingClientRect().left && !saving) el('detail').close();
});
el('detail').addEventListener('cancel', event => {
  if (saving) event.preventDefault();
});
el('detail').addEventListener('close', () => {
  if (selected && !focusRow(selected.id)) el('deskTitle').focus();
  selected = null;
});
