/** What a statement is made of here: a string, a quoted name or a comment is one token, so a word inside it never counts. */
const TOKEN =
  /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[\p{L}\p{N}_$]+|[();]/gu;
const COMPOUND = /^(?:union|intersect|except)$/i;

/**
 * How many terms the longest compound SELECT of a statement has. Each parenthesis is its own count,
 * because SQLite limits every compound SELECT apart: two subqueries of three terms are not one of six.
 *
 * It reads the text because `node:sqlite` can lower the limit itself (`limits`) only from Node 24.15, and an older 24
 * ignores the option without a word.
 */
export function compoundTerms(sql: string): number {
  const open = [1];
  let most = 1;
  for (const [token] of sql.matchAll(TOKEN)) {
    if (token === '(') open.push(1);
    else if (token === ')') open.pop();
    else if (token === ';') open[open.length - 1] = 1;
    else if (COMPOUND.test(token)) most = Math.max(most, ++open[open.length - 1]!);
  }
  return most;
}
