// C++ value semantics on a 32-bit ARM Cortex-M33 (Photon 2): int and long are 32 bits,
// float is 32-bit, double is 64-bit, plain char is unsigned.

export type Ty =
  | { k: 'int'; bits: 8 | 16 | 32 | 64; signed: boolean; name: string }
  | { k: 'float'; bits: 32 | 64; name: string }
  | { k: 'bool'; name: string }
  | { k: 'void'; name: string }
  | { k: 'String'; name: string }
  | { k: 'cstr'; name: string }
  | { k: 'chararr'; size: number; name: string }
  | { k: 'obj'; cls: string; name: string }
  | { k: 'array'; elem: Ty; size: number; name: string }
  | { k: 'enum'; name: string }
  | { k: 'struct'; name: string }
  | { k: 'func'; name: string };

export interface Val {
  t: Ty;
  v: any; // number for numeric/bool/enum, string for String/cstr, CharBuf, any[] for arrays, object for obj/struct
}

export class CharBuf {
  constructor(public s: string, public size: number) {}
}

const int = (bits: 8 | 16 | 32 | 64, signed: boolean, name: string): Ty => ({ k: 'int', bits, signed, name });

export const T = {
  int: int(32, true, 'int'),
  uint: int(32, false, 'unsigned int'),
  long: int(32, true, 'long'),
  ulong: int(32, false, 'unsigned long'),
  llong: int(64, true, 'long long'),
  ullong: int(64, false, 'unsigned long long'),
  short: int(16, true, 'short'),
  ushort: int(16, false, 'unsigned short'),
  char: int(8, false, 'char'),
  schar: int(8, true, 'signed char'),
  uchar: int(8, false, 'unsigned char'),
  int8: int(8, true, 'int8_t'),
  uint8: int(8, false, 'uint8_t'),
  int16: int(16, true, 'int16_t'),
  uint16: int(16, false, 'uint16_t'),
  int32: int(32, true, 'int32_t'),
  uint32: int(32, false, 'uint32_t'),
  float: { k: 'float', bits: 32, name: 'float' } as Ty,
  double: { k: 'float', bits: 64, name: 'double' } as Ty,
  bool: { k: 'bool', name: 'bool' } as Ty,
  void: { k: 'void', name: 'void' } as Ty,
  String: { k: 'String', name: 'String' } as Ty,
  cstr: { k: 'cstr', name: 'const char*' } as Ty,
  func: { k: 'func', name: 'function' } as Ty,
};

const NAMED: Record<string, Ty> = {
  int: T.int, 'unsigned int': T.uint, long: T.long, 'unsigned long': T.ulong,
  'long long': T.llong, 'unsigned long long': T.ullong, short: T.short, 'unsigned short': T.ushort,
  char: T.char, 'signed char': T.schar, 'unsigned char': T.uchar, byte: T.uint8, word: T.uint16,
  int8_t: T.int8, uint8_t: T.uint8, int16_t: T.int16, uint16_t: T.uint16, int32_t: T.int32, uint32_t: T.uint32,
  int64_t: T.llong, uint64_t: T.ullong, size_t: T.uint32, system_tick_t: T.uint32, pin_t: T.uint16,
  float: T.float, double: T.double, bool: T.bool, boolean: T.bool, void: T.void, String: T.String,
};

export function namedType(base: string): Ty | undefined {
  return NAMED[base];
}

export const isNum = (t: Ty) => t.k === 'int' || t.k === 'float' || t.k === 'bool' || t.k === 'enum';
export const isIntLike = (t: Ty) => t.k === 'int' || t.k === 'bool' || t.k === 'enum';
export const isText = (t: Ty) => t.k === 'String' || t.k === 'cstr' || t.k === 'chararr';

export function sizeOf(t: Ty): number {
  switch (t.k) {
    case 'int': return t.bits / 8;
    case 'float': return t.bits / 8;
    case 'bool': return 1;
    case 'enum': return 4;
    case 'String': return 16;
    case 'cstr': return 4;
    case 'chararr': return t.size;
    case 'array': return t.size * sizeOf(t.elem);
    default: return 4;
  }
}

