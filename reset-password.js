const form = document.getElementById('reset-form');
const notice = document.getElementById('notice');
const button = document.getElementById('submit');
const token = new URLSearchParams(window.location.search).get('token') || '';
function report(message, error = false) { notice.textContent = message; notice.classList.toggle('error', error); }
if (!/^[a-f0-9]{64}$/.test(token)) {
  report('This reset link is missing or invalid. Request a fresh reset link from the sign-in page.', true);
  button.disabled = true;
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = document.getElementById('password').value;
  if (password !== document.getElementById('confirm-password').value) return report('The passwords do not match.', true);
  if (password.length < 12 || password.length > 128) return report('Password must be between 12 and 128 characters.', true);
  button.disabled = true;
  report('Updating password…');
  try {
    const response = await fetch('/api/auth/reset-password', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not reset password.');
    form.hidden = true;
    document.getElementById('intro').textContent = 'Your password has been updated. You can sign in using your new password.';
    report(data.message);
  } catch (error) { report(error.message === 'Failed to fetch' ? 'Cannot reach the server. Please try again.' : error.message, true); button.disabled = false; }
});
