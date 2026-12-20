// Models often wrap JSON in a code fence. This runs in linear time.
export function stripCodeFence(text: string): string {
  let s = text.trim();
  if (s.startsWith('```')) {
    s = s.slice(3);
    // Remove a following 'json' tag (any letter case) when the next character is whitespace or the text ends there
    if (s.length >= 4 && s.slice(0, 4).toLowerCase() === 'json' && (s.length === 4 || /\s/.test(s[4]))) {
      s = s.slice(4);
    }
    s = s.trim();
  }
  if (s.endsWith('```')) {
    s = s.slice(0, -3).trim();
  }
  return s;
}