export function wrapInt(x: number, bits: number, signed: boolean): number {
  if (!Number.isFinite(x)) return 0;
  x = Math.trunc(x);
  switch (bits) {
    case 32: return signed ? x | 0 : x >>> 0;
    case 16: {
      x = ((x % 0x10000) + 0x10000) % 0x10000;
      return signed && x >= 0x8000 ? x - 0x10000 : x;
    }
    case 8: {
      x = ((x % 0x100) + 0x100) % 0x100;
      return signed && x >= 0x80 ? x - 0x100 : x;
    }
    default:
      return signed ? x : Math.abs(x);
  }
}

export class SimError extends Error {
  line: number;
  hint?: string;
  constructor(message: string, line: number, hint?: string) {
    super(message);
    this.line = line;
    this.hint = hint;
  }
}

/** Convert a value for storage in a variable of type `to`. Returns the raw stored value. */
export function convert(val: Val, to: Ty, line: number): any {
  const from = val.t;
  switch (to.k) {
    case 'int':
      if (isNum(from)) return wrapInt(Number(val.v), to.bits, to.signed);
      if (from.k === 'cstr' && to.bits === 8 && typeof val.v === 'string' && val.v.length === 1) return val.v.charCodeAt(0);
      throw new SimError(`cannot convert '${from.name}' to '${to.name}'`, line,
        from.k === 'String' ? 'Use .toInt() to turn a String into a number, e.g. text.toInt()' : undefined);
    case 'float':
      if (isNum(from)) return to.bits === 32 ? Math.fround(Number(val.v)) : Number(val.v);
      throw new SimError(`cannot convert '${from.name}' to '${to.name}'`, line,
        from.k === 'String' ? 'Use .toFloat() to turn a String into a number' : undefined);
    case 'bool':
      if (isNum(from)) return Number(val.v) !== 0 ? 1 : 0;
      if (from.k === 'cstr') return 1;
      throw new SimError(`cannot convert '${from.name}' to 'bool'`, line);
    case 'enum':
      if (isNum(from)) return Number(val.v) | 0;
      throw new SimError(`cannot convert '${from.name}' to '${to.name}'`, line);
    case 'String':
      if (from.k === 'String' || from.k === 'cstr') return String(val.v);
      if (from.k === 'chararr') return (val.v as CharBuf).s;
      if (from.k === 'int' && from.bits === 8 && from.name === 'char') return String.fromCharCode(val.v);
      if (isNum(from)) return stringCtor(val);
      throw new SimError(`cannot convert '${from.name}' to 'String'`, line);
    case 'cstr':
      if (from.k === 'cstr') return val.v;
      if (from.k === 'chararr') return (val.v as CharBuf).s;
      if (from.k === 'String') {
        throw new SimError("cannot convert 'String' to 'const char*'", line, 'Add .c_str() to get the text out of a String, e.g. message.c_str()');
      }
      if (isNum(from) && Number(val.v) === 0) return '';
      throw new SimError(`cannot convert '${from.name}' to 'const char*'`, line);
    case 'chararr':
      if (isText(from)) return new CharBuf(textOf(val).slice(0, to.size - 1), to.size);
      throw new SimError(`cannot convert '${from.name}' to 'char[${to.size}]'`, line);
    default:
      return val.v;
  }
}

export function textOf(val: Val): string {
  if (val.t.k === 'chararr') return (val.v as CharBuf).s;
  return String(val.v);
}

/** Particle's String(x) constructor: ints in base 10, floats with 6 decimals. */
export function stringCtor(val: Val, arg?: number): string {
  const t = val.t;
  if (t.k === 'float') return fixed(val.v, arg ?? 6);
  if (t.k === 'int' && t.name === 'char') return String.fromCharCode(val.v);
  if (isIntLike(t)) {
    const n = Number(val.v);
    if (arg && arg !== 10) return formatBase(n, arg, false);
    return String(n);
  }
  return textOf(val);
}

