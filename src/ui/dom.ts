/** Escape text for both HTML content and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

/** Write text only when it changed; stable live regions avoid repeat noise. */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export function setHidden(element: HTMLElement, hidden: boolean): void {
  if (element.hidden !== hidden) element.hidden = hidden;
}

/** Focus a control by test id when it exists, is visible, and is enabled. */
export function focusTestId(scope: ParentNode, testId: string): boolean {
  const element = scope.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (element === null) return false;
  if (element.closest('[hidden]') !== null) return false;
  if (element.matches(':disabled')) return false;
  element.focus();
  return true;
}
