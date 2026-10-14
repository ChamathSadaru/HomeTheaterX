import { apiGet, apiPost } from './api.js';

export async function initMcpSettings() {
  const input = document.getElementById('mcp-public-url');
  const save = document.getElementById('mcp-save-url');
  const copy = document.getElementById('mcp-copy-url');
  const badge = document.getElementById('mcp-connection-state');
  const feedback = document.getElementById('mcp-feedback');
  if (!input || !save || !copy || !badge || !feedback) return;
  let savedUrl = '';
  const keyButton = document.getElementById('mcp-show-key');
  const keyInput = document.getElementById('mcp-pairing-key');
  if (keyButton && keyInput) keyButton.onclick = async () => {
    if (!keyInput.classList.contains('hidden')) {
      keyInput.value = '';
      keyInput.classList.add('hidden');
      keyButton.textContent = 'Show pairing key';
      return;
    }
    const data = await apiGet('/api/mcp/pairing');
    if (!data?.pairing_key) {
      feedback.textContent = data?.message || 'Start the OAuth companion on this laptop first.';
      return;
    }
    keyInput.value = data.pairing_key;
    keyInput.type = 'text';
    keyInput.classList.remove('hidden');
    keyInput.focus();
    keyInput.select();
    keyButton.textContent = 'Hide pairing key';
  };
  function apply(data) {
    savedUrl = data.public_url || '';
    input.value = savedUrl;
    copy.disabled = !savedUrl;
    badge.textContent = savedUrl ? 'URL saved · Not verified' : 'Not configured';
  }
  input.oninput = () => {
    copy.disabled = !savedUrl || input.value.trim() !== savedUrl;
    feedback.textContent = 'Save your changes before copying the connection link.';
  };
  save.onclick = async () => {
    save.disabled = true;
    copy.disabled = true;
    try {
      const data = await apiPost('/api/mcp/connection', { public_url: input.value });
      if (!data || data.status !== 'success') {
        feedback.textContent = data?.message || 'Could not save. Check your connection and try again.';
        return;
      }
      apply(data);
      feedback.textContent = savedUrl ? 'URL saved. Configure authentication in ChatGPT before connecting.' : 'Connection URL cleared.';
    } finally {
      save.disabled = false;
      copy.disabled = !savedUrl || input.value.trim() !== savedUrl;
    }
  };
  copy.onclick = async () => {
    if (!savedUrl || input.value.trim() !== savedUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(savedUrl);
      } else {
        input.focus();
        input.select();
        if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
      }
      feedback.textContent = 'Connection link copied.';
    } catch {
      input.focus();
      input.select();
      feedback.textContent = 'Copy was blocked. The URL is selected; press Ctrl+C or copy it manually.';
    }
  };
  const data = await apiGet('/api/mcp/connection');
  if (data?.status === 'success') apply(data);
  else {
    badge.textContent = 'Connection unavailable';
    feedback.textContent = 'Could not load your saved connection URL.';
  }
}
