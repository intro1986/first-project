const form = document.querySelector('.application');
const fields = form.querySelector('fieldset');
const nameInput = form.elements.namedItem('name');
const nameError = document.querySelector('#name-error');
const status = form.querySelector('[role="status"]');

nameInput.addEventListener('input', () => {
  if (nameInput.value.trim()) {
    nameInput.removeAttribute('aria-invalid');
    nameError.hidden = true;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (fields.disabled) return;

  status.removeAttribute('data-error');
  status.textContent = '';
  if (!nameInput.value.trim()) {
    nameInput.setAttribute('aria-invalid', 'true');
    nameError.hidden = false;
    nameInput.focus();
    return;
  }

  const application = Object.fromEntries(new FormData(form));
  fields.disabled = true;
  status.textContent = 'Отправляем заявку…';

  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(application),
    });
    if (!response.ok || (await response.json())?.ok !== true) {
      throw new Error('Application was not confirmed');
    }
    form.reset();
    status.textContent = 'Заявка отправлена';
  } catch {
    status.setAttribute('data-error', '');
    status.textContent = 'Не удалось отправить заявку. Попробуйте ещё раз.';
  } finally {
    fields.disabled = false;
  }
});
