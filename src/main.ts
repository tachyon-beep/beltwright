const root = document.querySelector<HTMLElement>('#app');

if (!root) {
  throw new Error('Missing #app mount point');
}

root.textContent = 'Beltwright is loading…';
