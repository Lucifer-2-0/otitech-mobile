import { enquiriesApi } from './api.js';
import { buildWhatsAppUrl, initContact } from './contact.js';

const useImageFallback = (image) => {
    const fallback = image.dataset.imageFallback;
    if (!fallback || image.dataset.fallbackApplied) return;
    image.dataset.fallbackApplied = 'true';
    image.src = fallback;
};

document.querySelectorAll('img[data-image-fallback]').forEach((image) => {
    image.addEventListener('error', () => useImageFallback(image), { once: true });
    if (image.complete && image.naturalWidth === 0) useImageFallback(image);
});

const form = document.querySelector('#architect-request-form');

if (form) {
    const status = document.querySelector('#architect-form-status');
    const submitButton = form.querySelector('[type="submit"]');
    const fallbackLink = form.querySelector('[data-whatsapp-fallback]');

    initContact();

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;

        const fields = new FormData(form);
        const name = String(fields.get('name') || '').trim();
        const phone = String(fields.get('phone') || '').trim();
        const email = String(fields.get('email') || '').trim();
        const location = String(fields.get('location') || '').trim();
        const projectType = String(fields.get('project_type') || '').trim();
        const siteStage = String(fields.get('site_stage') || '').trim();
        const designSupport = String(fields.get('design_support') || '').trim();
        const timeline = String(fields.get('timeline') || '').trim();
        const brief = String(fields.get('brief') || '').trim();
        const message = [
            'Architectural services request',
            'Project type: ' + projectType,
            'Project location: ' + location,
            'Project stage: ' + siteStage,
            'Design support: ' + designSupport,
            timeline ? 'Preferred start: ' + timeline : '',
            '',
            'Project brief:',
            brief
        ].filter(Boolean).join('\n');

        const enquiry = { name, phone, email, service: 'building_design', message };
        const whatsappMessage = [
            'Hello OTI-TECH,',
            '',
            'I would like to request architectural design support.',
            'Name: ' + name,
            'Phone: ' + phone,
            email ? 'Email: ' + email : '',
            '',
            message
        ].filter(Boolean).join('\n');

        if (submitButton) submitButton.disabled = true;
        if (status) status.textContent = 'Sending your project brief...';
        if (fallbackLink) fallbackLink.hidden = true;

        try {
            await enquiriesApi.create(enquiry);
            if (status) status.textContent = 'Your project brief was sent to OTI-TECH. We will follow up using the contact details you shared.';
        } catch {
            if (status) status.textContent = 'We could not save the request just now. You can send the same project details to our team on WhatsApp.';
            if (fallbackLink) {
                fallbackLink.href = buildWhatsAppUrl(whatsappMessage);
                fallbackLink.hidden = false;
            }
        } finally {
            if (submitButton) submitButton.disabled = false;
        }
    });
}
