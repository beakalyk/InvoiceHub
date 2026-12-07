const rows = document.getElementById('invoice-rows');
const dialog = document.getElementById('invoice-dialog');
const form = document.getElementById('invoice-form');
const message = document.getElementById('message');
const yearFilter = document.getElementById('year-filter');
let invoices = [];
let editingId = null;
async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const data = response.status === 204 ? {} : await response.json();
  if (response.status === 401) { window.location.replace('/'); throw new Error('Please sign in again.'); }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function announce(text, error = false) { message.textContent = text; message.classList.toggle('error', error); }
function day(value) { return String(value || '').slice(0, 10); }
function formatDate(value) { const d = new Date(`${day(value)}T00:00:00`); return Number.isNaN(d.valueOf()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d); }
function createCell(row, value, className = '') { const td = document.createElement('td'); td.textContent = value == null || value === '' ? '—' : String(value); if (className) td.className = className; row.append(td); return td; }
function render() {
  document.getElementById('stat-total').textContent = String(invoices.length);
  document.getElementById('stat-open').textContent = String(invoices.filter((item) => ['draft', 'sent'].includes(item.status)).length);
  document.getElementById('stat-overdue').textContent = String(invoices.filter((item) => item.status === 'overdue').length);
  const oldYear = yearFilter.value;
  const years = [...new Set(invoices.map((item) => item.fiscal_year).filter((year) => year != null).map(String))].sort((a, b) => b.localeCompare(a));
  yearFilter.replaceChildren(new Option('All fiscal years', 'all'));
  for (const year of years) yearFilter.add(new Option(`FY ${year}`, year));
  yearFilter.value = years.includes(oldYear) ? oldYear : 'all';
  const query = document.getElementById('search').value.trim().toLowerCase();
  const status = document.getElementById('status-filter').value;
  const year = yearFilter.value;
  const filtered = invoices.filter((item) => `${item.invoice_number} ${item.customer_id} ${item.customer_name} ${item.notes || ''}`.toLowerCase().includes(query)
    && (status === 'all' || item.status === status) && (year === 'all' || String(item.fiscal_year) === year));
  rows.replaceChildren();
  if (!filtered.length) { const tr = document.createElement('tr'); const td = createCell(tr, ''); td.colSpan = 9; td.className = 'empty'; td.textContent = invoices.length ? 'No matching invoices.' : 'Your register is ready. Add your first invoice.'; rows.append(tr); return; }
  for (const item of filtered) {
    const tr = document.createElement('tr');
    createCell(tr, item.invoice_number, 'strong');
    const customer = createCell(tr, ''); const name = document.createElement('strong'); name.textContent = item.customer_name; const id = document.createElement('div'); id.className = 'muted'; id.textContent = item.customer_id; customer.append(name, id);
    createCell(tr, formatDate(item.invoice_date)); createCell(tr, formatDate(item.due_date));
    createCell(tr, `${formatDate(item.invoice_period_start)} – ${formatDate(item.invoice_period_end)}`);
    createCell(tr, item.fiscal_year == null ? '—' : `FY ${item.fiscal_year}${item.quarter == null ? '' : ` · Q${item.quarter}`}`);
    createCell(tr, new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(item.total_amount)), 'strong');
    const statusCell = createCell(tr, ''); const badge = document.createElement('span'); badge.className = `badge ${item.status}`; badge.textContent = item.status; statusCell.append(badge);
    const actions = createCell(tr, ''); actions.className = 'actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'small'; edit.textContent = 'Edit'; edit.addEventListener('click', () => openEditor(item));
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'small delete'; remove.textContent = 'Delete'; remove.addEventListener('click', () => deleteInvoice(item));
    actions.append(edit, remove); rows.append(tr);
  }
}
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function openEditor(item = null) {
  editingId = item?.id ?? null; form.reset();
  document.getElementById('dialog-title').textContent = item ? 'Edit invoice' : 'Add invoice';
  document.getElementById('save-invoice').textContent = item ? 'Save changes' : 'Save invoice';
  const date = today();
  for (const id of ['invoice-date', 'due-date', 'period-start', 'period-end']) document.getElementById(id).value = date;
  if (item) {
    for (const key of ['invoice_number','customer_id','customer_name','invoice_date','due_date','invoice_period_start','invoice_period_end','fiscal_year','quarter','status','total_amount','quote_id','notes','url']) {
      const input = form.elements.namedItem(key); input.value = item[key] == null ? '' : key.includes('date') ? day(item[key]) : String(item[key]);
    }
  }
  dialog.showModal();
}
function payload() {
  const data = new FormData(form); const out = Object.fromEntries(data.entries());
  for (const key of ['fiscal_year', 'quarter', 'quote_id']) out[key] = out[key] === '' ? null : Number(out[key]);
  out.notes = out.notes || null; out.url = out.url || null;
  return out;
}
async function loadInvoices() { const data = await api('/api/invoices'); invoices = data.invoices; render(); }
async function deleteInvoice(item) {
  if (!confirm(`Delete invoice ${item.invoice_number}? This cannot be undone.`)) return;
  try { await api(`/api/invoices/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); announce('Invoice deleted.'); await loadInvoices(); }
  catch (error) { announce(error.message, true); }
}
document.getElementById('add-invoice').addEventListener('click', () => openEditor());
document.getElementById('close-dialog').addEventListener('click', () => dialog.close());
document.getElementById('cancel-dialog').addEventListener('click', () => dialog.close());
document.getElementById('search').addEventListener('input', render);
document.getElementById('status-filter').addEventListener('change', render);
yearFilter.addEventListener('change', render);
document.getElementById('logout').addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST' }); } finally { window.location.replace('/'); } });
form.addEventListener('submit', async (event) => {
  event.preventDefault(); const button = document.getElementById('save-invoice'); button.disabled = true;
  try { await api(editingId ? `/api/invoices/${encodeURIComponent(editingId)}` : '/api/invoices', { method: editingId ? 'PUT' : 'POST', body: JSON.stringify(payload()) }); dialog.close(); announce(editingId ? 'Invoice updated.' : 'Invoice added.'); await loadInvoices(); }
  catch (error) { announce(error.message, true); } finally { button.disabled = false; }
});
document.getElementById('due-date').addEventListener('change', (event) => { const date = document.getElementById('invoice-date'); if (date.value && event.target.value < date.value) event.target.setCustomValidity('Due date cannot be earlier than invoice date.'); else event.target.setCustomValidity(''); });
document.getElementById('period-end').addEventListener('change', (event) => { const start = document.getElementById('period-start'); if (start.value && event.target.value < start.value) event.target.setCustomValidity('Period end cannot precede period start.'); else event.target.setCustomValidity(''); });
(async () => {
  try { const { user } = await api('/api/auth/me'); document.getElementById('user-email').textContent = user.email; if (user.isAdmin) document.getElementById('users-link').hidden = false; await loadInvoices(); }
  catch (error) { if (error.message !== 'Please sign in again.') announce(error.message, true); }
})();
