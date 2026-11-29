'use strict';
/* ---- boot ---- */
(function boot() {
  S = loadStore();
  if (!S || !S.v || !S.users) { S = buildSeed(); save(); }
  else if (S.v < SEED_V) { purgeDemo(S); save(); }                 // clears the old sample accounts, keeps real data
  if (!S.seedDate || Math.abs(daysBetween(S.seedDate, todayISO())) > 10) { S.term = termInfo(todayISO()); S.seedDate = todayISO(); save(); }
  if (!S.settings) S.settings = JSON.parse(JSON.stringify(SITE));      // upgrade older saved data
  applySiteSettings();
  render();
  // Check for a real, already-signed-in session (e.g. returning visitor with a valid cookie).
  // Silent and non-blocking: the page above renders immediately either way.
  detectBackend().then(async info => {
    if (!info.connected) return;
    if (info.user) await syncForUser(mirrorSignedInUser(info.user));
    else {
      await Promise.all([syncCatalog(null), syncSite(null)]);
      // Signed out on the server (session expired, password changed, account removed)
      // but still marked signed in here: sign out locally too, so a protected page —
      // e.g. a message link from an email — goes to sign-in and then straight back.
      if (S.session) { const was = me(); if (was && was.live) { S.session = null; save(); render(); return; } }
    }
    // Don't yank the page out from under someone who is already typing into a
    // form (a full re-render would clear what they've entered so far) — the
    // correct state is saved either way, so the next natural navigation picks
    // it up if we skip re-rendering right now.
    const active = document.activeElement;
    if (!active || !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) render();
  });
})();
