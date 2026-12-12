/* HQ · Zugriff – Nutzerverwaltung (nur Admin). Spricht mit /hq/api/users. */
(function () {
  'use strict';
  var API = '/hq/api/users';
  var projects = [];
  var users = [];

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(method, body, query) {
    return fetch(API + (query || ''), { method: method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); });
  }

  // Auswahl: Projekt-Haken + Team-Haken. prefix trennt die Gruppen auf der Seite.
  function scopeBoxes(prefix, selected) {
    var sel = {}; (selected || []).forEach(function (s) { sel[s] = 1; });
    return projects.map(function (p) {
      var h = '<div class="sc-group"><label class="sc-proj"><input type="checkbox" data-scope="' + esc(p.id) + '"' + (sel[p.id] ? ' checked' : '') + '> ' + esc(p.name) + ' <small>(alles)</small></label>';
      (p.teams || []).forEach(function (t) {
        h += '<label class="sc-team"><input type="checkbox" data-scope="' + esc(p.id + ':' + t.id) + '"' + (sel[p.id + ':' + t.id] ? ' checked' : '') + '> ' + esc(t.name) + '</label>';
      });
      return h + '</div>';
    }).join('');
  }
  function picked(root) {
    return Array.prototype.map.call(root.querySelectorAll('input[data-scope]:checked'), function (i) { return i.getAttribute('data-scope'); });
  }
  function label(scope) {
    var parts = scope.split(':');
    var p = projects.filter(function (x) { return x.id === parts[0]; })[0];
    if (!p) return scope;
    if (!parts[1]) return p.name + ' (alles)';
    var t = (p.teams || []).filter(function (x) { return x.id === parts[1]; })[0];
    return p.name + ' · ' + (t ? t.name : parts[1]);
  }

  function renderList() {
    var host = document.getElementById('list');
    host.innerHTML = '<h2>Personen</h2>';
    if (!users.length) { host.insertAdjacentHTML('beforeend', '<p>Noch niemand angelegt.</p>'); return; }
    users.forEach(function (u) {
      var d = document.createElement('div');
      d.className = 'user' + (u.disabled ? ' off' : '');
      d.innerHTML = '<div class="row"><h3>' + esc(u.name) + '</h3>' + (u.disabled ? '<span class="tag">gesperrt</span>' : '') + '</div>' +
        '<div>' + (u.scopes.length ? u.scopes.map(function (s) { return '<span class="tag">' + esc(label(s)) + '</span>'; }).join('') : '<em>Nichts freigegeben</em>') + '</div>' +
        '<details><summary>Bearbeiten</summary><div class="scopes" data-edit>' + scopeBoxes('e', u.scopes) + '</div>' +
        '<div class="row" style="margin-top:10px"><input type="password" placeholder="Neues Passwort (optional)" autocomplete="new-password" data-pw style="max-width:260px">' +
        '<button class="b" data-act="save">Speichern</button>' +
        '<button class="b alt" data-act="toggle">' + (u.disabled ? 'Entsperren' : 'Sperren') + '</button>' +
        '<button class="b red" data-act="del">Löschen</button><span class="msg" data-msg></span></div></details>';
      d.addEventListener('click', function (ev) {
        var act = ev.target.getAttribute && ev.target.getAttribute('data-act');
        if (!act) return;
        var msg = d.querySelector('[data-msg]');
        var run;
        if (act === 'save') {
          var body = { scopes: picked(d.querySelector('[data-edit]')) };
          var pw = d.querySelector('[data-pw]').value; if (pw) body.password = pw;
          run = api('PATCH', body, '?id=' + encodeURIComponent(u.id));
        } else if (act === 'toggle') {
          run = api('PATCH', { disabled: !u.disabled }, '?id=' + encodeURIComponent(u.id));
        } else if (act === 'del') {
          if (!confirm(u.name + ' wirklich löschen?')) return;
          run = api('DELETE', null, '?id=' + encodeURIComponent(u.id));
        }
        run.then(function (list) { users = list; renderList(); }).catch(function (e) { msg.className = 'msg err'; msg.textContent = e.message; });
      });
      host.appendChild(d);
    });
  }

  document.getElementById('new').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var msg = document.getElementById('n-msg'); msg.className = 'msg'; msg.textContent = '';
    api('POST', { name: document.getElementById('n-name').value, password: document.getElementById('n-pw').value, scopes: picked(document.getElementById('n-scopes')) })
      .then(function (list) {
        users = list; renderList();
        ev.target.reset();
        document.getElementById('n-scopes').innerHTML = scopeBoxes('n', []);
        msg.textContent = 'Angelegt ✓';
      })
      .catch(function (e) { msg.className = 'msg err'; msg.textContent = e.message; });
  });

  Promise.all([
    fetch('/hq/data.json', { cache: 'no-store' }).then(function (r) { return r.json(); }),
    api('GET')
  ]).then(function (res) {
    projects = res[0].projects; users = res[1];
    document.getElementById('n-scopes').innerHTML = scopeBoxes('n', []);
    renderList();
  }).catch(function (e) {
    document.getElementById('list').innerHTML = '<h2>Personen</h2><p class="msg err">Konnte nicht laden: ' + esc(e.message) + '</p>';
  });
})();
