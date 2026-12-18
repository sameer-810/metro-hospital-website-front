'use strict';

async function applyPublishedContent() {
  const response = await fetch(window.metroApiBase + '/api/content', { cache: 'no-store' });
  if (!response.ok) return;
  const { data } = await response.json();
  document.querySelectorAll('[data-content]').forEach(element => {
    const value = data[element.dataset.content];
    if (value) element.textContent = value;
  });

  if (data.phone) {
    const tel = 'tel:+' + data.phone.replace(/\D/g, '');
    document.querySelectorAll('a[href^="tel:"]').forEach(link => { link.href = tel; });
  }
  if (data.address) {
    document.querySelector('.map-card p').textContent = data.address;
    const links = document.querySelectorAll('.map-card-actions a');
    links[0].href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(data.address);
    links[1].href = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(data.address);
  }
  document.querySelectorAll('#department option').forEach((option, index) => {
    const name = data['departments' + (index - 1) + 'Name'];
    if (!name) return;
    option.value = option.value;
    option.textContent = name;
    const card = document.querySelectorAll('#departments .card')[index - 1];
    card.querySelector('.sr-only').textContent = ' for ' + name;
  });
  if (data.doctors0Name) {
    const option = document.querySelector('#doctor option:nth-child(2)');
    option.value = option.value;
    option.textContent = data.doctors0Name;
    document.querySelector('[data-doctor]').textContent = 'Book with ' + data.doctors0Name;
    document.querySelector('.doctor-lead img').alt = data.doctors0Name;
    if (!data.summary2) document.querySelector('[data-content="summary2"]').textContent = data.doctors0Name;
  }
}

applyPublishedContent().catch(() => {
  // The bundled homepage remains usable while the API is offline.
});
