function initCopy() {
  const buttons = document.querySelectorAll('button[data-copy]');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const text = button.dataset.copy || '';
      if (!globalThis.navigator.clipboard || typeof globalThis.navigator.clipboard.writeText !== 'function') {
        fallbackCopy(button);
        return;
      }
      globalThis.navigator.clipboard.writeText(text).then(() => {
        showCopied(button);
      }).catch(() => {
        fallbackCopy(button);
      });
    });
  }
}

function showCopied(button) {
  const original = button.textContent;
  button.textContent = 'Copied';
  setTimeout(() => {
    button.textContent = original;
  }, 2000);
}

function fallbackCopy(button) {
  const code = button.previousElementSibling;
  if (code && code.tagName === 'CODE') {
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = globalThis.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    button.textContent = 'Press Ctrl+C';
  }
}

function initFilters() {
  const filters = document.querySelectorAll('[data-filter]');
  for (const filter of filters) {
    setupFilterElement(filter);
  }
}

function setupFilterElement(filter) {
  const listId = filter.dataset.filter;
  const rows = document.querySelectorAll('#' + listId + ' [data-row]');
  const searchInput = filter.querySelector('[data-filter-key="search"]');
  const selects = filter.querySelectorAll('select[data-filter-key]');

  const update = () => {
    const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
    const criteria = [];
    for (const select of selects) {
      criteria.push({
        key: select.dataset.filterKey,
        value: select.value
      });
    }

    let showing = 0;
    for (const row of rows) {
      const searchContent = row.dataset.search || '';
      const searchMatch = !query || searchContent.includes(query);
      let filterMatch = true;
      for (const criterion of criteria) {
        if (criterion.value) {
          const rowValue = row.dataset[criterion.key] || '';
          const words = rowValue.split(' ');
          if (!words.includes(criterion.value)) {
            filterMatch = false;
            break;
          }
        }
      }

      if (searchMatch && filterMatch) {
        row.hidden = false;
        showing++;
      } else {
        row.hidden = true;
      }
    }

    const count = document.querySelector('[data-filter-count="' + listId + '"]');
    if (count) {
      count.textContent = 'Showing ' + showing + ' of ' + rows.length;
    }
    const empty = document.querySelector('[data-filter-empty="' + listId + '"]');
    if (empty) {
      empty.hidden = showing > 0;
    }
  };

  filter.addEventListener('input', update);
  filter.addEventListener('change', update);
  update();
}

function initTabs() {
  const containers = document.querySelectorAll('[data-tabs]');
  for (const container of containers) {
    setupTabContainer(container);
  }
}

function setupTabContainer(container) {
  const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
  const hasHash = container.hasAttribute('data-tabs-hash');

  const selectTab = (tab, focus) => {
    for (const t of tabs) {
      const isSelected = t === tab;
      t.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      t.tabIndex = isSelected ? 0 : -1;
      const panelId = t.getAttribute('aria-controls');
      const panel = panelId ? document.getElementById(panelId) : null;
      if (panel) {
        panel.hidden = !isSelected;
      }
    }
    if (hasHash && tab.dataset.key) {
      globalThis.history.replaceState(null, '', '#' + tab.dataset.key);
    }
    if (focus) {
      tab.focus();
    }
  };

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      selectTab(tab, true);
    });
    tab.addEventListener('keydown', (event) => {
      const key = event.key;
      let index = tabs.indexOf(tab);
      if (key === 'ArrowRight' || key === 'ArrowDown') {
        index = (index + 1) % tabs.length;
      } else if (key === 'ArrowLeft' || key === 'ArrowUp') {
        index = (index - 1 + tabs.length) % tabs.length;
      } else if (key === 'Home') {
        index = 0;
      } else if (key === 'End') {
        index = tabs.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      selectTab(tabs[index], true);
    });
  }

  const hashKey = globalThis.location.hash ? globalThis.location.hash.substring(1) : '';
  let initialTab = null;
  if (hasHash && hashKey) {
    for (const t of tabs) {
      if (t.dataset.key === hashKey) {
        initialTab = t;
        break;
      }
    }
  }
  if (!initialTab) {
    for (const t of tabs) {
      if (t.getAttribute('aria-selected') === 'true') {
        initialTab = t;
        break;
      }
    }
  }
  if (!initialTab && tabs.length > 0) {
    initialTab = tabs[0];
  }
  if (initialTab) {
    selectTab(initialTab, false);
  }
}

function initSwitches() {
  const switches = document.querySelectorAll('select[data-switch]');
  for (const select of switches) {
    setupSwitch(select);
  }
}

function setupSwitch(select) {
  const update = () => {
    const value = select.value;
    const panels = document.querySelectorAll('[data-switch-panel]');
    for (const panel of panels) {
      panel.hidden = panel.dataset.switchPanel !== value;
    }
    globalThis.history.replaceState(null, '', '#' + value);
  };

  const hashKey = globalThis.location.hash ? globalThis.location.hash.substring(1) : '';
  if (hashKey) {
    const option = select.querySelector('option[value="' + hashKey + '"]');
    if (option) {
      select.value = hashKey;
    }
  }
  update();
  select.addEventListener('change', update);
}

function initWrap() {
  const buttons = document.querySelectorAll('button[data-wrap-target]');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const targetId = button.dataset.wrapTarget;
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        const isWrapped = target.classList.toggle('wrap');
        button.setAttribute('aria-pressed', isWrapped ? 'true' : 'false');
      }
    });
  }
}

initCopy();
initFilters();
initTabs();
initSwitches();
initWrap();

// A focused link in a table that scrolls sideways is brought fully into view, not left half under its edge.
document.addEventListener('focusin', (event) => {
  const target = event.target;
  if (target instanceof Element && target !== target.closest('.table-wrap') && target.closest('.table-wrap')) {
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
});