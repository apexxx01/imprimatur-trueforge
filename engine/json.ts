/** Pull the JSON object out of a model reply that may carry code fences or a sentence of preamble. */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`no JSON object in model reply: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1));
}
