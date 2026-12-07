const form = document.getElementById('login-form');
const notice = document.getElementById('notice');
const password = document.getElementById('password');
const toggle = document.getElementById('toggle-password');
const submit = document.getElementById('submit-button');

function showNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle('error', isError);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed. Please try again.');
  return data;
}

toggle.addEventListener('click', () => {
  const showing = password.type === 'password';
  password.type = showing ? 'text' : 'password';
  toggle.textContent = showing ? 'HIDE' : 'SHOW';
  toggle.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
  toggle.setAttribute('aria-pressed', String(showing));
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showNotice('Signing in…');
  submit.disabled = true;
  try {
    const data = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('email').value,
        password: password.value
      })
    });
    showNotice(`Signed in as ${data.user.email}. Authentication is active.`);
    form.reset();
  } catch (error) {
    showNotice(error.message === 'Failed to fetch' ? 'Cannot reach the server. Please try again.' : error.message, true);
  } finally {
    submit.disabled = false;
  }
});

document.getElementById('forgot-link').addEventListener('click', (event) => {
  event.preventDefault();
  showNotice('Password reset is not set up yet. Please contact your administrator.');
});
document.getElementById('sso-button').addEventListener('click', () => {
  showNotice('Organization sign-in is not set up yet.');
});
document.getElementById('signup-link').addEventListener('click', (event) => {
  event.preventDefault();
  showNotice('Ask your dealership administrator to create your account.');
});

request('/api/auth/me').then(({ user }) => {
  showNotice(`You are signed in as ${user.email}.`);
}).catch(() => {});
