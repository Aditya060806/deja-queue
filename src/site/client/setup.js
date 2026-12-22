const setup = document.querySelector('[data-setup]');

if (setup) {
  const panels = [...setup.querySelectorAll('[data-setup-panel]')];
  const steps = [...setup.querySelectorAll('[data-setup-select]')];
  const back = setup.querySelector('[data-setup-back]');
  const next = setup.querySelector('[data-setup-next]');
  const progress = setup.querySelector('[data-setup-progress]');
  const progressText = setup.querySelector('[data-setup-progress-text]');
  const announcement = setup.querySelector('[data-setup-announcement]');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = 0;

  function showStep(index, focus = true) {
    if (index < 0 || index >= panels.length) return;
    const direction = index >= current ? 1 : -1;
    current = index;
    for (let i = 0; i < panels.length; i++) {
      panels[i].hidden = i !== index;
      if (i === index) steps[i].setAttribute('aria-current', 'step');
      else steps[i].removeAttribute('aria-current');
      steps[i].classList.toggle('setup-completed', i < index);
    }
    back.disabled = index === 0;
    next.textContent = index === panels.length - 1 ? 'Start again' : 'Continue';
    progress.value = index + 1;
    progressText.textContent = `${index + 1} of ${panels.length} steps`;
    const heading = panels[index].querySelector('h3');
    if (focus) {
      announcement.textContent = `Step ${index + 1}: ${heading.textContent}`;
      heading.focus({ preventScroll: true });
      const rect = heading.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > innerHeight) {
        heading.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      }
      if (!reduceMotion) panels[index].animate([
        { opacity: 0, transform: `translateX(${direction * 12}px)` },
        { opacity: 1, transform: 'translateX(0)' }
      ], { duration: 280, easing: 'cubic-bezier(.2,.65,.3,1)' });
    }
  }

  for (const button of steps) {
    button.addEventListener('click', () => showStep(Number(button.dataset.setupSelect)));
  }
  back.addEventListener('click', () => showStep(current - 1));
  next.addEventListener('click', () => showStep((current + 1) % panels.length));

  for (const button of setup.querySelectorAll('[data-setup-choice]')) {
    button.addEventListener('click', () => {
      const panel = button.closest('[data-setup-panel]');
      const command = panel.querySelector('[data-setup-command]');
      command.textContent = button.dataset.setupChoice;
      for (const choice of panel.querySelectorAll('[data-setup-choice]')) choice.setAttribute('aria-pressed', String(choice === button));
    });
  }

  for (const button of setup.querySelectorAll('[data-setup-copy]')) {
    button.addEventListener('click', async () => {
      const command = button.closest('.setup-terminal').querySelector('[data-setup-command]');
      try {
        await navigator.clipboard.writeText(command.textContent);
        button.textContent = 'Copied';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(command);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = 'Selected — press Ctrl/Cmd+C';
      }
      setTimeout(() => { button.textContent = 'Copy command'; }, 1800);
    });
  }
  showStep(0, false);
}
