const usersBody = document.getElementById('users');
const createMessage = document.getElementById('create-message');
function show(message, error = false) { createMessage.textContent = message; createMessage.classList.toggle('error', error); }
async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const data = response.status === 204 ? {} : await response.json();
  if (response.status === 401) { window.location.replace('/'); throw new Error('Please sign in again.'); }
  if (response.status === 403) { window.location.replace('/invoices.html'); throw new Error('Administrator access required.'); }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date); }
async function loadUsers() {
  const { users } = await api('/api/admin/users');
  usersBody.replaceChildren();
  if (!users.length) { const row = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 2; td.className = 'loading'; td.textContent = 'No users yet.'; row.append(td); usersBody.append(row); return; }
  for (const user of users) { const row = document.createElement('tr'); const email = document.createElement('td'); email.textContent = user.email; const date = document.createElement('td'); date.textContent = formatDate(user.createdAt); row.append(email, date); usersBody.append(row); }
}
document.getElementById('create-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = document.getElementById('create-button'); button.disabled = true;
  try {
    const result = await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ email: document.getElementById('email').value, password: document.getElementById('password').value }) });
    show(`Account created for ${result.user.email}. Share the initial password securely.`);
    event.currentTarget.reset();
    await loadUsers();
  } catch (error) { show(error.message, true); }
  finally { button.disabled = false; }
});
(async () => { try { await api('/api/admin/status'); await loadUsers(); } catch (error) { if (!['Please sign in again.', 'Administrator access required.'].includes(error.message)) show(error.message, true); } })();