export function fixed(n: number, digits: number): string {
  if (Number.isNaN(n)) return 'nan';
  if (!Number.isFinite(n)) return n > 0 ? 'inf' : '-inf';
  return n.toFixed(Math.max(0, Math.min(20, digits)));
}

export function formatBase(n: number, base: number, upper: boolean): string {
  const u = n < 0 ? n >>> 0 : n;
  const s = u.toString(base);
  return upper ? s.toUpperCase() : s;
}

/** Print::print(x) / Print::print(x, digitsOrBase) formatting. */
export function printFormat(val: Val, arg?: number): string {
  const t = val.t;
  if (t.k === 'float') return fixed(val.v, arg ?? 2);
  if (t.k === 'int' && t.name === 'char' && arg === undefined) return String.fromCharCode(val.v);
  if (isIntLike(t)) {
    const n = Number(val.v);
    if (arg !== undefined && arg !== 10) return formatBase(n, arg, true);
    return String(n);
  }
  if (t.k === 'void') return '';
  return textOf(val);
}

// ---------- arithmetic ----------

function rank(t: Ty): Ty {
  // integer promotion
  if (t.k === 'bool' || t.k === 'enum') return T.int;
  if (t.k === 'int' && t.bits < 32) return T.int;
  return t;
}

/** Usual arithmetic conversions. */
export function common(a: Ty, b: Ty): Ty {
  const ra = rank(a);
  const rb = rank(b);
  if (ra.k === 'float' || rb.k === 'float') {
    if ((ra.k === 'float' && ra.bits === 64) || (rb.k === 'float' && rb.bits === 64)) return T.double;
    return T.float;
  }
  if (ra.k !== 'int' || rb.k !== 'int') return T.int;
  if (ra.bits === 64 || rb.bits === 64) {
    const unsigned = (ra.bits === 64 && !ra.signed) || (rb.bits === 64 && !rb.signed);
    return unsigned ? T.ullong : T.llong;
  }
  if (!ra.signed || !rb.signed) {
    // unsigned long wins for the name, the value semantics are identical on ARM
    return ra.name === 'unsigned long' || rb.name === 'unsigned long' ? T.ulong : T.uint;
  }
  return ra.name === 'long' || rb.name === 'long' ? T.long : T.int;
}

function num(v: Val, to: Ty): number {
  const x = Number(v.v);
  if (to.k === 'int') return wrapInt(x, to.bits, to.signed);
  return x;
}

