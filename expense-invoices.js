// Expense Invoices: upload PDF to Firebase Storage + index in Firestore

let currentUser = null;
let currentCompanyId = null;
let db = null;
let storage = null;

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

const state = {
  invoices: [],
  filtered: [],
  selectedFile: null,
  uploading: false,
};

const PDF_INDEXING = {
  maxPages: 25,
  maxPreviewChars: 6000,
  maxTokens: 500,
  minTokenLen: 3,
};

function setAvatarInitial(text) {
  const userAvatar = document.getElementById('userAvatar');
  const circle = userAvatar?.querySelector('.avatar-circle');
  if (circle) circle.textContent = (text || 'U').charAt(0).toUpperCase();
}

function setupUserMenu() {
  const userAvatar = document.getElementById('userAvatar');
  const userDropdown = document.getElementById('userDropdown');
  const logoutButton = document.getElementById('logoutButton');

  userAvatar?.addEventListener('click', (e) => {
    e.stopPropagation();
    userDropdown?.classList.toggle('show');
  });
  document.addEventListener('click', () => userDropdown?.classList.remove('show'));

  logoutButton?.addEventListener('click', async () => {
    if (!window.signOut || !window.firebaseAuth) return;
    await window.signOut(window.firebaseAuth);
    window.location.href = 'index.html';
  });
}

function toDate(value) {
  if (!value) return null;
  if (value.toDate) return value.toDate();
  if (typeof value === 'string') return new Date(value);
  if (value.seconds) return new Date(value.seconds * 1000);
  return value instanceof Date ? value : null;
}

function formatDate(d) {
  if (!d) return '-';
  try {
    return d.toLocaleDateString();
  } catch {
    return '-';
  }
}

