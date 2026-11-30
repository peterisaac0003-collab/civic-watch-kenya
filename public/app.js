document.addEventListener('change', (event) => {
  const input = event.target.closest('[data-upload-input]');
  if (!input) return;
  const output = document.querySelector('[data-file-list]');
  if (!output) return;
  const files = Array.from(input.files || []);
  output.textContent = files.length
    ? files.map((file) => `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`).join(' / ')
    : 'No files selected.';
});