export function arith(op: string, a: Val, b: Val, line: number, warn: (msg: string, hint?: string) => void): Val {
  // ---- text ----
  if (a.t.k === 'String' || b.t.k === 'String') {
    if (op === '+') return { t: T.String, v: concatText(a) + concatText(b) };
    if (['==', '!=', '<', '>', '<=', '>='].includes(op)) {
      if (!isText(a.t) || !isText(b.t)) throw new SimError(`no match for 'operator${op}' between '${a.t.name}' and '${b.t.name}'`, line);
      return { t: T.bool, v: compare(op, textOf(a), textOf(b)) ? 1 : 0 };
    }
    throw new SimError(`no match for 'operator${op}' with a String`, line);
  }
  if (isText(a.t) || isText(b.t)) {
    if (op === '+' && isText(a.t) && isText(b.t)) {
      throw new SimError("invalid operands of types 'const char*' and 'const char*' to binary 'operator+'", line,
        'Two "text" literals can\'t be added. Wrap the first one in String(), e.g. String("Hello ") + "world"');
    }
    if ((op === '+' || op === '-') && isText(a.t) && isIntLike(b.t)) {
      // pointer arithmetic: "Value: " + 3 points 3 characters into the text
      const s = textOf(a);
      const off = Number(b.v) * (op === '-' ? -1 : 1);
      warn(`"${s}" + number moves a pointer instead of joining text`, 'Wrap the text in String() to join it with a number: String("Value: ") + value');
      return { t: T.cstr, v: off >= 0 && off <= s.length ? s.slice(off) : '' };
    }
    if (op === '+' && isIntLike(a.t) && isText(b.t)) {
      const s = textOf(b);
      const off = Number(a.v);
      warn(`number + "${s}" moves a pointer instead of joining text`, 'Use String(number) + "text" to join them');
      return { t: T.cstr, v: off >= 0 && off <= s.length ? s.slice(off) : '' };
    }
    if (op === '==' || op === '!=') {
      if (isText(a.t) && isText(b.t)) {
        const eq = textOf(a) === textOf(b);
        return { t: T.bool, v: (op === '==' ? eq : !eq) ? 1 : 0 };
      }
    }
    throw new SimError(`invalid operands of types '${a.t.name}' and '${b.t.name}' to binary 'operator${op}'`, line);
  }
  if (!isNum(a.t) || !isNum(b.t)) {
    throw new SimError(`invalid operands of types '${a.t.name}' and '${b.t.name}' to binary 'operator${op}'`, line);
  }
  const ct = common(a.t, b.t);
  const x = num(a, ct);
  const y = num(b, ct);
  switch (op) {
    case '==': return { t: T.bool, v: x === y ? 1 : 0 };
    case '!=': return { t: T.bool, v: x !== y ? 1 : 0 };
    case '<': return { t: T.bool, v: x < y ? 1 : 0 };
    case '>': return { t: T.bool, v: x > y ? 1 : 0 };
    case '<=': return { t: T.bool, v: x <= y ? 1 : 0 };
    case '>=': return { t: T.bool, v: x >= y ? 1 : 0 };
  }
  if (ct.k === 'float') {
    let r: number;
    switch (op) {
      case '+': r = x + y; break;
      case '-': r = x - y; break;
      case '*': r = x * y; break;
      case '/': r = x / y; break;
      case '%':
        throw new SimError("invalid operands of types 'float' and 'int' to binary 'operator%'", line,
          '% only works on whole numbers. Use fmod(a, b) for decimals, or make both sides int.');
      default:
        throw new SimError(`invalid operands to binary '${op}' (bitwise operators need whole numbers)`, line);
    }
    return { t: ct, v: ct.bits === 32 ? Math.fround(r) : r };
  }
  const it = ct as Extract<Ty, { k: 'int' }>;
  const w = (r: number) => wrapInt(r, it.bits, it.signed);
  let r: number;
  switch (op) {
    case '+': r = w(x + y); break;
    case '-': r = w(x - y); break;
    case '*': r = it.bits === 32 ? (it.signed ? Math.imul(x, y) : Math.imul(x, y) >>> 0) : w(x * y); break;
    case '/':
      if (y === 0) {
        warn('division by zero', 'On the Photon 2, dividing a whole number by 0 gives 0 instead of crashing. Check the divisor.');
        r = 0;
      } else r = w(Math.trunc(x / y));
      break;
    case '%':
      if (y === 0) {
        warn('modulo by zero');
        r = 0;
      } else r = w(x % y);
      break;
    case '&': r = w(x & y); break;
    case '|': r = w(x | y); break;
    case '^': r = w(x ^ y); break;
    case '<<': r = w(x << (y & 31)); break;
    case '>>': r = it.signed ? x >> (y & 31) : x >>> (y & 31); break;
    default:
      throw new SimError(`unknown operator ${op}`, line);
  }
  return { t: ct, v: r };
}

function concatText(v: Val): string {
  if (v.t.k === 'float') return fixed(v.v, 6);
  if (v.t.k === 'int' && v.t.name === 'char') return String.fromCharCode(v.v);
  if (isIntLike(v.t)) return String(Number(v.v));
  return textOf(v);
}

function compare(op: string, a: string, b: string): boolean {
  switch (op) {
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    default: return a >= b;
  }
}

