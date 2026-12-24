(() => {
  const SESSION_KEY = 'amy_archive_session_key';
  const DATA_URL = './data/projects.json';

  const state = {
    archive: null,
    selectedCategory: '전체',
    selectedVisibility: 'all',
    query: '',
    passcode: null,
    decryptedMap: new Map(), // id -> { url, localPath, note }
    pendingProject: null,
    toastTimer: null,
  };

  const els = {
    lockToggleBtn: document.getElementById('lock-toggle-btn'),
    categoryTabs: document.getElementById('category-tabs'),
    visibilityTabs: document.getElementById('visibility-tabs'),
    searchInput: document.getElementById('search-input'),
    cryptoWarning: document.getElementById('crypto-warning'),
    projectGrid: document.getElementById('project-grid'),
    emptyState: document.getElementById('empty-state'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    footerStats: document.getElementById('footer-stats'),
    pinModal: document.getElementById('pin-modal'),
    pinModalCard: document.getElementById('pin-modal-card'),
    pinFormView: document.getElementById('pin-form-view'),
    pinSuccessView: document.getElementById('pin-success-view'),
    pinModalTitle: document.getElementById('pin-modal-title'),
    pinModalDesc: document.getElementById('pin-modal-desc'),
    pinForm: document.getElementById('pin-form'),
    pinInput: document.getElementById('pin-input'),
    pinError: document.getElementById('pin-error'),
    pinSubmitBtn: document.getElementById('pin-submit-btn'),
    unlockTitle: document.getElementById('unlock-title'),
    unlockDesc: document.getElementById('unlock-desc'),
    unlockOpenLink: document.getElementById('unlock-open-link'),
    detailModal: document.getElementById('detail-modal'),
    detailCategoryBadge: document.getElementById('detail-category-badge'),
    detailStatusBadge: document.getElementById('detail-status-badge'),
    detailTitle: document.getElementById('detail-modal-title'),
    detailSummary: document.getElementById('detail-modal-summary'),
    detailFields: document.getElementById('detail-fields'),
    detailOpenBtn: document.getElementById('detail-open-btn'),
    toast: document.getElementById('toast'),
  };

  function hasWebCrypto() {
    return Boolean(window.crypto && window.crypto.subtle);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function isSafeHttpUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  async function decryptEnvelope(envelope, passcode) {
    if (!hasWebCrypto()) {
      throw new Error('이 환경에서는 암호 복호화(Web Crypto)를 사용할 수 없습니다. https:// 주소로 접속해주세요.');
    }

    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(passcode),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const key = await window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: base64ToBytes(envelope.salt),
        iterations: envelope.iter || 200000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    const plaintext = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(envelope.iv),
      },
      key,
      base64ToBytes(envelope.ct)
    );

    return JSON.parse(dec.decode(plaintext));
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2200);
  }

  function isUnlocked() {
    return Boolean(state.passcode);
  }

  function updateLockPill() {
    const icon = els.lockToggleBtn.querySelector('.lock-pill-icon');
    const label = els.lockToggleBtn.querySelector('.lock-pill-label');
    if (isUnlocked()) {
      els.lockToggleBtn.classList.add('is-unlocked');
      icon.textContent = '🔓';
      label.textContent = '해제됨 · 다시 잠그기';
    } else {
      els.lockToggleBtn.classList.remove('is-unlocked');
      icon.textContent = '🔒';
      label.textContent = '잠금 해제';
    }
  }

  function lockArchive() {
    state.passcode = null;
    state.decryptedMap.clear();
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore storage errors
    }
    updateLockPill();
    renderGrid();
    showToast('보안 아카이브가 다시 잠겼어요.');
  }

  async function tryUnlockAll(passcode, persist = true) {
    const auth = await decryptEnvelope(state.archive.authCheck, passcode);
    if (!auth || auth.ok !== true) {
      throw new Error('Invalid auth payload');
    }

    const nextMap = new Map();
    const privateItems = state.archive.projects.filter((p) => p.isPrivate);
    await Promise.all(
      privateItems.map(async (item) => {
        const decrypted = await decryptEnvelope(item.encryptedPayload, passcode);
        nextMap.set(item.id, decrypted);
      })
    );

    state.passcode = passcode;
    state.decryptedMap = nextMap;
    if (persist) {
      try {
        sessionStorage.setItem(SESSION_KEY, passcode);
      } catch {
        // ignore storage errors
      }
    }
    updateLockPill();
    renderGrid();
  }

  function getFilteredProjects() {
    const items = state.archive ? state.archive.projects : [];
    const q = state.query.trim().toLowerCase();

    return items.filter((item) => {
      if (state.selectedCategory !== '전체' && item.category !== state.selectedCategory) {
        return false;
      }
      if (state.selectedVisibility === 'public' && item.isPrivate) return false;
      if (state.selectedVisibility === 'private' && !item.isPrivate) return false;
      if (q) {
        const haystack = [
          item.title,
          item.summary,
          item.category,
          ...(Array.isArray(item.tags) ? item.tags : []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function renderCategories() {
    const categories = state.archive.categories || ['전체', '웹앱', '웹페이지', '게임', '기타'];
    const items = state.archive.projects;
    const frag = document.createDocumentFragment();

    for (const cat of categories) {
      const count = cat === '전체' ? items.length : items.filter((p) => p.category === cat).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cat-btn${state.selectedCategory === cat ? ' active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', state.selectedCategory === cat ? 'true' : 'false');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = cat;
      const countSpan = document.createElement('span');
      countSpan.className = 'cat-count';
      countSpan.textContent = String(count);

      btn.append(nameSpan, countSpan);
      btn.addEventListener('click', () => {
        state.selectedCategory = cat;
        renderCategories();
        renderGrid();
      });
      frag.appendChild(btn);
    }

    els.categoryTabs.replaceChildren(frag);
  }

  function createCardElement(item) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `card${item.isPrivate ? ' is-private' : ''}`;

    const top = document.createElement('div');
    top.className = 'card-top';

    const catChip = document.createElement('span');
    catChip.className = 'category-chip';
    catChip.textContent = item.category;

    const statusBadge = document.createElement('span');
    if (!item.isPrivate) {
      statusBadge.className = 'status-badge public';
      statusBadge.textContent = '🌐 공개';
    } else if (isUnlocked()) {
      statusBadge.className = 'status-badge unlocked';
      statusBadge.textContent = '🔓 해제됨';
    } else {
      statusBadge.className = 'status-badge locked';
      statusBadge.textContent = '🔒 보안';
    }

    top.append(catChip, statusBadge);

    const title = document.createElement('h3');
    title.className = 'card-title';
    title.textContent = item.title;

    const summary = document.createElement('p');
    summary.className = 'card-summary';
    summary.textContent = item.summary || '설명 없음';

    const tagsWrap = document.createElement('div');
    tagsWrap.className = 'card-tags';
    for (const tag of item.tags || []) {
      const pill = document.createElement('span');
      pill.className = 'tag-pill';
      pill.textContent = `#${tag}`;
      tagsWrap.appendChild(pill);
    }

    const footer = document.createElement('div');
    footer.className = 'card-footer';

    const dateSpan = document.createElement('span');
    dateSpan.textContent = item.date || '';

    const actionSpan = document.createElement('span');
    actionSpan.className = 'card-action';
    if (!item.isPrivate) {
      actionSpan.textContent = '열기 ↗';
    } else if (!isUnlocked()) {
      actionSpan.textContent = '잠금 해제 후 보기';
    } else {
      const payload = state.decryptedMap.get(item.id) || {};
      actionSpan.textContent = payload.url && !payload.localPath ? '열기 ↗' : '정보 보기 →';
    }

    footer.append(dateSpan, actionSpan);
    btn.append(top, title, summary, tagsWrap, footer);

    btn.addEventListener('click', () => handleCardClick(item));
    return btn;
  }

  function renderGrid() {
    const filtered = getFilteredProjects();
    if (filtered.length === 0) {
      els.projectGrid.replaceChildren();
      els.emptyState.hidden = false;
      return;
    }

    els.emptyState.hidden = true;
    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      frag.appendChild(createCardElement(item));
    }
    els.projectGrid.replaceChildren(frag);
  }

  function renderFooter() {
    const items = state.archive.projects;
    const publicCount = items.filter((p) => !p.isPrivate).length;
    const privateCount = items.length - publicCount;
    els.footerStats.textContent = `총 ${items.length}개 작품 · 공개 ${publicCount} · 보안 ${privateCount} · 업데이트 ${state.archive.updatedAt}`;
  }

  function closeModal(modalEl) {
    modalEl.hidden = true;
    if (modalEl === els.pinModal) {
      state.pendingProject = null;
      els.pinError.hidden = true;
      els.pinInput.value = '';
    }
  }

  function openPinModal(project = null) {
    state.pendingProject = project;
    els.pinFormView.hidden = false;
    els.pinSuccessView.hidden = true;
    els.pinError.hidden = true;
    els.pinInput.value = '';

    if (project) {
      els.pinModalTitle.textContent = project.title;
      els.pinModalDesc.textContent = '보안 작품의 주소와 정보를 열려면 비밀번호를 입력하세요.';
    } else {
      els.pinModalTitle.textContent = '보안 아카이브 잠금 해제';
      els.pinModalDesc.textContent = '한 번 입력하면 현재 탭 세션 동안 모든 보안 작품을 볼 수 있어요.';
    }

    els.pinModal.hidden = false;
    setTimeout(() => els.pinInput.focus(), 30);
  }

  function addDetailRow(label, value, isNote = false) {
    const row = document.createElement('div');
    row.className = 'detail-row';

    const head = document.createElement('div');
    head.className = 'detail-row-head';

    const labelEl = document.createElement('span');
    labelEl.className = 'detail-row-label';
    labelEl.textContent = label;

    head.appendChild(labelEl);

    if (!isNote) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-btn';
      copyBtn.textContent = '복사';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(value);
          showToast(`${label} 복사됨`);
        } catch {
          showToast('복사에 실패했어요. 직접 선택해 복사해주세요.');
        }
      });
      head.appendChild(copyBtn);
    }

    const valEl = document.createElement('p');
    valEl.className = `detail-row-value${isNote ? ' note-text' : ''}`;
    valEl.textContent = value;

    row.append(head, valEl);
    els.detailFields.appendChild(row);
  }

  function openDetailModal(item, payload) {
    els.detailCategoryBadge.textContent = item.category;
    els.detailStatusBadge.className = 'status-badge unlocked';
    els.detailStatusBadge.textContent = '🔓 해제됨';
    els.detailTitle.textContent = item.title;
    els.detailSummary.textContent = item.summary || '';
    els.detailFields.replaceChildren();

    const safeUrl = isSafeHttpUrl(payload.url) ? payload.url : '';
    if (safeUrl) addDetailRow('웹 주소 (URL)', safeUrl);
    if (payload.localPath) addDetailRow('로컬 경로', payload.localPath);
    if (payload.note) addDetailRow('메모', payload.note, true);

    if (!safeUrl && !payload.localPath && !payload.note) {
      addDetailRow('안내', '저장된 주소나 경로 정보가 없습니다.', true);
    }

    if (safeUrl) {
      els.detailOpenBtn.href = safeUrl;
      els.detailOpenBtn.hidden = false;
    } else {
      els.detailOpenBtn.hidden = true;
    }

    els.detailModal.hidden = false;
    setTimeout(() => {
      if (safeUrl) {
        els.detailOpenBtn.focus();
      } else {
        els.detailModal.querySelector('.copy-btn, .btn-ghost')?.focus();
      }
    }, 30);
  }

  function openProjectUnlocked(item) {
    const payload = state.decryptedMap.get(item.id) || {};
    const safeUrl = isSafeHttpUrl(payload.url) ? payload.url : '';
    if (safeUrl && !payload.localPath && !payload.note) {
      window.open(safeUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    openDetailModal(item, payload);
  }

  function handleCardClick(item) {
    if (!item.isPrivate) {
      if (isSafeHttpUrl(item.url)) {
        window.open(item.url, '_blank', 'noopener,noreferrer');
      } else {
        showToast('등록된 웹 주소가 없어요.');
      }
      return;
    }

    if (!isUnlocked()) {
      openPinModal(item);
      return;
    }

    openProjectUnlocked(item);
  }

  async function handlePinSubmit(event) {
    event.preventDefault();
    const passcode = els.pinInput.value.trim();
    if (!passcode) return;

    els.pinSubmitBtn.disabled = true;
    els.pinSubmitBtn.textContent = '확인 중...';
    els.pinError.hidden = true;

    try {
      await tryUnlockAll(passcode, true);
      const pending = state.pendingProject;
      if (!pending) {
        closeModal(els.pinModal);
        showToast('모든 보안 작품이 잠금 해제되었어요.');
        return;
      }

      const payload = state.decryptedMap.get(pending.id) || {};
      const safeUrl = isSafeHttpUrl(payload.url) ? payload.url : '';
      if (safeUrl && !payload.localPath && !payload.note) {
        els.pinFormView.hidden = true;
        els.pinSuccessView.hidden = false;
        els.unlockTitle.textContent = pending.title;
        els.unlockDesc.textContent = '아래 버튼을 누르거나 Enter 키로 바로 열 수 있어요.';
        els.unlockOpenLink.href = safeUrl;
        setTimeout(() => els.unlockOpenLink.focus(), 30);
      } else {
        closeModal(els.pinModal);
        openDetailModal(pending, payload);
      }
    } catch (err) {
      els.pinError.textContent = hasWebCrypto()
        ? '비밀번호가 일치하지 않습니다. 다시 확인해주세요.'
        : err.message;
      els.pinError.hidden = false;
      els.pinModalCard.classList.remove('shake');
      void els.pinModalCard.offsetWidth;
      els.pinModalCard.classList.add('shake');
      els.pinInput.select();
    } finally {
      els.pinSubmitBtn.disabled = false;
      els.pinSubmitBtn.textContent = '잠금 해제';
    }
  }

  function bindEvents() {
    els.lockToggleBtn.addEventListener('click', () => {
      if (isUnlocked()) {
        lockArchive();
      } else {
        openPinModal(null);
      }
    });

    els.visibilityTabs.addEventListener('click', (event) => {
      const btn = event.target.closest('.seg-btn');
      if (!btn) return;
      state.selectedVisibility = btn.dataset.visibility || 'all';
      for (const el of els.visibilityTabs.querySelectorAll('.seg-btn')) {
        el.classList.toggle('active', el === btn);
      }
      renderGrid();
    });

    els.searchInput.addEventListener('input', (event) => {
      state.query = event.target.value;
      renderGrid();
    });

    els.resetFiltersBtn.addEventListener('click', () => {
      state.selectedCategory = '전체';
      state.selectedVisibility = 'all';
      state.query = '';
      els.searchInput.value = '';
      for (const el of els.visibilityTabs.querySelectorAll('.seg-btn')) {
        el.classList.toggle('active', el.dataset.visibility === 'all');
      }
      renderCategories();
      renderGrid();
    });

    els.pinForm.addEventListener('submit', handlePinSubmit);

    els.unlockOpenLink.addEventListener('click', () => {
      setTimeout(() => closeModal(els.pinModal), 100);
    });

    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.close);
        if (target) closeModal(target);
      });
    }

    for (const backdrop of [els.pinModal, els.detailModal]) {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeModal(backdrop);
      });
    }

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!els.pinModal.hidden) closeModal(els.pinModal);
      if (!els.detailModal.hidden) closeModal(els.detailModal);
    });
  }

  async function init() {
    if (!hasWebCrypto()) {
      els.cryptoWarning.hidden = false;
    }

    bindEvents();

    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.archive = await res.json();
    } catch {
      els.footerStats.textContent = '데이터를 불러오지 못했습니다.';
      els.emptyState.hidden = false;
      return;
    }

    renderCategories();
    renderFooter();

    // Restore unlock state within the same browser tab session if present
    let savedPasscode = null;
    try {
      savedPasscode = sessionStorage.getItem(SESSION_KEY);
    } catch {
      savedPasscode = null;
    }

    if (savedPasscode && hasWebCrypto()) {
      try {
        await tryUnlockAll(savedPasscode, false);
      } catch {
        try {
          sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // ignore
        }
      }
    }

    updateLockPill();
    renderGrid();
  }

  init();
})();
