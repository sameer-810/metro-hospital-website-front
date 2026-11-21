/* Metro Hospital — main.js (vanilla JavaScript, no dependencies) */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------
  // Where the Express API lives:
  //  - Site served by the backend itself (http://localhost:5000) or deployed on
  //    the same domain as the API  -> same origin ('').
  //  - Site opened from another local server or straight from disk -> the
  //    backend on localhost:5000.
  //  - API on a different domain -> set window.METRO_API_BASE before this script.
  var BACKEND_PORT = '5000';
  var isLocal = ['localhost', '127.0.0.1', ''].indexOf(window.location.hostname) !== -1;
  var API_BASE =
    window.METRO_API_BASE ||
    (isLocal && window.location.port !== BACKEND_PORT ? 'http://localhost:' + BACKEND_PORT : '');

  var HOSPITAL_PHONE_DISPLAY = '+91 91374 28223';
  var HOSPITAL_PHONE_TEL = '+919137428223';
  var MAX_DAYS_AHEAD = 90;
  var REQUEST_TIMEOUT_MS = 15000;

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }
  function $all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  // ---------------------------------------------------------------------------
  // Footer year
  // ---------------------------------------------------------------------------
  var yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // ---------------------------------------------------------------------------
  // Mobile navigation
  // ---------------------------------------------------------------------------
  var navToggle = $('.nav-toggle');
  var nav = $('#primary-nav');

  function setNavOpen(open) {
    nav.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
  }

  if (navToggle && nav) {
    navToggle.addEventListener('click', function () {
      setNavOpen(navToggle.getAttribute('aria-expanded') !== 'true');
    });
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) setNavOpen(false);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && navToggle.getAttribute('aria-expanded') === 'true') {
        setNavOpen(false);
        navToggle.focus();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Modals (Privacy Policy, Medical Disclaimer) — native <dialog>
  // ---------------------------------------------------------------------------
  $all('[data-modal]').forEach(function (trigger) {
    trigger.addEventListener('click', function () {
      var dialog = document.getElementById(trigger.getAttribute('data-modal'));
      if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    });
  });

  $all('dialog.modal').forEach(function (dialog) {
    dialog.addEventListener('click', function (event) {
      // Close on the close buttons, or on a click on the backdrop itself.
      if (event.target.closest('[data-close-modal]') || event.target === dialog) dialog.close();
    });
  });

  // ---------------------------------------------------------------------------
  // Appointment form
  // ---------------------------------------------------------------------------
  var form = $('#appointment-form');
  if (!form) return;

  var fields = {
    name: $('#name'),
    phone: $('#phone'),
    department: $('#department'),
    doctor: $('#doctor'),
    preferredDate: $('#preferredDate'),
    timeSlot: $('#timeSlot'),
    notes: $('#notes'),
    consent: $('#consent'),
  };
  var alertBox = $('#form-alert');
  var submitBtn = $('#submit-btn');
  var submitLabel = $('.btn-label', submitBtn);
  var confirmation = $('#confirmation');

  // --- Date helpers (local time, YYYY-MM-DD) ---
  function toIsoDate(date) {
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + month + '-' + day;
  }
  function parseIsoDate(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    var date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return toIsoDate(date) === value ? date : null;
  }
  function todayIso() {
    return toIsoDate(new Date());
  }
  function maxIso() {
    var date = new Date();
    date.setDate(date.getDate() + MAX_DAYS_AHEAD);
    return toIsoDate(date);
  }

  function setDateLimits() {
    fields.preferredDate.min = todayIso();
    fields.preferredDate.max = maxIso();
  }
  setDateLimits();

  function normalizePhone(value) {
    var digits = String(value).replace(/\D/g, '');
    if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
    if (digits.length === 11 && digits.charAt(0) === '0') digits = digits.slice(1);
    return digits;
  }

  // --- Validation: each validator returns an error message or '' ---
  var validators = {
    name: function () {
      var value = fields.name.value.replace(/\s+/g, ' ').trim();
      if (!value) return 'Please enter the patient’s full name.';
      if (value.length < 2) return 'Name must be at least 2 characters.';
      if (!/^[A-Za-zÀ-￿][A-Za-zÀ-￿ .'’-]*$/.test(value)) {
        return 'Name can contain only letters, spaces, dots, apostrophes and hyphens.';
      }
      return '';
    },
    phone: function () {
      return /^\d{10}$/.test(normalizePhone(fields.phone.value))
        ? ''
        : 'Please enter a valid 10-digit phone number.';
    },
    department: function () {
      return fields.department.value ? '' : 'Please choose a department.';
    },
    doctor: function () {
      return '';
    },
    preferredDate: function () {
      var value = fields.preferredDate.value;
      var date = parseIsoDate(value);
      if (!date) return 'Please choose a date.';
      if (value < todayIso()) return 'The preferred date cannot be in the past.';
      if (value > maxIso()) return 'Please choose a date within the next ' + MAX_DAYS_AHEAD + ' days.';
      if (date.getDay() === 0) return 'OPD is closed on Sundays. Please choose Monday to Saturday.';
      return '';
    },
    timeSlot: function () {
      return fields.timeSlot.value ? '' : 'Please choose a time slot.';
    },
    notes: function () {
      return fields.notes.value.length > 500 ? 'Notes must be 500 characters or fewer.' : '';
    },
    consent: function () {
      return fields.consent.checked ? '' : 'Please tick the box to give your consent.';
    },
  };

  function showFieldError(name, message) {
    var field = fields[name];
    var errorEl = document.getElementById(name + '-error');
    if (!field || !errorEl) return;
    errorEl.textContent = message || '';
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }

  function validateField(name) {
    var message = validators[name]();
    showFieldError(name, message);
    return !message;
  }

  function validateAll() {
    var firstInvalid = null;
    Object.keys(validators).forEach(function (name) {
      if (!validateField(name) && !firstInvalid) firstInvalid = fields[name];
    });
    return firstInvalid;
  }

  function showAlert(message, withPhone) {
    alertBox.textContent = message;
    if (withPhone) {
      alertBox.appendChild(document.createTextNode(' You can also call us on '));
      var link = document.createElement('a');
      link.href = 'tel:' + HOSPITAL_PHONE_TEL;
      link.textContent = HOSPITAL_PHONE_DISPLAY;
      alertBox.appendChild(link);
      alertBox.appendChild(document.createTextNode('.'));
    }
    alertBox.hidden = false;
  }
  function hideAlert() {
    alertBox.hidden = true;
    alertBox.textContent = '';
  }

  function setLoading(loading) {
    submitBtn.disabled = loading;
    submitBtn.classList.toggle('is-loading', loading);
    submitLabel.textContent = loading ? 'Sending request…' : 'Request Appointment';
  }

  // Validate a field once the user leaves it; re-check as they fix an error.
  Object.keys(fields).forEach(function (name) {
    var field = fields[name];
    field.addEventListener('blur', function () {
      if (field.value || field.hasAttribute('aria-invalid')) validateField(name);
    });
    field.addEventListener(field.tagName === 'SELECT' || field.type === 'checkbox' ? 'change' : 'input', function () {
      if (field.hasAttribute('aria-invalid')) validateField(name);
    });
  });

  // --- Pre-select department / doctor from "Book Consultation" links ---
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[data-department]');
    if (!link) return;

    showForm();
    fields.department.value = link.getAttribute('data-department');
    fields.doctor.value = link.getAttribute('data-doctor') || '';
    showFieldError('department', '');

    // Let the anchor scroll happen, then put the cursor in the first field.
    window.setTimeout(function () {
      fields.name.focus({ preventScroll: true });
    }, 0);
  });

  // --- Confirmation card ---
  function formatDate(isoDate) {
    var date = parseIsoDate(isoDate);
    if (!date) return isoDate;
    return date.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  function showConfirmation(data) {
    $('#conf-reference').textContent = data.referenceId;
    $('#conf-name').textContent = data.name;
    $('#conf-phone').textContent = '+91 ' + data.phone;
    $('#conf-department').textContent = data.department;
    $('#conf-doctor').textContent = data.doctor || 'Any available doctor';
    $('#conf-date').textContent = formatDate(data.preferredDate);
    $('#conf-slot').textContent = data.timeSlot;

    form.hidden = true;
    confirmation.hidden = false;
    confirmation.focus();
    confirmation.scrollIntoView({ block: 'nearest' });
  }

  function showForm() {
    if (!form.hidden) return;
    confirmation.hidden = true;
    form.hidden = false;
  }

  $('#book-another').addEventListener('click', function () {
    form.reset();
    Object.keys(fields).forEach(function (name) {
      showFieldError(name, '');
    });
    hideAlert();
    setDateLimits();
    showForm();
    fields.name.focus();
  });

  // --- Submit ---
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    hideAlert();

    var firstInvalid = validateAll();
    if (firstInvalid) {
      showAlert('Please correct the highlighted fields and try again.');
      firstInvalid.focus();
      return;
    }

    var payload = {
      name: fields.name.value.replace(/\s+/g, ' ').trim(),
      phone: normalizePhone(fields.phone.value),
      department: fields.department.value,
      doctor: fields.doctor.value,
      preferredDate: fields.preferredDate.value,
      timeSlot: fields.timeSlot.value,
      notes: fields.notes.value.trim(),
      consent: fields.consent.checked,
    };

    var controller = new AbortController();
    var timeout = window.setTimeout(function () {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    setLoading(true);

    fetch(API_BASE + '/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(function (response) {
        return response
          .json()
          .catch(function () {
            return {};
          })
          .then(function (body) {
            return { ok: response.ok, status: response.status, body: body };
          });
      })
      .then(function (result) {
        if (result.ok && result.body.success && result.body.data) {
          showConfirmation(result.body.data);
          return;
        }

        // Server-side validation errors: show them next to the fields.
        var serverErrors = result.body.errors || {};
        var firstField = null;
        Object.keys(serverErrors).forEach(function (name) {
          if (!fields[name]) return;
          showFieldError(name, serverErrors[name]);
          if (!firstField) firstField = fields[name];
        });

        if (firstField) {
          showAlert(result.body.message || 'Please correct the highlighted fields and try again.');
          firstField.focus();
        } else {
          showAlert(
            result.body.message || 'We could not submit your request right now. Please try again.',
            result.status >= 429
          );
          alertBox.focus();
        }
      })
      .catch(function () {
        showAlert('We could not reach the booking service. Please check your connection and try again.', true);
        alertBox.focus();
      })
      .then(function () {
        window.clearTimeout(timeout);
        setLoading(false);
      });
  });
})();
