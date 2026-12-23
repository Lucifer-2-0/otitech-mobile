import { authApi } from '../../js/api.js';

const status = document.querySelector('#verifyStatus');
const resendForm = document.querySelector('#resendVerificationForm');
const token = new URLSearchParams(window.location.hash.slice(1)).get('token');

if (token) {
    window.history.replaceState({}, document.title, window.location.pathname);
    try {
        const result = await authApi.verifyEmail(token);
        status.textContent = result.message || 'Email verified. You can now sign in.';
        const signInLink = document.createElement('a');
        signInLink.href = 'index.html';
        signInLink.textContent = ' Go to seller sign in';
        status.append(signInLink);
        const staffLink = document.createElement('a');
        staffLink.href = '../admin/index.html';
        staffLink.textContent = ' or staff sign in';
        status.append(staffLink);
    } catch (error) {
        status.textContent = error.message || 'This verification link is invalid or expired.';
        resendForm.hidden = false;
    }
} else {
    status.textContent = 'Use the link in your verification email, or request another link below.';
    resendForm.hidden = false;
}

resendForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!resendForm.reportValidity()) return;
    const button = resendForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const data = new FormData(resendForm);
        const result = await authApi.resendVerification(data.get('email').toString().trim());
        status.textContent = result.message || 'If the account needs verification, a new link has been sent.';
    } catch (error) {
        status.textContent = error.message || 'Could not send a new link. Try again later.';
    } finally {
        button.disabled = false;
    }
});
