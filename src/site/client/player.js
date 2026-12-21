const player = document.querySelector('[data-player]');
if (player) {
  const steps = player.querySelectorAll('[data-step]');
  const railButtons = player.querySelectorAll('[data-player-goto]');
  const status = player.querySelector('[data-player-status]');
  const prevBtn = player.querySelector('[data-player-prev]');
  const nextBtn = player.querySelector('[data-player-next]');
  const playBtn = player.querySelector('[data-player-play]');

  let current = 1;
  let playing = false;
  let timer = null;

  // The address follows the reader's moves, not the page load.
  function show(n, updateHash = true) {
    if (n < 1 || n > steps.length) return;
    current = n;

    for (const [i, step] of steps.entries()) {
      step.hidden = (i + 1 !== n);
      railButtons[i].removeAttribute('aria-current');
      if (i + 1 <= n) railButtons[i].classList.add('seen');
      else railButtons[i].classList.remove('seen');
    }
    railButtons[n - 1].setAttribute('aria-current', 'step');

    const title = steps[n - 1].querySelector('h2').textContent.replace(/^\d+\. /, '');
    status.textContent = 'Step ' + n + ' of ' + steps.length + ': ' + title;

    prevBtn.disabled = (n === 1);
    nextBtn.disabled = (n === steps.length);

    if (updateHash) globalThis.history.replaceState(null, '', '#step-' + n);
  }

  function play() {
    playing = true;
    playBtn.textContent = 'Pause';
    playBtn.setAttribute('aria-pressed', 'true');
    timer = setInterval(() => {
      if (current < steps.length) {
        show(current + 1);
      } else {
        stop();
      }
    }, 4000);
  }

  function stop() {
    playing = false;
    playBtn.textContent = 'Play';
    playBtn.setAttribute('aria-pressed', 'false');
    clearInterval(timer);
  }

  function onKey(event) {
    if (event.target.tagName === 'A') return;
    if (event.key === 'ArrowRight' && current < steps.length) {
      event.preventDefault();
      show(current + 1);
    } else if (event.key === 'ArrowLeft' && current > 1) {
      event.preventDefault();
      show(current - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      show(1);
    } else if (event.key === 'End') {
      event.preventDefault();
      show(steps.length);
    }
  }

  function initPlayer(p) {
    prevBtn.addEventListener('click', () => {
      stop();
      show(current - 1);
    });

    nextBtn.addEventListener('click', () => {
      stop();
      show(current + 1);
    });

    playBtn.addEventListener('click', () => {
      if (playing) stop();
      else play();
    });

    for (const btn of railButtons) {
      btn.addEventListener('click', () => {
        stop();
        show(Number.parseInt(btn.dataset.playerGoto, 10));
      });
    }

    p.addEventListener('keydown', onKey);

    // Start on the step the address names, else on the first one.
    const hashMatch = /^#step-(\d+)$/.exec(globalThis.location.hash);
    show(hashMatch ? Number.parseInt(hashMatch[1], 10) : 1, false);
  }

  initPlayer(player);
}
