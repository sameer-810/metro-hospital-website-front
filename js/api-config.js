(function () {
  'use strict';
  // Where the Express API lives:
  //  - Site served by the backend itself (http://localhost:5000) or deployed on
  //    the same domain as the API  -> same origin ('').
  //  - Site opened from another local server or straight from disk -> the
  //    backend on localhost:5000.
  //  - API on a different domain -> set window.METRO_API_BASE before this script.
  var BACKEND_PORT = '5000';
  var isLocal = ['localhost', '127.0.0.1', ''].indexOf(window.location.hostname) !== -1;
  window.metroApiBase =
    window.METRO_API_BASE ??
    (isLocal && window.location.port !== BACKEND_PORT ? 'http://localhost:' + BACKEND_PORT : '');

})();