function formatCurrencyMvr(amount) {
  const v = Number(amount || 0);
  return `Rf ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function normalizeText(str) {
  return (str || '').toLowerCase().trim();
}

function setHint(message, tone = 'info') {
  const el = document.getElementById('uploadHint');
  if (!el) return;
  el.textContent = message || '';
  el.classList.remove('error', 'success');
  if (tone === 'error') el.classList.add('error');
  if (tone === 'success') el.classList.add('success');
}

function setProgress({ visible, pct = 0, label = '' }) {
  const wrap = document.getElementById('uploadProgressWrap');
  const fill = document.getElementById('uploadProgressFill');
  const pctEl = document.getElementById('uploadProgressPct');
  const labelEl = document.getElementById('uploadProgressLabel');
  if (!wrap || !fill || !pctEl || !labelEl) return;

  wrap.hidden = !visible;
  const clamped = Math.max(0, Math.min(100, pct));
  fill.style.width = `${clamped}%`;
  pctEl.textContent = `${Math.round(clamped)}%`;
  labelEl.textContent = label || 'Uploading…';
}

function setUploadDisabled(disabled) {
  const uploadBtn = document.getElementById('uploadBtn');
  const clearBtn = document.getElementById('clearFormBtn');
  if (uploadBtn) uploadBtn.disabled = !!disabled;
  if (clearBtn) clearBtn.disabled = !!disabled;
}

function updateSelectedFile(file) {
  state.selectedFile = file || null;
  const nameEl = document.getElementById('fileNameLabel');
  const metaEl = document.getElementById('fileMetaLabel');

  if (!file) {
    if (nameEl) nameEl.textContent = 'Click to choose a PDF, or drag & drop';
    if (metaEl) metaEl.textContent = 'Max 15 MB • PDF only';
    return;
  }

  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  if (nameEl) nameEl.textContent = file.name;
  if (metaEl) metaEl.textContent = `${sizeMb} MB • ${file.type || 'application/pdf'}`;
}

function validatePdf(file) {
  if (!file) return 'Please choose a PDF file.';
  const typeOk = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!typeOk) return 'PDF only. Please upload a .pdf file.';
  if (file.size > MAX_FILE_BYTES) return 'File is too large (max 15 MB).';
  return null;
}

function pdfJsReady() {
  return !!(window.pdfjsLib && window.pdfjsLib.getDocument);
}

function tokenize(text) {
  const raw = normalizeText(text);
  if (!raw) return [];

  // Simple tokenizer: alphanumerics only (keeps it robust across browsers)
  const parts = raw.split(/[^a-z0-9]+/g).filter(Boolean);
  const set = new Set();
  for (const p of parts) {
    if (p.length < PDF_INDEXING.minTokenLen) continue;
    set.add(p);
    if (set.size >= PDF_INDEXING.maxTokens) break;
  }
  return Array.from(set);
}

async function extractPdfText(file) {
  if (!pdfJsReady()) throw new Error('PDF text indexing is not available (PDF.js not loaded).');

  // Read file into ArrayBuffer
  const buffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
  const pageCount = Math.min(pdf.numPages || 0, PDF_INDEXING.maxPages);

  let fullText = '';
  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = (content.items || [])
      .map((it) => (it && typeof it.str === 'string' ? it.str : ''))
      .filter(Boolean)
      .join(' ');
    if (pageText) fullText += (fullText ? '\n' : '') + pageText;
    if (fullText.length >= PDF_INDEXING.maxPreviewChars * 2) break; // hard stop
  }

  const preview = fullText.slice(0, PDF_INDEXING.maxPreviewChars);
  const tokens = tokenize(fullText);
  return { preview, tokens, pagesIndexed: pageCount };
}

async function loadUserProfile() {
  const { doc, getDoc } = window.firestore;
  const profileRef = doc(db, 'users', currentUser.uid);
  const snap = await getDoc(profileRef);
  if (!snap.exists()) throw new Error('User profile not found');
  const data = snap.data();
  currentCompanyId = data.companyId || null;
  if (!currentCompanyId) throw new Error('No companyId on user profile');
}

function getInvoiceCollectionRef() {
  const { collection } = window.firestore;
  return collection(db, 'companies', currentCompanyId, 'expenseInvoices');
}

function buildStoragePath({ companyId, now, originalName }) {
  const safeName = (originalName || 'invoice.pdf')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const rand = Math.random().toString(16).slice(2, 10);
  return `companies/${companyId}/expenseInvoices/${yyyy}-${mm}/${now.getTime()}_${rand}_${safeName}`;
}

async function uploadInvoice({ file, vendor, invoiceDate, amountMvr, notes }) {
  const validationError = validatePdf(file);
  if (validationError) throw new Error(validationError);
  if (!currentCompanyId) throw new Error('Missing companyId. Please re-login.');

  const now = new Date();
  const storagePath = buildStoragePath({ companyId: currentCompanyId, now, originalName: file.name });
  const storageRef = window.storage.ref(storage, storagePath);

  setProgress({ visible: true, pct: 0, label: 'Uploading PDF…' });
  setUploadDisabled(true);
  state.uploading = true;

  // Kick off text extraction in parallel (best-effort).
  const textExtractionPromise = (async () => {
    try {
      return await extractPdfText(file);
    } catch (e) {
      console.warn('PDF text extraction failed (ignored):', e);
      return null;
    }
  })();

  const uploadTask = window.storage.uploadBytesResumable(storageRef, file, {
    contentType: 'application/pdf',
    customMetadata: {
      companyId: currentCompanyId,
      uploadedBy: currentUser?.email || currentUser?.uid || '',
    }
  });

  const snapshot = await new Promise((resolve, reject) => {
    uploadTask.on('state_changed', (snap) => {
      const pct = snap.totalBytes ? (snap.bytesTransferred / snap.totalBytes) * 100 : 0;
      setProgress({ visible: true, pct, label: 'Uploading PDF…' });
    }, reject, () => resolve(uploadTask.snapshot));
  });

  setProgress({ visible: true, pct: 100, label: 'Finalizing…' });
  const downloadUrl = await window.storage.getDownloadURL(snapshot.ref);

  setProgress({ visible: true, pct: 100, label: 'Indexing PDF text…' });
  const extracted = await textExtractionPromise;

  const invoiceDateTs = invoiceDate ? window.firestore.Timestamp.fromDate(invoiceDate) : null;
  const amount = amountMvr != null && amountMvr !== '' ? Number(amountMvr) : 0;

  const payload = {
    fileName: file.name,
    contentType: file.type || 'application/pdf',
    size: file.size,
    storagePath,
    downloadUrl,
    vendor: vendor || '',
    invoiceDate: invoiceDateTs || window.firestore.Timestamp.fromDate(now),
    amountMvr: Number.isFinite(amount) ? amount : 0,
    notes: notes || '',
    uploadedAt: window.firestore.Timestamp.now(),
    uploadedBy: currentUser?.email || '',
    uploadedByUid: currentUser?.uid || '',
  };

  if (extracted && (extracted.preview || (extracted.tokens && extracted.tokens.length))) {
    payload.textPreview = extracted.preview || '';
    payload.textTokens = Array.isArray(extracted.tokens) ? extracted.tokens : [];
    payload.textIndexedAt = window.firestore.Timestamp.now();
    payload.pagesIndexed = Number(extracted.pagesIndexed || 0);
  }

  const { addDoc } = window.firestore;
  const colRef = getInvoiceCollectionRef();
  await addDoc(colRef, payload);
}

async function loadInvoices() {
  const subtitle = document.getElementById('listSubtitle');
  if (subtitle) subtitle.textContent = 'Loading…';

  const { query, orderBy, limit, getDocs } = window.firestore;
  const colRef = getInvoiceCollectionRef();
  const q = query(colRef, orderBy('invoiceDate', 'desc'), limit(300));
  const snap = await getDocs(q);

  const rows = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data() || {};
    rows.push({
      id: docSnap.id,
      fileName: d.fileName || 'Invoice.pdf',
      vendor: d.vendor || '',
      notes: d.notes || '',
      textPreview: d.textPreview || '',
      textTokens: Array.isArray(d.textTokens) ? d.textTokens : [],
      pagesIndexed: Number(d.pagesIndexed || 0),
      textIndexedAt: toDate(d.textIndexedAt),
      amountMvr: Number(d.amountMvr || 0),
      invoiceDate: toDate(d.invoiceDate),
      uploadedAt: toDate(d.uploadedAt),
      uploadedBy: d.uploadedBy || '',
      downloadUrl: d.downloadUrl || '',
      storagePath: d.storagePath || '',
      size: Number(d.size || 0),
    });
  });

  state.invoices = rows;
  applyFilters();
}

function matchesFilters(inv, filters) {
  const q = normalizeText(filters.query);
  if (q) {
    const haystack = normalizeText([inv.vendor, inv.fileName, inv.notes, inv.uploadedBy, inv.textPreview].join(' '));
    if (!haystack.includes(q)) return false;
  }

  const vendorQ = normalizeText(filters.vendor);
  if (vendorQ) {
    if (!normalizeText(inv.vendor).includes(vendorQ)) return false;
  }

  const d = inv.invoiceDate || inv.uploadedAt;
  if (filters.from && d && d < filters.from) return false;
  if (filters.toEnd && d && d >= filters.toEnd) return false;
  return true;
}

function readFilters() {
  const queryEl = document.getElementById('searchInput');
  const fromEl = document.getElementById('filterFrom');
  const toEl = document.getElementById('filterTo');
  const vendorEl = document.getElementById('filterVendor');

  const from = fromEl?.value ? new Date(fromEl.value) : null;
  const to = toEl?.value ? new Date(toEl.value) : null;
  const toEnd = to ? new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1) : null;

  return {
    query: queryEl?.value || '',
    from,
    toEnd,
    vendor: vendorEl?.value || '',
  };
}

function applyFilters() {
  const filters = readFilters();
  state.filtered = state.invoices.filter((inv) => matchesFilters(inv, filters));

  // Sort: newest first by invoiceDate (fallback uploadedAt)
  state.filtered.sort((a, b) => {
    const da = (a.invoiceDate || a.uploadedAt || new Date(0)).getTime();
    const db2 = (b.invoiceDate || b.uploadedAt || new Date(0)).getTime();
    return db2 - da;
  });

  render();
}

function render() {
  const grid = document.getElementById('invoiceGrid');
  const empty = document.getElementById('emptyState');
  const subtitle = document.getElementById('listSubtitle');
  const resultsCount = document.getElementById('resultsCount');
  const resultsTotal = document.getElementById('resultsTotal');

  const list = state.filtered;
  const total = list.reduce((sum, r) => sum + (Number(r.amountMvr) || 0), 0);
  if (resultsCount) resultsCount.textContent = String(list.length);
  if (resultsTotal) resultsTotal.textContent = formatCurrencyMvr(total);

  if (subtitle) {
    subtitle.textContent = `${list.length} invoice${list.length === 1 ? '' : 's'} • stored at companies/${currentCompanyId}/expenseInvoices`;
  }

  if (!grid || !empty) return;
  grid.innerHTML = '';

  empty.hidden = list.length !== 0;
  if (!list.length) return;

  for (const inv of list) {
    grid.appendChild(createInvoiceCard(inv));
  }
}

function createInvoiceCard(inv) {
  const card = document.createElement('div');
  card.className = 'invoice-card';
  card.dataset.invoiceId = inv.id;

  const dateLabel = formatDate(inv.invoiceDate || inv.uploadedAt);
  const amountLabel = formatCurrencyMvr(inv.amountMvr);
  const vendorTitle = inv.vendor ? inv.vendor : inv.fileName;

  card.innerHTML = `
    <div class="invoice-card-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <line x1="8" y1="13" x2="16" y2="13"></line>
        <line x1="8" y1="17" x2="16" y2="17"></line>
      </svg>
    </div>
    <div class="invoice-card-meta">
      <div class="invoice-card-title" title="${escapeHtml(vendorTitle)}">${escapeHtml(vendorTitle)}</div>
      <div class="invoice-card-subtitle">
        <div><strong>${escapeHtml(amountLabel)}</strong> • ${escapeHtml(dateLabel)}</div>
        <div title="${escapeHtml(inv.fileName)}">${escapeHtml(inv.fileName)}</div>
      </div>
      <div class="invoice-card-chips">
        ${inv.vendor ? `<span class="invoice-chip" title="Vendor">${escapeHtml(inv.vendor)}</span>` : ''}
        ${inv.notes ? `<span class="invoice-chip" title="Notes">${escapeHtml(truncate(inv.notes, 42))}</span>` : ''}
        ${inv.textIndexedAt ? `<span class="invoice-chip" title="PDF indexed">${escapeHtml(`Indexed (${inv.pagesIndexed || 0}p)`)}</span>` : ''}
        ${inv.uploadedBy ? `<span class="invoice-chip" title="Uploaded by">${escapeHtml(inv.uploadedBy)}</span>` : ''}
      </div>
    </div>
    <div class="invoice-actions">
      <button class="invoice-action-btn" type="button" data-action="view" title="View PDF" aria-label="View PDF">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        </svg>
      </button>
      <button class="invoice-action-btn" type="button" data-action="download" title="Download" aria-label="Download">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
      </button>
      <button class="invoice-action-btn danger" type="button" data-action="delete" title="Delete" aria-label="Delete">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"></polyline>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
      </button>
    </div>
  `;

  card.addEventListener('click', (e) => {
    const actionBtn = e.target?.closest?.('[data-action]');
    if (!actionBtn) return;
    e.preventDefault();
    e.stopPropagation();
    const action = actionBtn.getAttribute('data-action');
    onInvoiceAction(inv, action);
  });

  return card;
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function truncate(str, max) {
  const s = String(str || '');
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

async function onInvoiceAction(inv, action) {
  if (!inv) return;

  if (action === 'view') {
    if (!inv.downloadUrl) {
      alert('No download URL found for this invoice.');
      return;
    }
    window.open(inv.downloadUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  if (action === 'download') {
    if (!inv.downloadUrl) {
      alert('No download URL found for this invoice.');
      return;
    }
    const a = document.createElement('a');
    a.href = inv.downloadUrl;
    a.target = '_blank';
    a.rel = 'noopener';
    a.download = inv.fileName || 'invoice.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  if (action === 'delete') {
    const ok = confirm('Delete this invoice? This will remove the PDF and its record.');
    if (!ok) return;
    try {
      await deleteInvoice(inv);
      await loadInvoices();
      setHint('Invoice deleted.', 'success');
    } catch (err) {
      console.error('Delete invoice failed:', err);
      alert(`Failed to delete invoice: ${err.message || err}`);
    }
  }
}

async function deleteInvoice(inv) {
  if (!inv.id) throw new Error('Missing invoice id.');
  const { doc, deleteDoc } = window.firestore;
  const docRef = doc(db, 'companies', currentCompanyId, 'expenseInvoices', inv.id);

  // Delete Firestore doc first (so UI updates even if Storage fails)
  await deleteDoc(docRef);

  // Best-effort delete Storage object
  if (inv.storagePath) {
    try {
      const objRef = window.storage.ref(storage, inv.storagePath);
      await window.storage.deleteObject(objRef);
    } catch (e) {
      console.warn('Storage delete failed (ignored):', e);
    }
  }
}

function resetFilters() {
  const searchInput = document.getElementById('searchInput');
  const clearSearch = document.getElementById('clearSearch');
  const fromEl = document.getElementById('filterFrom');
  const toEl = document.getElementById('filterTo');
  const vendorEl = document.getElementById('filterVendor');

  if (searchInput) searchInput.value = '';
  if (fromEl) fromEl.value = '';
  if (toEl) toEl.value = '';
  if (vendorEl) vendorEl.value = '';
  if (clearSearch) clearSearch.hidden = true;
  applyFilters();
}

function clearForm() {
  const form = document.getElementById('uploadForm');
  if (form) form.reset();
  updateSelectedFile(null);
  setHint('');
  setProgress({ visible: false, pct: 0, label: '' });
}

function wireUploadUi() {
  const dropzone = document.getElementById('dropzone');
  const input = document.getElementById('pdfInput');
  const form = document.getElementById('uploadForm');
  const clearBtn = document.getElementById('clearFormBtn');

  dropzone?.addEventListener('click', () => input?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input?.click();
    }
  });

  input?.addEventListener('change', () => {
    const file = input.files && input.files[0] ? input.files[0] : null;
    updateSelectedFile(file);
    const err = validatePdf(file);
    if (err) setHint(err, 'error');
    else setHint('');
  });

  // Drag & drop
  const prevent = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((evt) => {
    dropzone?.addEventListener(evt, prevent);
  });
  dropzone?.addEventListener('dragover', () => dropzone.classList.add('dragover'));
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone?.addEventListener('drop', (e) => {
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0] || null;
    updateSelectedFile(file);
    const err = validatePdf(file);
    if (err) setHint(err, 'error');
    else setHint('');
  });

  clearBtn?.addEventListener('click', clearForm);

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.uploading) return;

    const vendor = document.getElementById('vendorInput')?.value?.trim() || '';
    const dateValue = document.getElementById('invoiceDateInput')?.value || '';
    const amount = document.getElementById('amountInput')?.value || '';
    const notes = document.getElementById('notesInput')?.value?.trim() || '';

    const file = state.selectedFile || (input?.files && input.files[0] ? input.files[0] : null);
    const errMsg = validatePdf(file);
    if (errMsg) {
      setHint(errMsg, 'error');
      return;
    }

    const invoiceDate = dateValue ? new Date(dateValue) : null;
    if (invoiceDate && Number.isNaN(invoiceDate.getTime())) {
      setHint('Invalid invoice date.', 'error');
      return;
    }

    try {
      setHint('Uploading…');
      await uploadInvoice({ file, vendor, invoiceDate, amountMvr: amount, notes });
      setHint('Uploaded successfully.', 'success');
      clearForm();
      await loadInvoices();
    } catch (err) {
      console.error('Upload failed:', err);
      setHint(err.message || String(err), 'error');
    } finally {
      state.uploading = false;
      setProgress({ visible: false, pct: 0, label: '' });
      setUploadDisabled(false);
    }
  });
}

function wireFiltersUi() {
  const searchInput = document.getElementById('searchInput');
  const clearSearch = document.getElementById('clearSearch');

  function syncClear() {
    const q = searchInput?.value || '';
    if (clearSearch) clearSearch.hidden = !q;
  }

  searchInput?.addEventListener('input', () => {
    syncClear();
    applyFilters();
  });

  clearSearch?.addEventListener('click', () => {
    if (!searchInput) return;
    searchInput.value = '';
    syncClear();
    applyFilters();
    searchInput.focus();
  });

  document.getElementById('filterFrom')?.addEventListener('change', applyFilters);
  document.getElementById('filterTo')?.addEventListener('change', applyFilters);
  document.getElementById('filterVendor')?.addEventListener('input', applyFilters);
  document.getElementById('resetFilters')?.addEventListener('click', resetFilters);
  document.getElementById('refreshBtn')?.addEventListener('click', loadInvoices);

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== searchInput) {
      e.preventDefault();
      searchInput?.focus();
    }
    if (e.key === 'Escape') {
      const active = document.activeElement;
      if (active === searchInput) {
        resetFilters();
        searchInput?.blur();
      }
    }
  });

  syncClear();
}

document.addEventListener('DOMContentLoaded', () => {
  setupUserMenu();
  wireUploadUi();
  wireFiltersUi();
  document.getElementById('emptyUploadCta')?.addEventListener('click', () => {
    document.getElementById('dropzone')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('dropzone')?.focus?.();
  });

  const waitFirebase = setInterval(() => {
    if (!window.onAuthStateChanged || !window.firebaseAuth || !window.firebaseFirestore || !window.firestore || !window.firebaseStorage || !window.storage) return;
    clearInterval(waitFirebase);
    db = window.firebaseFirestore;
    storage = window.firebaseStorage;

    window.onAuthStateChanged(window.firebaseAuth, async (user) => {
      if (!user) {
        window.location.href = 'index.html';
        return;
      }

      currentUser = user;
      const displayName = user.displayName || user.email?.split('@')[0] || 'User';
      const userName = document.getElementById('userName');
      const userEmail = document.getElementById('userEmail');
      if (userName) userName.textContent = displayName;
      if (userEmail) userEmail.textContent = user.email || '';
      setAvatarInitial(displayName);

      try {
        await loadUserProfile();
        await loadInvoices();
      } catch (err) {
        console.error('Expense invoices init error:', err);
        const subtitle = document.getElementById('listSubtitle');
        if (subtitle) subtitle.textContent = `Failed to load invoices: ${err.message || err}`;
        document.getElementById('emptyState')?.removeAttribute('hidden');
      }
    });
  }, 120);
});


