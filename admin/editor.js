'use strict';

const contentDrafts = new Map(); // field key -> unpublished text
let contentFields = [];
let activeSection = '';
let editorVersion = 0;

function resetContentEditor() {
  editorVersion++;
  contentFields = [];
  contentDrafts.clear();
  activeSection = '';
  for (const id of ['contentSection', 'sectionNav', 'contentFields']) el(id).replaceChildren();
  el('contentSearch').value = '';
  el('sectionTitle').textContent = '';
  el('editorLayout').hidden = true;
  el('reloadContent').hidden = true;
  setNotice('editorMessage');
  renderDraftCount();
}

function renderDraftCount() {
  el('navDrafts').textContent = contentDrafts.size + ' unpublished';
  el('navDrafts').hidden = !contentDrafts.size;
}

function openSection(section) {
  activeSection = section;
  el('contentSearch').value = '';
  renderSections();
  renderFields();
}

/** "Departments / Pediatrics" is listed under "Departments". */
function renderSections() {
  const names = [...new Set(contentFields.map(field => field.section))];
  const parents = [...new Set(names.map(name => name.split(' / ')[0]))];
  const ordered = parents.flatMap(parent => names
    .filter(name => name.split(' / ')[0] === parent)
    .sort((a, b) => Number(a !== parent) - Number(b !== parent)));
  const searching = el('contentSearch').value.trim();
  const focused = el('sectionNav').contains(document.activeElement);

  el('sectionNav').replaceChildren(...ordered.map(name => {
    const [parent, child] = name.split(' / ');
    const button = make('button', child ? 'child' : '');
    button.append(make('span', '', child || parent));
    const drafts = contentFields.filter(field => field.section === name && contentDrafts.has(field.key)).length;
    if (drafts) button.append(make('span', 'draft', drafts + ' unpublished'));
    if (name === activeSection && !searching) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => openSection(name));
    return button;
  }));
  if (focused) el('sectionNav').querySelector('[aria-current]')?.focus();
  el('contentSection').replaceChildren(...ordered.map(name => new Option(name, name)));
  el('contentSection').value = activeSection;
}

function renderFields() {
  const query = el('contentSearch').value.trim().toLowerCase();
  const fields = contentFields.filter(field => query
    ? [field.section, field.label, contentDrafts.get(field.key) ?? field.value].some(text => text.toLowerCase().includes(query))
    : field.section === activeSection);
  el('sectionTitle').textContent = !query ? activeSection :
    fields.length ? fields.length + (fields.length === 1 ? ' match' : ' matches') : 'No matches. Try another word.';
  el('contentFields').replaceChildren(...fields.map(field => buildField(field, Boolean(query))));
}

function buildField(field, showSection) {
  const id = 'content-' + field.key;
  const card = make('form', 'field');
  const head = make('div', 'field-head');
  const label = make('label', '', (showSection ? field.section + ' / ' : '') + field.label);
  label.htmlFor = id;
  const draftTag = make('span', 'draft', 'Unpublished');
  head.append(label, draftTag);

  const input = make('textarea');
  input.id = id;
  input.maxLength = 2000;
  input.required = true;
  input.value = contentDrafts.get(field.key) ?? field.value;
  input.rows = Math.min(8, Math.ceil(input.value.length / 75) || 1);

  const foot = make('div', 'field-foot');
  const note = make('p', 'hint field-note');
  note.id = id + '-note';
  input.setAttribute('aria-describedby', note.id);
  const actions = make('div');
  const discard = make('button', '', 'Discard');
  const publish = make('button', 'primary', 'Publish');
  publish.type = 'submit';
  publish.setAttribute('aria-label', 'Publish ' + field.label);
  discard.setAttribute('aria-label', 'Discard changes to ' + field.label);
  actions.append(discard, publish);
  foot.append(note, actions);
  card.append(head, input, foot);

  function setNote(text, isError = false) {
    // Only errors are announced; the character count would interrupt typing.
    if (isError) note.setAttribute('role', 'alert');
    else note.removeAttribute('role');
    note.textContent = text;
    note.classList.toggle('error', isError);
  }
  function sync() {
    const changed = contentDrafts.has(field.key);
    card.classList.toggle('changed', changed);
    draftTag.hidden = !changed;
    actions.hidden = !changed;
    publish.disabled = !input.value.trim();
    if (field.conflict && changed) {
      setNote('Someone else changed this text while you were editing. It now reads:\n“' + field.value +
        '”\nPublish to replace it, or discard to keep it.', true);
    } else {
      setNote(changed ? input.value.length.toLocaleString('en-IN') + ' of 2,000 characters' : '');
    }
  }
  function refresh() {
    sync();
    renderDraftCount();
    renderSections();
  }

  input.addEventListener('input', () => {
    if (input.value.trim() === field.value) contentDrafts.delete(field.key);
    else contentDrafts.set(field.key, input.value);
    refresh();
  });
  discard.addEventListener('click', () => {
    contentDrafts.delete(field.key);
    field.conflict = false;
    input.value = field.value;
    refresh();
    input.focus();
  });
  card.addEventListener('submit', async event => {
    event.preventDefault();
    const version = editorVersion;
    const controls = [input, discard, publish];
    for (const control of controls) control.disabled = true;
    setNote('Publishing…');
    let failure = '';
    try {
      field.value = await request('content/' + encodeURIComponent(field.key), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previousValue: field.value, value: input.value })
      });
      field.conflict = false;
      contentDrafts.delete(field.key);
      input.value = field.value;
      showToast(field.label + ' published.');
    } catch (error) {
      if (version !== editorVersion) return;
      failure = describeError(error);
      if (error.status === 409) {
        try {
          const latest = await request('content/editor');
          field.value = latest.find(entry => entry.key === field.key).value;
          field.conflict = true;
          failure = '';
        } catch {
          if (version !== editorVersion) return;
        }
      }
    }
    for (const control of controls) control.disabled = false;
    refresh();
    if (failure) setNote(failure, true);
    // Switching sections during the save rebuilds this card, so show the result there.
    if (!card.isConnected) renderFields();
    else if (document.activeElement === document.body) input.focus();
  });
  sync();
  return card;
}

async function loadEditor() {
  const version = ++editorVersion;
  el('reloadContent').hidden = true;
  setNotice('editorMessage', 'Loading website content…');
  try {
    const fields = await request('content/editor');
    if (version !== editorVersion) return;
    contentFields = fields;
    activeSection = fields[0].section;
    renderSections();
    renderFields();
    setNotice('editorMessage');
    el('editorLayout').hidden = false;
  } catch (error) {
    if (version !== editorVersion) return;
    setNotice('editorMessage', describeError(error), true);
    el('reloadContent').hidden = false;
  }
}

el('openEditor').addEventListener('click', () => {
  showPage('editor');
  if (!contentFields.length) loadEditor();
});
el('reloadContent').addEventListener('click', loadEditor);
el('contentSection').addEventListener('change', () => openSection(el('contentSection').value));
el('contentSearch').addEventListener('input', () => {
  renderSections();
  renderFields();
});
window.addEventListener('beforeunload', event => {
  if (contentDrafts.size) event.preventDefault();
});
