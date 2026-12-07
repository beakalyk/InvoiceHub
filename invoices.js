const rows = document.getElementById('invoice-rows');
const dialog = document.getElementById('invoice-dialog');
const form = document.getElementById('invoice-form');
const message = document.getElementById('message');
const yearFilter = document.getElementById('year-filter');
let invoices = [];
let editingId = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = response.status === 204 ? {} : await response.json();
  if (response.status === 401) {
    window.location.replace('/');
    throw new Error('Please sign in again.');
  }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function announce(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}
function isOverdue(invoice) {
  return !invoice.settled && new Date(`${String(invoice.dueDate).slice(0, 10)}T00:00:00`) < new Date(new Date().toDateString());
}
function escapeCsvCell(value) {
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}
function dateText(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
}
function cell(row, text, className = '') {
  const td = document.createElement('td');
  td.textContent = text ?? '—';
  if (className) td.className = className;
  row.append(td);
  return td;
}
function setStats() {
  document.getElementById('stat-total').textContent = String(invoices.length);
  document.getElementById('stat-open').textContent = String(invoices.filter((invoice) => !invoice.settled).length);
  document.getElementById('stat-overdue').textContent = String(invoices.filter(isOverdue).length);
}
function updateYearOptions() {
  const selected = yearFilter.value;
  const years = [...new Set(invoices.map((invoice) => String(invoice.fiscalYear)))].sort((a, b) => b.localeCompare(a));
  yearFilter.replaceChildren(new Option('All fiscal years', 'all'));
  for (const year of years) yearFilter.add(new Option(`FY ${year}`, year));
  yearFilter.value = years.includes(selected) ? selected : 'all';
}
function render() {
  setStats();
  updateYearOptions();
  const query = document.getElementById('search').value.trim().toLowerCase();
  const status = document.getElementById('status-filter').value;
  const fiscalYear = yearFilter.value;
  const filtered = invoices.filter((invoice) => {
    const searchable = [invoice.invoiceNo, invoice.category, invoice.description, invoice.quoteRef, invoice.invoicePeriod].join(' ').toLowerCase();
    const matchesStatus = status === 'all' || (status === 'settled' ? invoice.settled : status === 'overdue' ? isOverdue(invoice) : !invoice.settled && !isOverdue(invoice));
    return searchable.includes(query) && matchesStatus && (fiscalYear === 'all' || String(invoice.fiscalYear) === fiscalYear);
  });
  rows.replaceChildren();
  if (!filtered.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 11;
    td.className = 'empty';
    const title = document.createElement('strong');
    title.textContent = invoices.length ? 'No matching invoices' : 'Your register is ready';
    const help = document.createElement('span');
    help.textContent = invoices.length ? 'Try another search or filter.' : 'Add your first invoice to get started.';
    td.append(title, help);
    tr.append(td);
    rows.append(tr);
    return;
  }
  for (const invoice of filtered) {
    const tr = document.createElement('tr');
    cell(tr, invoice.invoiceNo, 'invoice-strong');
    const detail = cell(tr, '', 'description');
    detail.title = invoice.description;
    const category = document.createElement('strong');
    category.className = 'invoice-strong';
    category.textContent = invoice.category;
    const description = document.createElement('div');
    description.className = 'description';
    description.textContent = invoice.description;
    detail.append(category, description);
    cell(tr, invoice.quoteRef || '—');
    cell(tr, invoice.invoicePeriod);
    cell(tr, String(invoice.quantity));
    let money = invoice.amount;
    try { money = new Intl.NumberFormat(undefined, { style: 'currency', currency: invoice.currency }).format(Number(invoice.amount)); }
    catch { money = `${invoice.amount} ${invoice.currency}`; }
    cell(tr, money, 'amount');
    cell(tr, `FY ${invoice.fiscalYear} · ${invoice.quarter}`);
    cell(tr, dateText(invoice.invoiceDate));
    cell(tr, dateText(invoice.dueDate));
    const stateCell = cell(tr, '');
    const badge = document.createElement('span');
    const overdue = isOverdue(invoice);
    badge.className = `badge ${invoice.settled ? 'settled' : overdue ? 'overdue' : 'open'}`;
    badge.textContent = invoice.settled ? 'Settled' : overdue ? 'Overdue' : 'Open';
    stateCell.append(badge);
    const actionCell = cell(tr, '');
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'small-btn'; edit.textContent = 'Edit';
    edit.addEventListener('click', () => openEditor(invoice));
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'small-btn delete'; remove.textContent = 'Delete';
    remove.addEventListener('click', () => deleteInvoice(invoice));
    actions.append(edit, remove);
    actionCell.append(actions);
    rows.append(tr);
  }
}
function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function openEditor(invoice = null) {
  editingId = invoice ? invoice.id : null;
  form.reset();
  document.getElementById('dialog-title').textContent = invoice ? 'Edit invoice' : 'Add an invoice';
  document.getElementById('save-invoice').textContent = invoice ? 'Save changes' : 'Save invoice';
  const today = todayISO();
  const date = new Date(`${today}T00:00:00`);
  document.getElementById('period').value = today.slice(0, 7);
  document.getElementById('fiscal-year').value = String(date.getFullYear());
  document.getElementById('invoice-date').value = today;
  document.getElementById('due-date').value = today;
  if (invoice) {
    const fields = { 'invoice-no': 'invoiceNo', category: 'category', description: 'description', quantity: 'quantity', 'quote-ref': 'quoteRef', period: 'invoicePeriod', amount: 'amount', currency: 'currency', 'fiscal-year': 'fiscalYear', quarter: 'quarter', 'invoice-date': 'invoiceDate', 'due-date': 'dueDate' };
    for (const [id, key] of Object.entries(fields)) document.getElementById(id).value = String(invoice[key] ?? '').slice(0, key === 'invoiceDate' || key === 'dueDate' ? 10 : undefined);
    document.getElementById('settled').checked = invoice.settled;
  }
  dialog.showModal();
}
function formPayload() {
  const data = new FormData(form);
  return {
    invoiceNo: data.get('invoiceNo'), category: data.get('category'), description: data.get('description'),
    quantity: data.get('quantity'), quoteRef: data.get('quoteRef'), invoicePeriod: data.get('invoicePeriod'),
    amount: data.get('amount'), currency: data.get('currency'), fiscalYear: data.get('fiscalYear'),
    quarter: data.get('quarter'), invoiceDate: data.get('invoiceDate'), dueDate: data.get('dueDate'),
    settled: document.getElementById('settled').checked
  };
}
async function loadInvoices() {
  const data = await api('/api/invoices');
  invoices = data.invoices;
  render();
}
async function deleteInvoice(invoice) {
  if (!window.confirm(`Delete invoice ${invoice.invoiceNo}? This cannot be undone.`)) return;
  try {
    await api(`/api/invoices/${encodeURIComponent(invoice.id)}`, { method: 'DELETE' });
    announce(`Invoice ${invoice.invoiceNo} deleted.`);
    await loadInvoices();
  } catch (error) { announce(error.message, true); }
}

