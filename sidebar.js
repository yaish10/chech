/**
 * Shared dashboard sidebar for all pages.
 * - Ensures every page uses the same sidebar markup as `dashboard.html`
 * - Auto-highlights the active page
 * - Marks "Reports" as active for report-detail pages
 * - On report print pages, hides sidebar when printing
 */
(() => {
  const SIDEBAR_INNER_HTML = `
    <div class="sidebar-header">
      <div class="logo-container">
        <img src="logo.png" alt="Trinkets Isle" class="logo-img">
        <div class="logo-text">
          <span class="logo-title">Trinkets Isle</span>
          <span class="logo-subtitle">Admin Portal</span>
        </div>
      </div>
    </div>

    <nav class="sidebar-nav">
      <a href="dashboard.html" class="nav-item" data-nav="dashboard.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
          <polyline points="9 22 9 12 15 12 15 22"></polyline>
        </svg>
        <span class="nav-label">Dashboard</span>
      </a>

      <a href="analytics.html" class="nav-item" data-nav="analytics.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="20" x2="18" y2="10"></line>
          <line x1="12" y1="20" x2="12" y2="4"></line>
          <line x1="6" y1="20" x2="6" y2="14"></line>
        </svg>
        <span class="nav-label">Analytics</span>
      </a>

      <a href="reports.html" class="nav-item" data-nav="reports.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 3h6v4H9z"></path>
          <path d="M7 7h10v14H7z"></path>
          <path d="M9 11h6M9 15h6M9 19h6"></path>
        </svg>
        <span class="nav-label">Reports</span>
      </a>

      <a href="expense-invoices.html" class="nav-item" data-nav="expense-invoices.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
        </svg>
        <span class="nav-label">Expense Invoices</span>
      </a>

      <a href="bill-history.html" class="nav-item" data-nav="bill-history.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
        </svg>
        <span class="nav-label">Bill History</span>
      </a>

      <a href="expenses.html" class="nav-item" data-nav="expenses.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="1" x2="12" y2="23"></line>
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
        </svg>
        <span class="nav-label">Expenses</span>
      </a>

      <a href="inventory.html" class="nav-item" data-nav="inventory.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
          <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"></path>
          <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"></path>
        </svg>
        <span class="nav-label">Inventory</span>
      </a>

      <a href="request-approvals.html" class="nav-item" data-nav="request-approvals.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 11l3 3L22 4"></path>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
        <span class="nav-label">Request Approvals</span>
      </a>

      <a href="purchase-order.html" class="nav-item" data-nav="purchase-order.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="9" cy="21" r="1"></circle>
          <circle cx="20" cy="21" r="1"></circle>
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
          <path d="M8 13v7M16 13v7"></path>
        </svg>
        <span class="nav-label">Purchase Orders</span>
      </a>

      <a href="top-products.html" class="nav-item" data-nav="top-products.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
          <path d="M2 17l10 5 10-5"></path>
          <path d="M2 12l10 5 10-5"></path>
        </svg>
        <span class="nav-label">Top Products</span>
      </a>

      <a href="checkins.html" class="nav-item" data-nav="checkins.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
          <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"></path>
        </svg>
        <span class="nav-label">Check-Ins</span>
      </a>

      <a href="registers-all.html" class="nav-item" data-nav="registers-all.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2"></rect>
          <path d="M7 8h10"></path>
          <path d="M7 12h10"></path>
          <path d="M7 16h10"></path>
        </svg>
        <span class="nav-label">Registers</span>
      </a>

      <a href="register-receipts.html" class="nav-item" data-nav="register-receipts.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <span class="nav-label">Register Receipts</span>
      </a>

      <a href="payroll.html" class="nav-item" data-nav="payroll.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
        <span class="nav-label">Payroll</span>
      </a>

      <a href="staff.html" class="nav-item" data-nav="staff.html">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
        </svg>
        <span class="nav-label">Staff</span>
      </a>

      <a href="#" class="nav-item" data-nav="settings">
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"></circle>
          <path d="M12 1v6m0 6v6M5.64 5.64l4.24 4.24m4.24 4.24l4.24 4.24M1 12h6m6 0h6M5.64 18.36l4.24-4.24m4.24-4.24l4.24-4.24"></path>
        </svg>
        <span class="nav-label">Settings</span>
      </a>
    </nav>
  `;

  const REPORT_LIKE_PAGES = new Set([
    "sales.html",
    "registers.html",
    "inventory-activities.html",
    "expense-invoices.html",
  ]);

  function getCurrentFile() {
    const raw = window.location.pathname.split("/").pop();
    return raw && raw.trim() ? raw : "dashboard.html";
  }

  function computeActiveHref(filename) {
    if (filename.startsWith("report-")) return "reports.html";
    if (REPORT_LIKE_PAGES.has(filename)) return "reports.html";
    return filename;
  }

  function ensureSidebarElement() {
    let sidebar = document.querySelector("aside.sidebar");
    if (!sidebar) {
      sidebar = document.createElement("aside");
      sidebar.className = "sidebar";
      document.body.insertAdjacentElement("afterbegin", sidebar);
    }
    return sidebar;
  }

  function renderSidebar() {
    const sidebar = ensureSidebarElement();
    sidebar.innerHTML = SIDEBAR_INNER_HTML;

    const isReportStandalone = document.body.classList.contains("reports-standalone");
    if (isReportStandalone) {
      document.body.classList.add("with-sidebar");
      sidebar.classList.add("no-print");
    }
  }

  function setActiveNav() {
    const filename = getCurrentFile();
    const activeHref = computeActiveHref(filename);

    const links = Array.from(document.querySelectorAll("aside.sidebar .sidebar-nav a.nav-item"));
    for (const link of links) link.classList.remove("active");

    const activeLink = links.find((a) => (a.getAttribute("href") || "").trim() === activeHref);
    if (activeLink) activeLink.classList.add("active");
  }

  document.addEventListener("DOMContentLoaded", () => {
    try {
      renderSidebar();
      setActiveNav();
    } catch (e) {
      // Fail-safe: never block page rendering due to sidebar
      console.error("sidebar.js failed:", e);
    }
  });
})();


