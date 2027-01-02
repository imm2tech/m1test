/**
 * Problem-report message text hygiene (2027-01-02).
 *
 * Some stored reports carry the whole message duplicated verbatim
 * ("A A" / "A\nA") inside the single stored message value: the client
 * sends the message once, the server stores one value, and the admin
 * panel renders it once, so the duplication lives in the stored text
 * itself. This pure helper collapses only an exact whole-message
 * repetition (the entire text is the same block repeated 2-4 times,
 * separated by whitespace, or concatenated with no separator when the
 * block is long enough to be unambiguous). Normal messages that merely
 * repeat a word or phrase in part are returned unchanged.
 */
export function collapseDuplicatedProblemMessage(raw: string): string {
  const text = (raw ?? '').trim();
  if (!text) return text;

  // Whitespace-separated exact repetitions: "A A", "A\nA", "A A A".
  // Try every whitespace boundary as the end of the first block and
  // check whether the remainder is that same block repeated, allowing
  // different whitespace separators between copies.
  for (let i = 0; i < text.length; i += 1) {
    if (!/\s/.test(text[i])) continue;
    const block = text.slice(0, i).trim();
    if (!block) continue;
    let rest = text.slice(i).trim();
    let copies = 1;
    while (rest === block || rest.startsWith(`${block} `) || rest.startsWith(`${block}\n`) || rest.startsWith(`${block}\t`) || rest.startsWith(`${block}\r`)) {
      copies += 1;
      if (copies > 4) break;
      rest = rest.slice(block.length).trim();
      if (!rest) break;
    }
    if (copies >= 2 && copies <= 4 && !rest) return block;
  }

  // Concatenated with no separator ("AA"): only collapse when the
  // repeated block is long, so short legitimate repeats such as
  // Thai reduplication are never touched.
  if (text.length >= 24 && text.length % 2 === 0) {
    const half = text.length / 2;
    if (text.slice(0, half) === text.slice(half)) return text.slice(0, half);
  }

  return text;
}