export function truthy(v: Val, line: number): boolean {
  if (isNum(v.t)) return Number(v.v) !== 0;
  if (v.t.k === 'cstr' || v.t.k === 'chararr') return true;
  if (v.t.k === 'String') {
    throw new SimError("could not convert 'String' to 'bool'", line, 'Compare it instead, e.g. if (text == "on") or if (text.length() > 0)');
  }
  throw new SimError(`could not convert '${v.t.name}' to 'bool'`, line);
}

// ---------- printf ----------

export function sprintf(fmt: string, args: Val[], line: number): string {
  let out = '';
  let ai = 0;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') {
      out += c;
      continue;
    }
    const m = /^%([-+ 0#]*)(\d+|\*)?(?:\.(\d+|\*))?(hh|h|ll|l|z|j|t|L)?([diouxXfFeEgGcsp%])/.exec(fmt.slice(i));
    if (!m) {
      out += c;
      continue;
    }
    i += m[0].length - 1;
    const [, flags, widthStr, precStr, , spec] = m;
    if (spec === '%') {
      out += '%';
      continue;
    }
    let width = widthStr === '*' ? Number(args[ai++]?.v ?? 0) : widthStr ? parseInt(widthStr, 10) : 0;
    const prec = precStr === '*' ? Number(args[ai++]?.v ?? 0) : precStr !== undefined ? parseInt(precStr, 10) : undefined;
    const a = args[ai++];
    if (!a) throw new SimError(`format '%${spec}' expects an argument, but none was given`, line);
    let s: string;
    switch (spec) {
      case 'd':
      case 'i': {
        if (a.t.k === 'float') throw new SimError(`format '%${spec}' expects an int, but the argument is a ${a.t.name}`, line, 'Use %f for float or double values, e.g. "%.1f"');
        if (!isNum(a.t)) throw new SimError(`format '%${spec}' expects a number, but the argument is ${a.t.name}`, line, a.t.k === 'String' ? 'Use %s with .c_str(): "%s", text.c_str()' : undefined);
        const n = Math.trunc(Number(a.v));
        s = String(Math.abs(n));
        if (prec !== undefined) s = s.padStart(prec, '0');
        s = (n < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') + s;
        break;
      }
      case 'u': s = String(Number(a.v) >>> 0); break;
      case 'x': s = formatBase(Number(a.v), 16, false); break;
      case 'X': s = formatBase(Number(a.v), 16, true); break;
      case 'o': s = formatBase(Number(a.v), 8, false); break;
      case 'f':
      case 'F': {
        if (!isNum(a.t)) throw new SimError(`format '%f' expects a number, but the argument is ${a.t.name}`, line);
        const n = Number(a.v);
        s = fixed(n, prec ?? 6);
        if (n >= 0 && flags.includes('+')) s = '+' + s;
        break;
      }
      case 'e':
      case 'E': s = Number(a.v).toExponential(prec ?? 6).replace(/e([+-])(\d)$/, 'e$10$2'); if (spec === 'E') s = s.toUpperCase(); break;
      case 'g':
      case 'G': s = String(Number(Number(a.v).toPrecision(prec ?? 6))); break;
      case 'c': s = String.fromCharCode(Number(a.v)); break;
      case 's':
        if (a.t.k === 'String') {
          throw new SimError("format '%s' expects a 'const char*', but the argument is a String", line, 'Add .c_str(): Serial.printlnf("%s", text.c_str())');
        }
        s = isText(a.t) ? textOf(a) : String(a.v);
        if (prec !== undefined) s = s.slice(0, prec);
        break;
      case 'p': s = '0x2000' + (ai * 16).toString(16); break;
      default: s = '';
    }
    if (width && s.length < width) {
      if (flags.includes('-')) s = s.padEnd(width);
      else if (flags.includes('0') && /[diouxXfFeE]/.test(spec)) {
        const neg = s.startsWith('-') || s.startsWith('+');
        s = neg ? s[0] + s.slice(1).padStart(width - 1, '0') : s.padStart(width, '0');
      } else s = s.padStart(width);
    }
    width = 0;
    out += s;
  }
  return out;
}
