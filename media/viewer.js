/* global acquireVsCodeApi */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');

  let state = {
    name: '',
    summary: null,
    pageSize: 100,
    page: 0,
    total: 0,
    rows: [],
    selected: null,
    tab: 'segments',
    req: 0,
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function post(msg) {
    state.req += 1;
    vscode.postMessage({ ...msg, req: state.req });
  }

  function fmtSize(n) {
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  function renderShell() {
    const s = state.summary;
    const errChip = s.errorCount > 0 ? `<span class="chip bad"><b>Errors:</b> ${s.errorCount}</span>` : '<span class="chip"><b>Checks:</b> OK</span>';
    const warnChip = s.warningCount > 0 ? `<span class="chip warn"><b>Warnings:</b> ${s.warningCount}</span>` : '';
    const phiChip = s.phiFieldCount > 0 ? `<span class="chip warn"><b>PHI Fields:</b> ${s.phiFieldCount}</span>` : '<span class="chip"><b>PHI Fields:</b> 0</span>';
    const segOpts = (s.segmentTypes || []).map(([t, c]) => `<option value="${esc(t)}">${esc(t)} (${c})</option>`).join('');
    const msgOpts = (s.messages || []).map((m) => `<option value="${m.index}">Msg #${m.index}: ${esc(m.messageType || 'HL7')} (${esc(m.controlId || '-')})</option>`).join('');

    app.innerHTML = `
      <div class="top">
        <div class="title">
          <span class="name">${esc(state.name)}</span>
          <span class="kind">HL7 v2 (${esc((s.versions || []).join(', ') || '2.x')}) · Offline (0 PHI uploaded) · ${fmtSize(s.fileSize)}</span>
        </div>
        <div class="summary">
          <span class="chip"><b>Messages:</b> ${s.messageCount}</span>
          <span class="chip"><b>Segments:</b> ${s.segmentCount}</span>
          ${phiChip}${errChip}${warnChip}
        </div>
        <div class="toolbar">
          <input id="q" type="search" placeholder="Filter by segment, patient, code or value..." />
          <select id="segFilter">
            <option value="">All segments</option>
            ${segOpts}
          </select>
          <select id="msgFilter">
            <option value="">All messages</option>
            ${msgOpts}
          </select>
          <button id="filterBtn" type="button">Filter</button>
          <span class="sep"></span>
          <div id="protools"></div>
        </div>
        <div class="tabs">
          <button class="tab on" data-tab="segments" type="button">Segments (${s.segmentCount})</button>
          <button class="tab" data-tab="messages" type="button">Messages (${s.messageCount})</button>
          <button class="tab" data-tab="findings" type="button">Validation Findings (${s.errorCount + s.warningCount})</button>
        </div>
        <div id="hint" class="hint"></div>
      </div>
      <div class="main">
        <div id="leftPane" class="tablewrap"></div>
        <div id="detail" class="detail"><p class="muted">Select a segment row to inspect its fields, components and HIPAA PHI indicators.</p></div>
      </div>
      <div class="pager">
        <button id="prev" type="button">Prev</button>
        <span id="pageInfo"></span>
        <button id="next" type="button">Next</button>
      </div>
    `;

    const q = document.getElementById('q');
    const sSel = document.getElementById('segFilter');
    const mSel = document.getElementById('msgFilter');
    const runFilter = () => {
      state.page = 0;
      post({ type: 'filter', filter: { text: q.value, segment: sSel.value, message: mSel.value } });
    };
    document.getElementById('filterBtn').addEventListener('click', runFilter);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') runFilter(); });
    sSel.addEventListener('change', runFilter);
    mSel.addEventListener('change', runFilter);

    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((b) => b.classList.remove('on'));
        btn.classList.add('on');
        state.tab = btn.dataset.tab;
        renderPane();
      });
    });

    document.getElementById('prev').addEventListener('click', () => {
      if (state.page > 0) { state.page -= 1; loadPage(); }
    });
    document.getElementById('next').addEventListener('click', () => {
      if ((state.page + 1) * state.pageSize < state.total) { state.page += 1; loadPage(); }
    });
  }

  function loadPage() {
    post({ type: 'page', from: state.page * state.pageSize, n: state.pageSize });
  }

  function renderPane() {
    const left = document.getElementById('leftPane');
    const pager = document.querySelector('.pager');
    const s = state.summary;

    if (state.tab === 'messages') {
      pager.style.display = 'none';
      const rows = (s.messages || []).map((m) => `<tr>
        <td class="num">${m.index}</td>
        <td>${esc(m.messageType || '-')}</td>
        <td>${esc(m.controlId || '-')}</td>
        <td>${esc(m.version || '-')}</td>
        <td>${esc(m.sendingApp || '-')} -&gt; ${esc(m.receivingApp || '-')}</td>
        <td>${esc(m.timestamp || '-')}</td>
        <td class="num">${m.segmentCount}</td>
        <td class="num">${m.phiCount}</td>
      </tr>`).join('');
      left.innerHTML = `<table id="grid"><thead><tr><th class="num">#</th><th>Type</th><th>Control ID</th><th>Ver</th><th>Route</th><th>Timestamp</th><th class="num">Segs</th><th class="num">PHI</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="muted">No messages.</td></tr>'}</tbody></table>`;
      return;
    }

    if (state.tab === 'findings') {
      pager.style.display = 'none';
      const fRows = (s.findings || []).map((f) => `<tr>
        <td class="${f.severity === 'error' ? 'bad' : ''}">${esc(f.severity.toUpperCase())}</td>
        <td class="num">${f.line}</td>
        <td class="num">${f.msgIndex}</td>
        <td>${esc(f.segment)}</td>
        <td>${esc(f.field)}</td>
        <td>${esc(f.finding)}</td>
      </tr>`).join('');
      left.innerHTML = fRows
        ? `<table id="grid"><thead><tr><th>Severity</th><th class="num">Line</th><th class="num">Msg</th><th>Seg</th><th>Field</th><th>Finding</th></tr></thead><tbody>${fRows}</tbody></table>`
        : '<p class="muted" style="padding:12px;">All required segment and field checks passed.</p>';
      return;
    }

    pager.style.display = 'flex';
    const body = state.rows.map((r) => {
      const sel = state.selected === r.index ? ' class="sel"' : '';
      const phiBadge = r.phiCount > 0 ? `<span class="badge-mismatch">PHI:${r.phiCount}</span>` : '';
      return `<tr data-idx="${r.index}"${sel}>
        <td class="num">${r.msgIndex}</td>
        <td class="num">${r.line}</td>
        <td><strong>${esc(r.type)}</strong> ${phiBadge}</td>
        <td>${esc(r.name)}</td>
        <td class="num">${r.fieldCount}</td>
        <td>${esc(r.preview || '-')}</td>
      </tr>`;
    }).join('');
    left.innerHTML = `<table id="grid">
      <thead><tr><th class="num">Msg</th><th class="num">Line</th><th>Seg</th><th>Description</th><th class="num">Fields</th><th>Summary</th></tr></thead>
      <tbody>${body || '<tr><td colspan="6" class="muted">No matching segments.</td></tr>'}</tbody>
    </table>`;

    left.querySelectorAll('tbody tr[data-idx]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.dataset.idx);
        state.selected = idx;
        left.querySelectorAll('tbody tr').forEach((row) => row.classList.toggle('sel', Number(row.dataset.idx) === idx));
        post({ type: 'detail', index: idx });
      });
    });

    const pages = Math.max(1, Math.ceil(state.total / state.pageSize));
    document.getElementById('pageInfo').textContent = `Page ${state.page + 1} of ${pages} (${state.total} segments)`;
    document.getElementById('prev').disabled = state.page <= 0;
    document.getElementById('next').disabled = (state.page + 1) * state.pageSize >= state.total;
  }

  function renderDetail(d) {
    const el = document.getElementById('detail');
    if (!d) {
      el.innerHTML = '<p class="muted">No segment selected.</p>';
      return;
    }
    const rows = (d.fields || []).filter((f) => f.value !== '').map((f) => {
      const phi = f.phi ? '<span class="badge-mismatch">PHI</span>' : '';
      return `<tr>
        <td class="num">${esc(d.type)}-${f.index}</td>
        <td>${esc(f.name)} ${phi}</td>
        <td><code>${esc(f.value)}</code></td>
      </tr>`;
    }).join('');
    el.innerHTML = `
      <div class="dhead"><strong>${esc(d.type)}: ${esc(d.name)}</strong><span class="muted">Msg #${d.msgIndex} · Line ${d.line}</span></div>
      <div class="meta"><strong>Populated fields:</strong> ${(d.fields || []).filter((f) => f.value !== '').length} · <strong>PHI fields:</strong> ${d.phiCount}</div>
      <table class="splits"><thead><tr><th class="num">Field</th><th>Name</th><th>Value</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">No populated fields.</td></tr>'}</tbody></table>
    `;
  }

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'init':
        if (m.error) {
          app.innerHTML = `<div class="error"><strong>Could not open ${esc(m.name)}</strong><p>${esc(m.error)}</p></div>`;
          return;
        }
        state.name = m.name;
        state.summary = m.summary;
        state.pageSize = m.pageSize || 100;
        state.page = 0;
        renderShell();
        loadPage();
        return;
      case 'pageResult':
        state.total = m.total;
        state.rows = m.rows || [];
        renderPane();
        if (state.rows.length && state.selected == null) {
          state.selected = state.rows[0].index;
          post({ type: 'detail', index: state.selected });
        }
        return;
      case 'filterResult':
        state.total = m.count;
        document.getElementById('hint').textContent = m.count < m.total ? `Showing ${m.count} of ${m.total} segments.` : '';
        loadPage();
        return;
      case 'detailResult':
        renderDetail(m.detail);
        return;
      case 'hint':
        if (document.getElementById('hint')) document.getElementById('hint').textContent = m.text || '';
        return;
      default:
    }
  });

  post({ type: 'ready' });
})();
