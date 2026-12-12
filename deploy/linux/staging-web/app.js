// Browser-only staging behavior. Use the rendered Mini App DOM, never credentials.
const labels = {}; // Example: { "Говорить": "Начать" }
function refreshLabels() {
  for (const button of document.querySelectorAll('button, [role="button"]')) {
    for (const node of button.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = node.textContent.trim();
      if (Object.hasOwn(labels, text)) node.textContent = labels[text];
    }
  }
}
refreshLabels();
new MutationObserver(refreshLabels).observe(document.body, { childList:true, subtree:true });
