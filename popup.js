const STORAGE_KEY = 'timeTracking';

function getDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return '< 1m';
}

function getDaysInRange(view) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const keys = [];
  if (view === 'day') {
    keys.push(getDateKey(today));
    return keys;
  }
  let count = view === 'week' ? 7 : 30;
  for (let i = 0; i < count; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    keys.push(getDateKey(d));
  }
  return keys;
}

function aggregateByDomain(tracking, dateKeys) {
  const byDomain = {};
  for (const key of dateKeys) {
    const day = tracking[key];
    if (!day) continue;
    for (const [domain, seconds] of Object.entries(day)) {
      byDomain[domain] = (byDomain[domain] || 0) + seconds;
    }
  }
  return byDomain;
}

function render(view) {
  chrome.storage.local.get(STORAGE_KEY, (data) => {
    const tracking = data[STORAGE_KEY] || {};
    const dateKeys = getDaysInRange(view);
    const byDomain = aggregateByDomain(tracking, dateKeys);
    const entries = Object.entries(byDomain).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, sec]) => s + sec, 0);

    const totalEl = document.getElementById('totalTime');
    const labelEl = document.getElementById('summaryLabel');
    const listEl = document.getElementById('sitesList');
    const emptyEl = document.getElementById('emptyState');

    totalEl.textContent = formatDuration(total);
    labelEl.textContent =
      view === 'day' ? 'today' : view === 'week' ? 'this week' : 'this month';

    listEl.innerHTML = '';
    if (entries.length === 0) {
      emptyEl.classList.add('visible');
      return;
    }
    emptyEl.classList.remove('visible');
    for (const [domain, seconds] of entries) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="domain">${escapeHtml(
        domain
      )}</span><span class="time">${formatDuration(seconds)}</span>`;
      listEl.appendChild(li);
    }
  });
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document
      .querySelectorAll('.tab')
      .forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    render(btn.dataset.view);
  });
});

// Initial render
render('day');