document.getElementById('add-invoice').addEventListener('click', () => openEditor());
document.getElementById('close-dialog').addEventListener('click', () => dialog.close());
document.getElementById('cancel-dialog').addEventListener('click', () => dialog.close());
document.getElementById('search').addEventListener('input', render);
document.getElementById('status-filter').addEventListener('change', render);
yearFilter.addEventListener('change', render);
document.getElementById('logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); }
  finally { window.location.replace('/'); }
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('save-invoice');
  button.disabled = true;
  try {
    const url = editingId ? `/api/invoices/${encodeURIComponent(editingId)}` : '/api/invoices';
    await api(url, { method: editingId ? 'PUT' : 'POST', body: JSON.stringify(formPayload()) });
    dialog.close();
    announce(editingId ? 'Invoice updated.' : 'Invoice added.');
    await loadInvoices();
  } catch (error) { announce(error.message, true); }
  finally { button.disabled = false; }
});

document.getElementById('invoice-date').addEventListener('change', (event) => {
  const due = document.getElementById('due-date');
  due.min = event.target.value;
  if (due.value && due.value < event.target.value) due.value = event.target.value;
});

(async () => {
  try {
    const { user } = await api('/api/auth/me');
    document.getElementById('user-email').textContent = user.email;
    await loadInvoices();
  } catch (error) {
    if (error.message !== 'Please sign in again.') announce(error.message, true);
  }
})();
