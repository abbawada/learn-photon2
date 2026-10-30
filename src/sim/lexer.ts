// Tokenizer and tiny preprocessor for the C++ subset Photon 2 sketches use.

export type TokKind = 'id' | 'num' | 'str' | 'char' | 'op' | 'eof';

export interface Token {
  k: TokKind;
  v: string;
  line: number;
  col: number;
  /** numeric value for 'num' and 'char' tokens */
  num?: number;
  isFloat?: boolean;
  suffix?: string;
}

export class CompileError extends Error {
  line: number;
  col: number;
  hint?: string;
  constructor(message: string, line: number, col = 1, hint?: string) {
    super(message);
    this.line = line;
    this.col = col;
    this.hint = hint;
  }
}

const OPS = [
  '<<=', '>>=', '...',
  '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '::',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', ';', ',', '.',
  '(', ')', '[', ']', '{', '}',
];

export interface Preprocessed {
  tokens: Token[];
  includes: { name: string; line: number }[];
}

const isIdStart = (c: string) => /[A-Za-z_]/.test(c);
const isId = (c: string) => /[A-Za-z0-9_]/.test(c);
const isDigit = (c: string) => c >= '0' && c <= '9';

function unescape(ch: string): string {
  switch (ch) {
    case 'n': return '\n';
    case 't': return '\t';
    case 'r': return '\r';
    case '0': return '\0';
    case '\\': return '\\';
    case '\'': return '\'';
    case '"': return '"';
    default: return ch;
  }
}

export function tokenize(src: string): Preprocessed {
  const tokens: Token[] = [];
  const includes: { name: string; line: number }[] = [];
  const macros = new Map<string, Token[]>();
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const n = src.length;
  let atLineStart = true;

  const push = (t: Token) => {
    if (t.k === 'id' && macros.has(t.v)) {
      for (const m of macros.get(t.v)!) tokens.push({ ...m, line: t.line, col: t.col });
      return;
    }
    tokens.push(t);
  };

  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      lineStart = i;
      atLineStart = true;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const startLine = line;
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') {
          line++;
          lineStart = i + 1;
        }
        i++;
      }
      if (i >= n) throw new CompileError('unterminated comment: a /* comment needs a closing */', startLine);
      i += 2;
      continue;
    }
    const col = i - lineStart + 1;
    if (c === '#' && atLineStart) {
      // Preprocessor directive: read to end of line (supporting backslash continuation).
      let text = '';
      i++;
      while (i < n && src[i] !== '\n') {
        if (src[i] === '\\' && src[i + 1] === '\n') {
          i += 2;
          line++;
          lineStart = i;
          continue;
        }
        text += src[i];
        i++;
      }
      // strip trailing // comment
      const cut = text.indexOf('//');
      if (cut >= 0) text = text.slice(0, cut);
      const m = /^\s*(\w+)\s*(.*)$/.exec(text);
      if (m) {
        const dir = m[1];
        const rest = m[2].trim();
        if (dir === 'include') {
          const inc = /^[<"]([^>"]+)[>"]/.exec(rest);
          if (!inc) throw new CompileError('#include needs a file name, like #include "Particle.h"', line, col);
          includes.push({ name: inc[1], line });
        } else if (dir === 'define') {
          const dm = /^([A-Za-z_]\w*)(\()?/.exec(rest);
          if (!dm) throw new CompileError('#define needs a name', line, col);
          if (dm[2]) throw new CompileError(`#define ${dm[1]}(...) macros with parameters aren't supported here; write a function instead`, line, col);
          const body = rest.slice(dm[1].length);
          const sub = tokenize(body).tokens.filter((t) => t.k !== 'eof');
          macros.set(dm[1], sub);
        } else if (dir === 'undef') {
          macros.delete(rest.split(/\s+/)[0]);
        }
        // #pragma, #ifdef etc. are ignored.
      }
      continue;
    }
    atLineStart = false;

    if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isId(src[j])) j++;
      push({ k: 'id', v: src.slice(i, j), line, col });
      i = j;
      continue;
    }

    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      let j = i;
      let isFloat = false;
      let num: number;
      if (c === '0' && (src[j + 1] === 'x' || src[j + 1] === 'X')) {
        j += 2;
        while (j < n && /[0-9a-fA-F']/.test(src[j])) j++;
        num = parseInt(src.slice(i + 2, j).replace(/'/g, ''), 16);
      } else if (c === '0' && (src[j + 1] === 'b' || src[j + 1] === 'B')) {
        j += 2;
        while (j < n && /[01']/.test(src[j])) j++;
        num = parseInt(src.slice(i + 2, j).replace(/'/g, ''), 2);
      } else {
        while (j < n && (isDigit(src[j]) || src[j] === '\'')) j++;
        if (src[j] === '.') {
          isFloat = true;
          j++;
          while (j < n && isDigit(src[j])) j++;
        }
        if (src[j] === 'e' || src[j] === 'E') {
          const k = j + 1 + (src[j + 1] === '+' || src[j + 1] === '-' ? 1 : 0);
          if (isDigit(src[k] ?? '')) {
            isFloat = true;
            j = k;
            while (j < n && isDigit(src[j])) j++;
          }
        }
        const text = src.slice(i, j).replace(/'/g, '');
        num = isFloat ? parseFloat(text) : parseInt(text, /^0\d/.test(text) ? 8 : 10);
      }
      let suffix = '';
      while (j < n && /[uUlLfF]/.test(src[j])) {
        suffix += src[j].toLowerCase();
        j++;
      }
      if (suffix.includes('f') && !isFloat) {
        // 10f is not valid C++, but 10.0f is. Keep it lenient: treat as float.
        isFloat = true;
      }
      if (isId(src[j] ?? '')) throw new CompileError(`invalid number '${src.slice(i, j + 1)}'`, line, col);
      push({ k: 'num', v: src.slice(i, j), line, col, num, isFloat, suffix });
      i = j;
      continue;
    }

    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < n && src[j] !== '"') {
        if (src[j] === '\n') throw new CompileError('missing closing " on this line', line, col, 'Every string needs a closing quote, like "Hello"');
        if (src[j] === '\\') {
          s += unescape(src[j + 1]);
          j += 2;
          continue;
        }
        s += src[j];
        j++;
      }
      if (j >= n) throw new CompileError('missing closing "', line, col);
      // Adjacent string literals concatenate: "a" "b"
      const prev = tokens[tokens.length - 1];
      if (prev && prev.k === 'str' && prev.line === line) {
        prev.v += s;
      } else {
        push({ k: 'str', v: s, line, col });
      }
      i = j + 1;
      continue;
    }

    if (c === '\'') {
      let j = i + 1;
      let ch: string;
      if (src[j] === '\\') {
        ch = unescape(src[j + 1]);
        j += 2;
      } else {
        ch = src[j];
        j++;
      }
      if (src[j] !== '\'') throw new CompileError("missing closing ' in a character literal (use \"double quotes\" for text)", line, col);
      push({ k: 'char', v: ch, num: ch.charCodeAt(0), line, col });
      i = j + 1;
      continue;
    }

    let matched = '';
    for (const op of OPS) {
      if (src.startsWith(op, i)) {
        matched = op;
        break;
      }
    }
    if (!matched) {
      const hint = c === '“' || c === '”' ? 'That is a curly quote; use a straight " quote' : undefined;
      throw new CompileError(`stray '${c}' in program`, line, col, hint);
    }
    push({ k: 'op', v: matched, line, col });
    i += matched.length;
  }
  tokens.push({ k: 'eof', v: '', line, col: 1 });
  return { tokens, includes };
}
