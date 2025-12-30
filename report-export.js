// Shared report export helpers (CSV + Print-to-PDF)
// Usage:
//   ReportExport.downloadCSVFromObjects({ filename, rows, columns })
//   ReportExport.printElementAsPDF({ element, title, filename })

(function () {
  function formatDateForFilename(date) {
    const d = date instanceof Date ? date : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const yyyy = d.getFullYear();
    const mm = pad(d.getMonth() + 1);
    const dd = pad(d.getDate());
    const hh = pad(d.getHours());
    const mi = pad(d.getMinutes());
    return `${yyyy}-${mm}-${dd}_${hh}-${mi}`;
  }

  function escapeCSV(value) {
    if (value === null || value === undefined) return '';
    const s = String(value);
    // Quote if it contains comma, quote, or newline.
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function downloadCSVFromObjects({ filename, rows, columns, headers }) {
    const safeFilename = filename || `export_${formatDateForFilename(new Date())}.csv`;
    const cols = Array.isArray(columns) ? columns : (rows?.[0] ? Object.keys(rows[0]) : []);
    const hdrs = Array.isArray(headers) && headers.length === cols.length ? headers : cols;

    const lines = [];
    lines.push(hdrs.map(escapeCSV).join(','));
    (rows || []).forEach((row) => {
      lines.push(cols.map((c) => escapeCSV(row?.[c])).join(','));
    });

    const csv = lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function printElementAsPDF({ element, title, filename }) {
    if (!element) {
      alert('Nothing to export.');
      return false;
    }

    console.log('[ReportExport] Opening print window...');
    const w = window.open('', '_blank', 'noopener,noreferrer,width=1024,height=768');
    if (!w) {
      console.error('[ReportExport] Popup blocked by browser');
      // Return false silently - let the caller handle the fallback
      return false;
    }
    console.log('[ReportExport] Print window opened successfully');

    const doc = w.document;
    const safeTitle = title || 'Report';
    const safeFilename = filename || `report_${formatDateForFilename(new Date())}`;

    // Try to set filename hint (some browsers ignore this).
    try {
      doc.title = safeFilename;
    } catch (_) {}

    const styles = `
      <link rel="stylesheet" href="dashboard.css">
      <link rel="stylesheet" href="report-page.css">
      <style>
        @page { size: A4; margin: 12mm; }
        body { background: #fff !important; }
        .no-print { display: none !important; }
        .top-header { position: static !important; }
        .report-content { padding: 0 !important; }
        .report-table-card { box-shadow: none !important; }
      </style>
    `;

    try {
      doc.open();
      console.log('[ReportExport] Writing document content...');
      doc.write(`
        <!doctype html>
        <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>${safeTitle}</title>
          ${styles}
        </head>
        <body class="reports-standalone">
          <div style="padding: 16px 0 18px; border-bottom: 1px solid rgba(148,163,184,0.25); margin-bottom: 18px;">
            <div style="font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; font-size: 18px; font-weight: 800; color: #0f172a;">
              ${safeTitle}
            </div>
            <div style="font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; font-size: 12px; color: #64748b; margin-top: 4px;">
              Generated: ${new Date().toLocaleString()}
            </div>
          </div>
          ${element.outerHTML}
          <script>
            window.addEventListener('load', () => {
              console.log('[ReportExport] Print window loaded, triggering print...');
              setTimeout(() => {
                window.print();
                // Don't auto-close, let user close manually after printing
                // window.close();
              }, 500);
            });
          </script>
        </body>
        </html>
      `);
      doc.close();
      console.log('[ReportExport] Document written and closed');
      return true;
    } catch (error) {
      console.error('[ReportExport] Error writing document:', error);
      w.close();
      return false;
    }
  }

  window.ReportExport = {
    formatDateForFilename,
    downloadCSVFromObjects,
    printElementAsPDF
  };
})();


