// Tree-walking interpreter. Every statement and expression evaluates inside a generator so that
// delay() and the per-frame step budget can pause the program anywhere and resume later.
import type { EnumDef, Expr, FuncDef, Program, Stmt, StructDef, TypeSpec, VarDecl } from './ast';
import { CompileError } from './lexer';
import { parse } from './parser';
import {
  arith, CharBuf, convert, isIntLike, isNum, isText, namedType, SimError, sizeOf, stringCtor, T, textOf, truthy, Ty, Val, wrapInt,
} from './types';

export type Yield = { k: 'delay'; us: number } | { k: 'budget' };
type Gen<R> = Generator<Yield, R, void>;

export interface Cell {
  t: Ty;
  v: any;
  name: string;
  isConst: boolean;
}

export interface LRef {
  t: Ty;
  name: string;
  isConst: boolean;
  get(): any;
  set(raw: any): void;
}

export interface CallCtx {
  line: number;
  self?: any;
  interp: Interpreter;
}

export type BuiltinResult = Val | void | Gen<Val | void>;

export interface BuiltinFn {
  /** argument indices that receive an LRef instead of a value (e.g. Particle.variable) */
  refArgs?: number[];
  /** minimum / maximum argument counts for compile-time checks */
  min?: number;
  max?: number;
  call(args: any[], ctx: CallCtx): BuiltinResult;
}

export interface BuiltinClass {
  construct(args: Val[], ctx: CallCtx): any;
  methods: Record<string, BuiltinFn>;
  /** printable C++ class name for messages */
  cppName?: string;
}

export interface Builtins {
  functions: Record<string, BuiltinFn>;
  objects: Record<string, { cppName: string; methods: Record<string, BuiltinFn> }>;
  constants: Record<string, Val>;
  classes: Record<string, BuiltinClass>;
  macros: Record<string, (args: Val[], line: number) => void>;
  /** headers that are fine to include; returns extra constants to define */
  include(name: string, line: number): Record<string, Val> | null;
  /** called between loop() iterations; may return callbacks to run */
  afterLoop(): Gen<void>;
}

export interface Diagnostic {
  line: number;
  col: number;
  message: string;
  hint?: string;
  severity: 'error' | 'warning';
}

const BREAK = { k: 'break' as const };
const CONTINUE = { k: 'continue' as const };
type Completion = undefined | typeof BREAK | typeof CONTINUE | { k: 'return'; v: Val };

const VOID: Val = { t: T.void, v: undefined };
const MAX_DEPTH = 150;

class Scope {
  vars = new Map<string, Cell>();
  constructor(public parent: Scope | null) {}
  lookup(name: string): Cell | undefined {
    let s: Scope | null = this;
    while (s) {
      const c = s.vars.get(name);
      if (c) return c;
      s = s.parent;
    }
    return undefined;
  }
}

export class Interpreter {
  program!: Program;
  globals = new Scope(null);
  functions = new Map<string, FuncDef>();
  structs = new Map<string, StructDef>();
  enums = new Map<string, EnumDef>();
  enumTypes = new Map<string, Ty>();
  extraConstants: Record<string, Val> = {};
  diagnostics: Diagnostic[] = [];
  /** runtime warnings, de-duplicated per line */
  onWarn: (d: Diagnostic) => void = () => {};
  private warned = new Set<string>();

  /** statement counter for the scheduler's budget */
  steps = 0;
  budget = Infinity;
  line = 0;
  depth = 0;
  private statics = new Map<VarDecl, Cell>();

  constructor(public builtins: Builtins) {}

  // ================= compile =================

  compile(src: string): Diagnostic[] {
    this.diagnostics = [];
    const known = [...Object.keys(this.builtins.classes), 'String'];
    try {
      this.program = parse(src, known);
    } catch (e) {
      if (e instanceof CompileError) {
        this.diagnostics.push({ line: e.line, col: e.col, message: e.message, hint: e.hint, severity: 'error' });
        return this.diagnostics;
      }
      throw e;
    }
    for (const inc of this.program.includes) {
      const extra = this.builtins.include(inc.name, inc.line);
      if (extra === null) {
        this.diagnostics.push({
          line: inc.line, col: 1, severity: 'error',
          message: `${inc.name}: No such file or directory`,
          hint: 'The simulator knows Particle.h and the libraries used in these lessons. Remove this #include or use a library from the lesson.',
        });
      } else Object.assign(this.extraConstants, extra);
    }
    for (const item of this.program.items) {
      if (item.k === 'func') {
        const prev = this.functions.get(item.name);
        if (prev && prev.body && item.body) {
          this.diagnostics.push({ line: item.line, col: 1, severity: 'error', message: `redefinition of '${item.name}()'`, hint: `${item.name}() is already defined on line ${prev.line}.` });
        }
        if (!prev || item.body) this.functions.set(item.name, item);
      } else if (item.k === 'struct') this.structs.set(item.name, item);
      else if (item.k === 'enum') {
        if (item.name) {
          this.enums.set(item.name, item);
          this.enumTypes.set(item.name, { k: 'enum', name: item.name });
        }
      }
    }
    new Checker(this).run();
    for (const name of ['setup', 'loop']) {
      const f = this.functions.get(name);
      if (!f || !f.body) {
        this.diagnostics.push({
          line: 1, col: 1, severity: 'error',
          message: `undefined reference to '${name}()'`,
          hint: 'Every Photon 2 program needs both a setup() function and a loop() function.',
        });
      }
    }
    this.diagnostics.sort((a, b) => a.line - b.line);
    return this.diagnostics;
  }

  get hasErrors(): boolean {
    return this.diagnostics.some((d) => d.severity === 'error');
  }

  warn(line: number, message: string, hint?: string) {
    const key = line + ':' + message;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.onWarn({ line, col: 1, message, hint, severity: 'warning' });
  }

  // ================= types =================

  resolveType(ts: TypeSpec, line: number): Ty {
    if (ts.ptr > 0) {
      if (ts.base === 'char' || ts.base === 'unsigned char' || ts.base === 'uint8_t') return T.cstr;
      if (this.builtins.classes[ts.base] || this.builtins.objects[ts.base]) return { k: 'obj', cls: ts.base, name: ts.base + '*' };
      throw new SimError(`pointers to ${ts.base} aren't supported in the simulator`, line, 'Use a regular variable, an array, or a reference (int &x) instead.');
    }
    const named = namedType(ts.base);
    if (named) return named;
    if (ts.base === 'auto') return T.int;
    const en = this.enumTypes.get(ts.base);
    if (en) return en;
    if (this.structs.has(ts.base)) return { k: 'struct', name: ts.base };
    if (this.builtins.classes[ts.base]) return { k: 'obj', cls: ts.base, name: ts.base };
    throw new SimError(`'${ts.base}' does not name a type`, line, suggest(ts.base, [...Object.keys(this.builtins.classes), 'int', 'float', 'String', 'bool', ...this.enumTypes.keys()]));
  }

  private arrayType(elem: Ty, dims: number[]): Ty {
    let t = elem;
    for (let i = dims.length - 1; i >= 0; i--) {
      if (i === dims.length - 1 && elem.k === 'int' && elem.bits === 8 && elem.name === 'char') {
        t = { k: 'chararr', size: dims[i], name: `char[${dims[i]}]` };
      } else {
        t = { k: 'array', elem: t, size: dims[i], name: `${t.name}[${dims[i]}]` };
      }
    }
    return t;
  }

  defaultValue(t: Ty): any {
    switch (t.k) {
      case 'int': case 'float': case 'bool': case 'enum': return 0;
      case 'String': return '';
      case 'cstr': return '';
      case 'chararr': return new CharBuf('', t.size);
      case 'array': return Array.from({ length: t.size }, () => this.defaultValue(t.elem));
      case 'struct': {
        const def = this.structs.get(t.name)!;
        const fields: Record<string, Cell> = {};
        for (const f of def.fields) {
          const ft = this.resolveType(f.ty, f.line);
          const fullT = f.dims.length ? this.arrayType(ft, f.dims.map((d) => (d ? this.constInt(d) : 0))) : ft;
          fields[f.name] = { t: fullT, v: this.defaultValue(fullT), name: f.name, isConst: false };
        }
        return fields;
      }
      default: return undefined;
    }
  }

  private constInt(e: Expr): number {
    const it = this.evalConst(e);
    if (it === undefined) throw new SimError('array size must be a constant number', e.line);
    return it;
  }

  /** Evaluate constant expressions for array sizes (numbers, const ints, + - * /). */
  evalConst(e: Expr): number | undefined {
    switch (e.k) {
      case 'num': return Math.trunc(e.v);
      case 'char': return e.v;
      case 'id': {
        const c = this.globals.lookup(e.name);
        if (c && c.isConst && typeof c.v === 'number') return c.v;
        const k = this.builtins.constants[e.name] ?? this.extraConstants[e.name];
        if (k && typeof k.v === 'number') return k.v;
        return undefined;
      }
      case 'bin': {
        const a = this.evalConst(e.l);
        const b = this.evalConst(e.r);
        if (a === undefined || b === undefined) return undefined;
        switch (e.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b ? Math.trunc(a / b) : undefined;
          default: return undefined;
        }
      }
      case 'sizeof': return undefined;
      default: return undefined;
    }
  }

  // ================= run =================

  *main(): Gen<void> {
    const globalScope = this.globals;
    for (const item of this.program.items) {
      if (item.k === 'enum') this.defineEnum(item, globalScope);
      else if (item.k === 'globals') yield* this.declare(item.decl.decls, globalScope);
      else if (item.k === 'macro') {
        const args: Val[] = [];
        for (const a of item.args) args.push(yield* this.eval(a, globalScope));
        const m = this.builtins.macros[item.name];
        if (m) m(args, item.line);
      }
    }
    yield* this.callUser(this.functions.get('setup')!, [], 0);
    const loopFn = this.functions.get('loop')!;
    for (;;) {
      yield* this.callUser(loopFn, [], 0);
      yield* this.builtins.afterLoop();
      // an empty loop() still takes time on the real device
      this.steps++;
      if (this.steps >= this.budget) yield { k: 'budget' };
    }
  }

  private defineEnum(def: EnumDef, scope: Scope) {
    let next = 0;
    const t: Ty = def.name ? this.enumTypes.get(def.name)! : T.int;
    for (const m of def.members) {
      if (m.value) {
        const v = this.evalConst(m.value);
        if (v === undefined) throw new SimError('enum value must be a constant', m.line);
        next = v;
      }
      scope.vars.set(m.name, { t, v: next, name: m.name, isConst: true });
      next++;
    }
  }

  private *declare(decls: VarDecl[], scope: Scope): Gen<void> {
    for (const d of decls) {
      if (d.ty.isStatic && scope !== this.globals) {
        const existing = this.statics.get(d);
        if (existing) {
          scope.vars.set(d.name, existing);
          continue;
        }
      }
      const cell = yield* this.makeCell(d, scope);
      scope.vars.set(d.name, cell);
      if (d.ty.isStatic && scope !== this.globals) this.statics.set(d, cell);
    }
  }

  private *makeCell(d: VarDecl, scope: Scope): Gen<Cell> {
    const base = this.resolveType(d.ty, d.line);
    if (base.k === 'void') throw new SimError(`variable '${d.name}' declared void`, d.line);
    let t: Ty = base;
    if (d.dims.length) {
      const dims: number[] = [];
      for (let i = 0; i < d.dims.length; i++) {
        const de = d.dims[i];
        if (de) dims.push(this.constInt(de));
        else if (i === 0 && d.init) {
          if (d.init.k === 'init') dims.push(d.init.items.length);
          else if (d.init.k === 'str') dims.push(d.init.v.length + 1);
          else throw new SimError(`array '${d.name}' needs a size or a { list }`, d.line);
        } else throw new SimError(`array '${d.name}' needs a size`, d.line);
      }
      t = this.arrayType(base, dims);
    }
    const cell: Cell = { t, v: undefined, name: d.name, isConst: d.ty.isConst };
    if (t.k === 'obj') {
      const cls = this.builtins.classes[t.cls];
      const args: Val[] = [];
      for (const a of d.ctorArgs ?? []) args.push(yield* this.eval(a, scope));
      if (d.init) {
        const v = yield* this.eval(d.init, scope);
        cell.v = v.v;
      } else cell.v = cls.construct(args, { line: d.line, interp: this });
      return cell;
    }
    if (d.ctorArgs) {
      if (d.ctorArgs.length !== 1) throw new SimError(`wrong number of values to initialize '${d.name}'`, d.line);
      const v = yield* this.eval(d.ctorArgs[0], scope);
      cell.v = convert(v, t, d.line);
      return cell;
    }
    if (!d.init) {
      cell.v = this.defaultValue(t);
      return cell;
    }
    cell.v = yield* this.initValue(t, d.init, scope, d.line);
    return cell;
  }

  private *initValue(t: Ty, init: Expr, scope: Scope, line: number): Gen<any> {
    if (t.k === 'array') {
      if (init.k !== 'init') {
        const v = yield* this.eval(init, scope);
        if (v.t.k === 'array') return cloneRaw(v.v);
        throw new SimError(`array must be initialized with a { list }`, line);
      }
      if (init.items.length > t.size) throw new SimError(`too many initializers for '${t.name}'`, line);
      const arr = [];
      for (let i = 0; i < t.size; i++) {
        arr.push(i < init.items.length ? yield* this.initValue(t.elem, init.items[i], scope, line) : this.defaultValue(t.elem));
      }
      return arr;
    }
    if (t.k === 'struct') {
      if (init.k !== 'init') {
        const v = yield* this.eval(init, scope);
        if (v.t.k === 'struct' && v.t.name === t.name) return cloneRaw(v.v);
        throw new SimError(`cannot convert '${v.t.name}' to '${t.name}'`, line);
      }
      const fields = this.defaultValue(t) as Record<string, Cell>;
      const names = Object.keys(fields);
      for (let i = 0; i < init.items.length; i++) {
        if (i >= names.length) throw new SimError(`too many initializers for '${t.name}'`, line);
        const f = fields[names[i]];
        f.v = yield* this.initValue(f.t, init.items[i], scope, line);
      }
      return fields;
    }
    if (t.k === 'chararr' && init.k === 'str') {
      if (init.v.length >= t.size) throw new SimError(`initializer-string for 'char[${t.size}]' is too long`, line);
      return new CharBuf(init.v, t.size);
    }
    if (init.k === 'init') {
      if (init.items.length === 1) return convert(yield* this.eval(init.items[0], scope), t, line);
      if (init.items.length === 0) return this.defaultValue(t);
      throw new SimError(`too many values to initialize a ${t.name}`, line);
    }
    const v = yield* this.eval(init, scope);
    return this.assignConvert(v, t, line);
  }

  private assignConvert(v: Val, t: Ty, line: number): any {
    if (t.k === 'struct' || t.k === 'array') {
      if (v.t.k !== t.k || v.t.name !== t.name) throw new SimError(`cannot convert '${v.t.name}' to '${t.name}'`, line);
      return cloneRaw(v.v);
    }
    if (t.k === 'obj') return v.v;
    // float → int truncates silently, exactly like GCC without -Wconversion
    return convert(v, t, line);
  }

  // ================= functions =================

  *callUser(fn: FuncDef, args: Val[] | (Val | LRef)[], line: number): Gen<Val> {
    if (!fn.body) throw new SimError(`'${fn.name}()' is declared but never defined`, line);
    if (++this.depth > MAX_DEPTH) {
      this.depth = 0;
      throw new SimError('stack overflow: too many nested function calls', line,
        'A function keeps calling itself (or calling loop()/setup()). On a real Photon 2 this crashes and the status LED blinks red (SOS).');
    }
    const scope = new Scope(this.globals);
    fn.params.forEach((p, i) => {
      const a = args[i];
      const pt = p.isArray ? null : this.resolveType(p.ty, fn.line);
      if (!p.name) return;
      if (p.ty.ref || p.isArray) {
        const ref = a as LRef | Val;
        if ('get' in ref) {
          // bind a reference: a cell view onto the caller's storage
          const view: Cell = Object.defineProperty({ t: ref.t, name: p.name, isConst: ref.isConst } as Cell, 'v', {
            get: () => ref.get(),
            set: (raw) => ref.set(raw),
          });
          scope.vars.set(p.name, view);
        } else {
          scope.vars.set(p.name, { t: (ref as Val).t, v: (ref as Val).v, name: p.name, isConst: p.ty.isConst });
        }
        return;
      }
      const v = a as Val;
      scope.vars.set(p.name, { t: pt!, v: this.assignConvert(v, pt!, line || fn.line), name: p.name, isConst: p.ty.isConst });
    });
    const retT = this.resolveType(fn.ret, fn.line);
    const c = yield* this.execBlock(fn.body.body, scope);
    this.depth--;
    if (c && c.k === 'return') {
      if (retT.k === 'void') return VOID;
      return { t: retT, v: this.assignConvert(c.v, retT, fn.line) };
    }
    if (retT.k !== 'void') {
      this.warn(fn.endLine, `no return statement in function returning '${retT.name}'`, `${fn.name}() should end with return <value>;`);
      return { t: retT, v: this.defaultValue(retT) };
    }
    return VOID;
  }

  // ================= statements =================

  private *execBlock(body: Stmt[], scope: Scope): Gen<Completion> {
    for (const s of body) {
      const c = yield* this.exec(s, scope);
      if (c) return c;
    }
    return undefined;
  }

  *exec(s: Stmt, scope: Scope): Gen<Completion> {
    this.line = s.line;
    if (++this.steps >= this.budget) yield { k: 'budget' };
    switch (s.k) {
      case 'block':
        return yield* this.execBlock(s.body, new Scope(scope));
      case 'expr':
        yield* this.eval(s.e, scope);
        return undefined;
      case 'decl':
        yield* this.declare(s.decls, scope);
        return undefined;
      case 'if': {
        const c = yield* this.eval(s.c, scope);
        if (truthy(c, s.line)) return yield* this.exec(s.then, new Scope(scope));
        if (s.else) return yield* this.exec(s.else, new Scope(scope));
        return undefined;
      }
      case 'while':
        for (;;) {
          this.line = s.line;
          const c = yield* this.eval(s.c, scope);
          if (!truthy(c, s.line)) return undefined;
          const r = yield* this.exec(s.body, new Scope(scope));
          if (r === BREAK) return undefined;
          if (r && r.k === 'return') return r;
          if (++this.steps >= this.budget) yield { k: 'budget' };
        }
      case 'do':
        for (;;) {
          const r = yield* this.exec(s.body, new Scope(scope));
          if (r === BREAK) return undefined;
          if (r && r.k === 'return') return r;
          this.line = s.line;
          const c = yield* this.eval(s.c, scope);
          if (!truthy(c, s.line)) return undefined;
          if (++this.steps >= this.budget) yield { k: 'budget' };
        }
      case 'for': {
        const fs = new Scope(scope);
        if (s.init) yield* this.exec(s.init, fs);
        for (;;) {
          this.line = s.line;
          if (s.c) {
            const c = yield* this.eval(s.c, fs);
            if (!truthy(c, s.line)) return undefined;
          }
          const r = yield* this.exec(s.body, new Scope(fs));
          if (r === BREAK) return undefined;
          if (r && r.k === 'return') return r;
          if (s.step) {
            this.line = s.line;
            yield* this.eval(s.step, fs);
          }
          if (++this.steps >= this.budget) yield { k: 'budget' };
        }
      }
      case 'switch': {
        const v = yield* this.eval(s.e, scope);
        if (!isIntLike(v.t)) {
          throw new SimError(`switch quantity not an integer (it is ${v.t.name})`, s.line,
            v.t.k === 'String' ? 'switch only works with whole numbers, chars, and enums. Use if / else if to compare Strings.' : undefined);
        }
        let start = -1;
        for (let i = 0; i < s.cases.length; i++) {
          const cs = s.cases[i];
          if (!cs.test) continue;
          const tv = yield* this.eval(cs.test, scope);
          if (Number(tv.v) === Number(v.v)) {
            start = i;
            break;
          }
        }
        if (start < 0) start = s.cases.findIndex((c) => !c.test);
        if (start < 0) return undefined;
        const sw = new Scope(scope);
        for (let i = start; i < s.cases.length; i++) {
          for (const st of s.cases[i].body) {
            const r = yield* this.exec(st, sw);
            if (r === BREAK) return undefined;
            if (r) return r;
          }
        }
        return undefined;
      }
      case 'break':
        return BREAK;
      case 'continue':
        return CONTINUE;
      case 'return':
        return { k: 'return', v: s.e ? yield* this.eval(s.e, scope) : VOID };
      case 'empty':
        return undefined;
      case 'enumdecl':
        if (s.def.name && !this.enumTypes.has(s.def.name)) this.enumTypes.set(s.def.name, { k: 'enum', name: s.def.name });
        this.defineEnum(s.def, scope);
        return undefined;
    }
  }

  // ================= expressions =================

  *eval(e: Expr, scope: Scope): Gen<Val> {
    switch (e.k) {
      case 'num': {
        if (e.isFloat) return { t: e.suffix.includes('f') ? T.float : T.double, v: e.suffix.includes('f') ? Math.fround(e.v) : e.v };
        const unsigned = e.suffix.includes('u');
        const ll = (e.suffix.match(/l/g) ?? []).length >= 2;
        let t: Ty = ll ? (unsigned ? T.ullong : T.llong) : unsigned ? (e.suffix.includes('l') ? T.ulong : T.uint) : e.suffix.includes('l') ? T.long : T.int;
        if (t === T.int && e.v > 0x7fffffff) t = e.v > 0xffffffff ? T.llong : T.long;
        return { t, v: e.v };
      }
      case 'str':
        return { t: T.cstr, v: e.v };
      case 'char':
        return { t: T.char, v: e.v };
      case 'bool':
        return { t: T.bool, v: e.v ? 1 : 0 };
      case 'id':
        return this.lookupValue(e.name, scope, e.line);
      case 'bin': {
        const a = yield* this.eval(e.l, scope);
        const b = yield* this.eval(e.r, scope);
        return arith(e.op, a, b, e.line, (m, h) => this.warn(e.line, m, h));
      }
      case 'logic': {
        const a = yield* this.eval(e.l, scope);
        const at = truthy(a, e.line);
        if (e.op === '&&' && !at) return { t: T.bool, v: 0 };
        if (e.op === '||' && at) return { t: T.bool, v: 1 };
        const b = yield* this.eval(e.r, scope);
        return { t: T.bool, v: truthy(b, e.line) ? 1 : 0 };
      }
      case 'unary': {
        const v = yield* this.eval(e.e, scope);
        if (e.op === '!') return { t: T.bool, v: truthy(v, e.line) ? 0 : 1 };
        if (!isNum(v.t)) throw new SimError(`wrong type argument to unary ${e.op} (${v.t.name})`, e.line);
        if (e.op === '+') return v.t.k === 'bool' || v.t.k === 'enum' ? { t: T.int, v: v.v } : v;
        if (e.op === '-') {
          if (v.t.k === 'float') return { t: v.t, v: -v.v };
          const t = v.t.k === 'int' && v.t.bits >= 32 ? v.t : T.int;
          return { t, v: wrapInt(-v.v, (t as { bits: number }).bits, (t as { signed: boolean }).signed) };
        }
        if (v.t.k === 'float') throw new SimError("wrong type argument to bit-complement (float)", e.line);
        const t = v.t.k === 'int' && v.t.bits >= 32 ? v.t : T.int;
        return { t, v: wrapInt(~v.v, (t as { bits: number }).bits, (t as { signed: boolean }).signed) };
      }
      case 'incdec': {
        const ref = yield* this.lvalue(e.e, scope);
        if (ref.isConst) throw new SimError(`increment of read-only variable '${ref.name}'`, e.line);
        const old = ref.get();
        if (!isNum(ref.t)) throw new SimError(`can't use ${e.op} on a ${ref.t.name}`, e.line);
        const step = e.op === '++' ? 1 : -1;
        const nv = convert({ t: ref.t.k === 'float' ? T.double : T.llong, v: Number(old) + step }, ref.t, e.line);
        ref.set(nv);
        return { t: ref.t, v: e.prefix ? nv : old };
      }
      case 'assign': {
        const ref = yield* this.lvalue(e.target, scope);
        if (ref.isConst) {
          throw new SimError(`assignment of read-only variable '${ref.name}'`, e.line, `${ref.name} was declared const, so it can't change. Remove const if it needs to.`);
        }
        let rhs: Val;
        if (e.value.k === 'init') {
          rhs = { t: ref.t, v: yield* this.initValue(ref.t, e.value, scope, e.line) };
          ref.set(rhs.v);
          return rhs;
        }
        rhs = yield* this.eval(e.value, scope);
        if (e.op !== '=') {
          const cur: Val = { t: ref.t, v: ref.get() };
          if (ref.t.k === 'String' && e.op === '+=') {
            rhs = { t: T.String, v: String(cur.v) + concatPiece(rhs) };
          } else {
            rhs = arith(e.op.slice(0, -1), cur, rhs, e.line, (m, h) => this.warn(e.line, m, h));
          }
        }
        if (ref.t.k === 'chararr') {
          throw new SimError('invalid array assignment', e.line, 'Copy text into a char array with strcpy(buf, "text") or snprintf(buf, sizeof(buf), ...).');
        }
        const raw = this.assignConvert(rhs, ref.t, e.line);
        ref.set(raw);
        return { t: ref.t, v: raw };
      }
      case 'cond': {
        const c = yield* this.eval(e.c, scope);
        const a = truthy(c, e.line) ? yield* this.eval(e.a, scope) : yield* this.eval(e.b, scope);
        return a;
      }
      case 'call':
        return yield* this.evalCall(e, scope);
      case 'member': {
        const ref = yield* this.lvalue(e, scope);
        return { t: ref.t, v: ref.get() };
      }
      case 'index': {
        const ref = yield* this.lvalue(e, scope);
        return { t: ref.t, v: ref.get() };
      }
      case 'cast': {
        const v = yield* this.eval(e.e, scope);
        const t = this.resolveType(e.ty, e.line);
        if (t.k === 'String') return { t, v: convert(v, t, e.line) };
        return { t, v: convert(v, t, e.line) };
      }
      case 'sizeof': {
        if (e.ty) return { t: T.uint, v: sizeOf(this.resolveType(e.ty, e.line)) };
        const v = yield* this.eval(e.e!, scope);
        return { t: T.uint, v: sizeOf(v.t) };
      }
      case 'init':
        throw new SimError('a { list } can only be used to initialize a variable', e.line);
      case 'addr': {
        const v = yield* this.eval(e.e, scope);
        return v;
      }
      case 'deref':
        throw new SimError('pointers aren\'t supported in the simulator', e.line);
      case 'comma': {
        let last: Val = VOID;
        for (const it of e.items) last = yield* this.eval(it, scope);
        return last;
      }
    }
  }

  private lookupValue(name: string, scope: Scope, line: number): Val {
    const c = scope.lookup(name);
    if (c) return { t: c.t, v: c.v };
    const k = this.builtins.constants[name] ?? this.extraConstants[name];
    if (k) return k;
    const f = this.functions.get(name);
    if (f) return { t: T.func, v: f };
    if (this.builtins.objects[name]) return { t: { k: 'obj', cls: name, name }, v: name };
    throw new SimError(`'${name}' was not declared in this scope`, line);
  }

  *lvalue(e: Expr, scope: Scope): Gen<LRef> {
    if (e.k === 'id') {
      const c = scope.lookup(e.name);
      if (!c) {
        if (this.builtins.constants[e.name] || this.extraConstants[e.name]) {
          throw new SimError(`'${e.name}' is a built-in constant and can't be changed`, e.line);
        }
        throw new SimError(`'${e.name}' was not declared in this scope`, e.line);
      }
      return { t: c.t, name: c.name, isConst: c.isConst, get: () => c.v, set: (raw) => (c.v = raw) };
    }
    if (e.k === 'index') {
      const base = yield* this.lvalue(e.obj, scope);
      const idxV = yield* this.eval(e.index, scope);
      if (!isIntLike(idxV.t)) throw new SimError('array subscript is not an integer', e.line);
      const i = Number(idxV.v);
      const bt = base.t;
      if (bt.k === 'array') {
        const arr = base.get() as any[];
        if (i < 0 || i >= bt.size) {
          this.warn(e.line, `index ${i} is outside the array ${base.name} (valid: 0 to ${bt.size - 1})`,
            'Reading past the end of an array gives garbage on a real board. Check your loop limits.');
          return { t: bt.elem, name: `${base.name}[${i}]`, isConst: true, get: () => this.defaultValue(bt.elem), set: () => {} };
        }
        return {
          t: bt.elem, name: `${base.name}[${i}]`, isConst: base.isConst,
          get: () => arr[i],
          set: (raw) => (arr[i] = raw),
        };
      }
      if (bt.k === 'chararr' || bt.k === 'cstr' || bt.k === 'String') {
        const getS = () => (bt.k === 'chararr' ? (base.get() as CharBuf).s : String(base.get()));
        return {
          t: T.char, name: `${base.name}[${i}]`, isConst: base.isConst || bt.k === 'cstr',
          get: () => { const s = getS(); return i < s.length ? s.charCodeAt(i) : 0; },
          set: (raw) => {
            const s = getS();
            const ch = String.fromCharCode(raw);
            const ns = i < s.length ? s.slice(0, i) + ch + s.slice(i + 1) : s.padEnd(i, ' ') + ch;
            if (bt.k === 'chararr') (base.get() as CharBuf).s = ns;
            else base.set(ns);
          },
        };
      }
      throw new SimError(`'${base.name}' is not an array, so [ ] can't be used on it`, e.line);
    }
    if (e.k === 'member') {
      const base = yield* this.lvalue(e.obj, scope);
      if (base.t.k === 'struct') {
        const fields = base.get() as Record<string, Cell>;
        const f = fields[e.name];
        if (!f) throw new SimError(`'struct ${base.t.name}' has no member named '${e.name}'`, e.line, suggest(e.name, Object.keys(fields)));
        return { t: f.t, name: `${base.name}.${e.name}`, isConst: base.isConst, get: () => f.v, set: (raw) => (f.v = raw) };
      }
      throw new SimError(`'${base.name}.${e.name}' is a function; call it with ()`, e.line);
    }
    if (e.k === 'call') {
      const v = yield* this.eval(e, scope);
      return { t: v.t, name: 'value', isConst: true, get: () => v.v, set: () => {} };
    }
    throw new SimError('expression is not assignable', e.line);
  }

  private *evalArgs(args: Expr[], scope: Scope, refArgs?: number[]): Gen<any[]> {
    const out: any[] = [];
    for (let i = 0; i < args.length; i++) {
      if (refArgs && refArgs.includes(i)) out.push(yield* this.lvalue(args[i], scope));
      else out.push(yield* this.eval(args[i], scope));
    }
    return out;
  }

  private *runBuiltin(fn: BuiltinFn, args: any[], ctx: CallCtx): Gen<Val> {
    const r = fn.call(args, ctx);
    if (r && typeof (r as Gen<Val>).next === 'function') {
      const v = yield* r as Gen<Val | void>;
      return v ?? VOID;
    }
    return (r as Val | void) ?? VOID;
  }

  private *evalCall(e: Extract<Expr, { k: 'call' }>, scope: Scope): Gen<Val> {
    const callee = e.callee;
    const ctx: CallCtx = { line: e.line, interp: this };
    if (callee.k === 'id') {
      const name = callee.name;
      // functional casts: int(x), float(x), String(x, 2)
      const castT = namedType(name);
      if (castT && !scope.lookup(name)) {
        const args: Val[] = [];
        for (const a of e.args) args.push(yield* this.eval(a, scope));
        if (castT.k === 'String') {
          if (args.length === 0) return { t: T.String, v: '' };
          return { t: T.String, v: stringCtor(args[0], args[1] !== undefined ? Number(args[1].v) : undefined) };
        }
        if (args.length !== 1) throw new SimError(`${name}() takes exactly one value`, e.line);
        return { t: castT, v: convert(args[0], castT, e.line) };
      }
      const user = this.functions.get(name);
      const local = scope.lookup(name);
      if (user && !local) {
        const args: (Val | LRef)[] = [];
        for (let i = 0; i < e.args.length; i++) {
          const p = user.params[i];
          if (p && (p.ty.ref || p.isArray)) {
            if (p.isArray) args.push(yield* this.eval(e.args[i], scope));
            else args.push(yield* this.lvalue(e.args[i], scope));
          } else args.push(yield* this.eval(e.args[i], scope));
        }
        for (let i = e.args.length; i < user.params.length; i++) {
          const def = user.params[i].def;
          if (!def) throw new SimError(`too few arguments to function '${name}()'`, e.line);
          args.push(yield* this.eval(def, scope));
        }
        const saveLine = this.line;
        const r = yield* this.callUser(user, args, e.line);
        this.line = saveLine;
        return r;
      }
      if (local && local.t.k === 'func') {
        const f = local.v as FuncDef;
        const args: Val[] = [];
        for (const a of e.args) args.push(yield* this.eval(a, scope));
        return yield* this.callUser(f, args, e.line);
      }
      const b = this.builtins.functions[name];
      if (b) {
        const args = yield* this.evalArgs(e.args, scope, b.refArgs);
        return yield* this.runBuiltin(b, args, ctx);
      }
      if (this.builtins.classes[name]) {
        const args: Val[] = [];
        for (const a of e.args) args.push(yield* this.eval(a, scope));
        return { t: { k: 'obj', cls: name, name }, v: this.builtins.classes[name].construct(args, ctx) };
      }
      throw new SimError(`'${name}' was not declared in this scope`, e.line);
    }
    if (callee.k === 'member') {
      const obj = callee.obj;
      // global singletons: Serial, Particle, Time, WiFi, Log, System ...
      if (obj.k === 'id' && !scope.lookup(obj.name) && this.builtins.objects[obj.name]) {
        const o = this.builtins.objects[obj.name];
        const m = o.methods[callee.name];
        if (!m) {
          throw new SimError(`'class ${o.cppName}' has no member named '${callee.name}'`, e.line, suggest(callee.name, Object.keys(o.methods)));
        }
        const args = yield* this.evalArgs(e.args, scope, m.refArgs);
        return yield* this.runBuiltin(m, args, ctx);
      }
      // String methods (may modify the variable in place)
      const ref = yield* this.lvalue(obj, scope);
      if (ref.t.k === 'String' || ref.t.k === 'cstr' || ref.t.k === 'chararr') {
        const args: Val[] = [];
        for (const a of e.args) args.push(yield* this.eval(a, scope));
        return stringMethod(ref, callee.name, args, e.line, this);
      }
      if (ref.t.k === 'obj') {
        const inst = ref.get();
        const cls = this.builtins.classes[ref.t.cls];
        const singleton = this.builtins.objects[ref.t.cls];
        const methods = cls ? cls.methods : singleton?.methods;
        const m = methods?.[callee.name];
        if (!m) {
          throw new SimError(`'class ${cls?.cppName ?? ref.t.cls}' has no member named '${callee.name}'`, e.line, suggest(callee.name, Object.keys(methods ?? {})));
        }
        const args = yield* this.evalArgs(e.args, scope, m.refArgs);
        return yield* this.runBuiltin(m, args, { ...ctx, self: inst });
      }
      throw new SimError(`request for member '${callee.name}' in '${ref.name}', which is of non-class type '${ref.t.name}'`, e.line);
    }
    throw new SimError('this expression cannot be called like a function', e.line);
  }
}

function concatPiece(v: Val): string {
  if (v.t.k === 'float') return stringCtor(v);
  if (v.t.k === 'int' && v.t.name === 'char') return String.fromCharCode(v.v);
  return isText(v.t) ? textOf(v) : String(v.v);
}

function cloneRaw(v: any): any {
  if (Array.isArray(v)) return v.map(cloneRaw);
  if (v instanceof CharBuf) return new CharBuf(v.s, v.size);
  if (v && typeof v === 'object' && !(v instanceof Function)) {
    const out: Record<string, Cell> = {};
    for (const [k, c] of Object.entries(v as Record<string, Cell>)) {
      if (c && typeof c === 'object' && 't' in c) out[k] = { ...c, v: cloneRaw(c.v) };
      else return v; // a builtin object instance: share it
    }
    return out;
  }
  return v;
}

// ---------- Arduino String methods ----------
const STRING_METHODS = [
  'length', 'charAt', 'substring', 'indexOf', 'lastIndexOf', 'toInt', 'toFloat', 'toUpperCase', 'toLowerCase', 'trim',
  'equals', 'equalsIgnoreCase', 'startsWith', 'endsWith', 'concat', 'c_str', 'replace', 'remove', 'compareTo', 'reserve',
  'setCharAt', 'isEmpty',
];

function stringMethod(ref: LRef, name: string, args: Val[], line: number, interp: Interpreter): Val {
  const getS = (): string => (ref.t.k === 'chararr' ? (ref.get() as CharBuf).s : String(ref.get()));
  const setS = (s: string) => {
    if (ref.t.k === 'chararr') (ref.get() as CharBuf).s = s;
    else if (ref.t.k === 'cstr') throw new SimError(`'${ref.name}' is read-only text`, line);
    else ref.set(s);
  };
  if (ref.t.k !== 'String' && !['c_str', 'length'].includes(name)) {
    throw new SimError(`request for member '${name}' in '${ref.name}', which is of non-class type '${ref.t.name}'`, line,
      'Only String objects have methods. Wrap the text in String() first.');
  }
  const s = getS();
  const n = (i: number) => (args[i] ? Number(args[i].v) : 0);
  const txt = (i: number) => (args[i] ? (isText(args[i].t) ? textOf(args[i]) : args[i].t.name === 'char' ? String.fromCharCode(args[i].v) : String(args[i].v)) : '');
  switch (name) {
    case 'length': return { t: T.uint, v: s.length };
    case 'isEmpty': return { t: T.bool, v: s.length === 0 ? 1 : 0 };
    case 'charAt': return { t: T.char, v: n(0) < s.length ? s.charCodeAt(n(0)) : 0 };
    case 'setCharAt': {
      const i = n(0);
      if (i < s.length) setS(s.slice(0, i) + String.fromCharCode(n(1)) + s.slice(i + 1));
      return VOID;
    }
    case 'substring': return { t: T.String, v: args.length > 1 ? s.substring(n(0), n(1)) : s.substring(n(0)) };
    case 'indexOf': return { t: T.int, v: s.indexOf(txt(0), args[1] ? n(1) : 0) };
    case 'lastIndexOf': return { t: T.int, v: s.lastIndexOf(txt(0)) };
    case 'toInt': {
      const m = /^\s*[-+]?\d+/.exec(s);
      return { t: T.long, v: m ? parseInt(m[0], 10) | 0 : 0 };
    }
    case 'toFloat': {
      const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s);
      return { t: T.float, v: m ? Math.fround(parseFloat(m[0])) : 0 };
    }
    case 'toUpperCase': setS(s.toUpperCase()); return VOID;
    case 'toLowerCase': setS(s.toLowerCase()); return VOID;
    case 'trim': setS(s.trim()); return VOID;
    case 'equals': return { t: T.bool, v: s === txt(0) ? 1 : 0 };
    case 'equalsIgnoreCase': return { t: T.bool, v: s.toLowerCase() === txt(0).toLowerCase() ? 1 : 0 };
    case 'startsWith': return { t: T.bool, v: s.startsWith(txt(0)) ? 1 : 0 };
    case 'endsWith': return { t: T.bool, v: s.endsWith(txt(0)) ? 1 : 0 };
    case 'concat': setS(s + concatPiece(args[0])); return { t: T.bool, v: 1 };
    case 'c_str': return { t: T.cstr, v: s };
    case 'replace': setS(s.split(txt(0)).join(txt(1))); return VOID;
    case 'remove': setS(args.length > 1 ? s.slice(0, n(0)) + s.slice(n(0) + n(1)) : s.slice(0, n(0))); return VOID;
    case 'compareTo': return { t: T.int, v: s < txt(0) ? -1 : s > txt(0) ? 1 : 0 };
    case 'reserve': return { t: T.bool, v: 1 };
  }
  interp.warn(line, `String has no method '${name}'`);
  throw new SimError(`'class String' has no member named '${name}'`, line, suggest(name, STRING_METHODS));
}

export function suggest(name: string, options: Iterable<string>): string | undefined {
  let best = '';
  let bestD = Infinity;
  const lower = name.toLowerCase();
  for (const o of options) {
    if (o === name) continue;
    const ol = o.toLowerCase();
    // ties go to names that only add letters (a typo that dropped one), e.g. printn → println
    let d = ol === lower ? 0.5 : lev(lower, ol);
    if (ol !== lower && isSubsequence(lower, ol)) d -= 0.25;
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (best && bestD <= Math.max(2, Math.floor(name.length / 3))) return `Did you mean '${best}'?`;
  return undefined;
}

function isSubsequence(a: string, b: string): boolean {
  let i = 0;
  for (let j = 0; j < b.length && i < a.length; j++) if (a[i] === b[j]) i++;
  return i === a.length;
}

function lev(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[n];
}

// =============== static checks ("compile" errors) ===============

class Checker {
  private scopes: Set<string>[] = [];
  private declaredFns = new Set<string>();
  private varTypes: Map<string, string>[] = [];
  constructor(private ip: Interpreter) {}

  private err(line: number, col: number, message: string, hint?: string) {
    if (this.ip.diagnostics.filter((d) => d.severity === 'error').length >= 8) return;
    if (this.ip.diagnostics.some((d) => d.line === line && d.message === message)) return;
    this.ip.diagnostics.push({ line, col, message, hint, severity: 'error' });
  }
  private warnD(line: number, message: string, hint?: string) {
    this.ip.diagnostics.push({ line, col: 1, message, hint, severity: 'warning' });
  }

  private known(name: string): boolean {
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(name)) return true;
    const b = this.ip.builtins;
    return !!(b.constants[name] || this.ip.extraConstants[name] || b.objects[name] || b.functions[name] || b.classes[name] || namedType(name));
  }

  private typeOfVar(name: string): string | undefined {
    for (let i = this.varTypes.length - 1; i >= 0; i--) {
      const t = this.varTypes[i].get(name);
      if (t) return t;
    }
    return undefined;
  }

  private allNames(): string[] {
    const out = new Set<string>();
    for (const s of this.scopes) for (const n of s) out.add(n);
    for (const n of this.declaredFns) out.add(n);
    const b = this.ip.builtins;
    for (const k of Object.keys(b.constants)) out.add(k);
    for (const k of Object.keys(b.functions)) out.add(k);
    for (const k of Object.keys(b.objects)) out.add(k);
    return [...out];
  }

  run() {
    const globals = new Set<string>();
    this.scopes = [globals];
    this.varTypes = [new Map()];
    for (const item of this.ip.program.items) {
      switch (item.k) {
        case 'enum':
          for (const m of item.members) globals.add(m.name);
          break;
        case 'struct':
          break;
        case 'macro':
          if (item.name === 'SYSTEM_THREAD' && item.args[0]?.k === 'id' && item.args[0].name === 'ENABLED') {
            this.warnD(item.line, 'System thread is enabled by default starting with Device OS 6.2.0',
              'SYSTEM_THREAD(ENABLED); is no longer needed. The real compiler shows this same warning; the code still works.');
          }
          if (!this.ip.builtins.macros[item.name]) {
            this.err(item.line, 1, `'${item.name}' does not name a type`, suggest(item.name, Object.keys(this.ip.builtins.macros)));
          }
          for (const a of item.args) this.expr(a);
          break;
        case 'globals':
          this.decls(item.decl.decls, true);
          break;
        case 'func': {
          this.declaredFns.add(item.name);
          globals.add(item.name);
          if (item.body) {
            const params = new Set<string>();
            const ptypes = new Map<string, string>();
            for (const p of item.params) {
              params.add(p.name);
              ptypes.set(p.name, p.ty.base);
            }
            this.scopes.push(params);
            this.varTypes.push(ptypes);
            this.block(item.body.body);
            this.scopes.pop();
            this.varTypes.pop();
            if (item.ret.base !== 'void' && !hasReturn(item.body.body)) {
              this.warnD(item.endLine, `no return statement in function returning '${item.ret.base}'`, `${item.name}() should end with return <value>;`);
            }
          }
          break;
        }
      }
    }
  }

  private decls(ds: VarDecl[], global: boolean) {
    for (const d of ds) {
      if (d.init) this.expr(d.init);
      for (const a of d.ctorArgs ?? []) this.expr(a);
      for (const dim of d.dims) if (dim) this.expr(dim);
      const top = this.scopes[this.scopes.length - 1];
      if (top.has(d.name) && global) {
        this.err(d.line, d.col, `redefinition of '${d.name}'`);
      }
      top.add(d.name);
      this.varTypes[this.varTypes.length - 1].set(d.name, d.ty.base);
      try {
        if (d.ty.ptr === 0 && !namedType(d.ty.base) && !this.ip.enumTypes.has(d.ty.base) && !this.ip.structs.has(d.ty.base) && !this.ip.builtins.classes[d.ty.base] && d.ty.base !== 'auto') {
          this.err(d.ty.line, 1, `'${d.ty.base}' does not name a type`, suggest(d.ty.base, [...Object.keys(this.ip.builtins.classes), 'int', 'float', 'String', 'bool', 'long', ...this.ip.enumTypes.keys()]));
        }
      } catch {
        /* reported above */
      }
    }
  }

  private block(body: Stmt[]) {
    this.scopes.push(new Set());
    this.varTypes.push(new Map());
    for (const s of body) this.stmt(s);
    this.scopes.pop();
    this.varTypes.pop();
  }

  private stmt(s: Stmt) {
    switch (s.k) {
      case 'block': this.block(s.body); break;
      case 'decl': this.decls(s.decls, false); break;
      case 'expr': this.expr(s.e); break;
      case 'if':
        if (s.c.k === 'assign' && s.c.op === '=') {
          this.warnD(s.line, 'suggest parentheses around assignment used as truth value', 'This sets the variable instead of comparing it. Did you mean == ?');
        }
        this.expr(s.c);
        this.scoped(s.then);
        if (s.else) this.scoped(s.else);
        break;
      case 'while': this.expr(s.c); this.scoped(s.body); break;
      case 'do': this.scoped(s.body); this.expr(s.c); break;
      case 'for':
        this.scopes.push(new Set());
        this.varTypes.push(new Map());
        if (s.init) this.stmt(s.init);
        if (s.c) this.expr(s.c);
        if (s.step) this.expr(s.step);
        this.scoped(s.body);
        this.scopes.pop();
        this.varTypes.pop();
        break;
      case 'switch':
        this.expr(s.e);
        this.scopes.push(new Set());
        this.varTypes.push(new Map());
        for (const c of s.cases) {
          if (c.test) this.expr(c.test);
          for (const st of c.body) this.stmt(st);
        }
        this.scopes.pop();
        this.varTypes.pop();
        break;
      case 'return': if (s.e) this.expr(s.e); break;
      case 'enumdecl':
        if (s.def.name) this.ip.enumTypes.set(s.def.name, { k: 'enum', name: s.def.name });
        for (const m of s.def.members) this.scopes[this.scopes.length - 1].add(m.name);
        break;
      default: break;
    }
  }

  private scoped(s: Stmt) {
    this.scopes.push(new Set());
    this.varTypes.push(new Map());
    this.stmt(s);
    this.scopes.pop();
    this.varTypes.pop();
  }

  private expr(e: Expr) {
    switch (e.k) {
      case 'id':
        if (!this.known(e.name) && !this.ip.enumTypes.has(e.name)) {
          const later = this.ip.functions.get(e.name);
          if (later) {
            this.err(e.line, e.col, `'${e.name}' was not declared in this scope`,
              `${e.name}() is defined further down (line ${later.line}). In a .cpp file, define a function above the code that calls it, or add a prototype at the top.`);
          } else if (e.name === 'LED_BUILTIN') {
            this.err(e.line, e.col, `'LED_BUILTIN' was not declared in this scope`, 'On the Photon 2 the small blue LED is on D7. Use D7 instead.');
          } else {
            this.err(e.line, e.col, `'${e.name}' was not declared in this scope`, suggest(e.name, this.allNames()));
          }
        }
        break;
      case 'bin': this.expr(e.l); this.expr(e.r); break;
      case 'logic': this.expr(e.l); this.expr(e.r); break;
      case 'assign': this.expr(e.target); this.expr(e.value); break;
      case 'unary': this.expr(e.e); break;
      case 'incdec': this.expr(e.e); break;
      case 'cond': this.expr(e.c); this.expr(e.a); this.expr(e.b); break;
      case 'call':
        if (e.callee.k === 'member' && e.callee.obj.k === 'id') {
          const objName = e.callee.obj.name;
          const isLocal = this.scopes.some((s) => s.has(objName));
          const o = this.ip.builtins.objects[objName];
          if (o && !isLocal) {
            if (!o.methods[e.callee.name]) {
              this.err(e.line, 1, `'class ${o.cppName}' has no member named '${e.callee.name}'`, suggest(e.callee.name, Object.keys(o.methods)));
            }
          } else {
            this.expr(e.callee.obj);
            const vt = this.typeOfVar(objName);
            const cls = vt ? this.ip.builtins.classes[vt] : undefined;
            if (cls && !cls.methods[e.callee.name]) {
              this.err(e.line, 1, `'class ${cls.cppName ?? vt}' has no member named '${e.callee.name}'`, suggest(e.callee.name, Object.keys(cls.methods)));
            }
            if (vt === 'String' && !STRING_METHODS.includes(e.callee.name)) {
              this.err(e.line, 1, `'class String' has no member named '${e.callee.name}'`, suggest(e.callee.name, STRING_METHODS));
            }
          }
        } else if (e.callee.k === 'id') {
          const name = e.callee.name;
          if (!this.known(name) && !this.ip.enumTypes.has(name)) {
            const later = this.ip.functions.get(name);
            if (later) {
              this.err(e.line, e.callee.col, `'${name}' was not declared in this scope`,
                `${name}() is defined further down (line ${later.line}). In a .cpp file, a function must be defined (or declared with a prototype) above the code that calls it.`);
            } else {
              this.err(e.line, e.callee.col, `'${name}' was not declared in this scope`, suggest(name, this.allNames()));
            }
          } else {
            const fn = this.ip.functions.get(name);
            if (fn && this.declaredFns.has(name)) {
              const required = fn.params.filter((p) => !p.def).length;
              if (e.args.length < required) this.err(e.line, 1, `too few arguments to function '${name}()'`, `${name}() needs ${required} value${required === 1 ? '' : 's'}.`);
              if (e.args.length > fn.params.length) this.err(e.line, 1, `too many arguments to function '${name}()'`, `${name}() takes ${fn.params.length} value${fn.params.length === 1 ? '' : 's'}.`);
            }
            const b = this.ip.builtins.functions[name];
            if (b && !this.ip.functions.has(name)) {
              if (b.min !== undefined && e.args.length < b.min) this.err(e.line, 1, `too few arguments to function '${name}()'`);
              if (b.max !== undefined && e.args.length > b.max) this.err(e.line, 1, `too many arguments to function '${name}()'`);
            }
          }
        } else this.expr(e.callee);
        for (const a of e.args) this.expr(a);
        break;
      case 'member': this.expr(e.obj); break;
      case 'index': this.expr(e.obj); this.expr(e.index); break;
      case 'cast': this.expr(e.e); break;
      case 'sizeof': if (e.e) this.expr(e.e); break;
      case 'init': for (const it of e.items) this.expr(it); break;
      case 'addr': this.expr(e.e); break;
      case 'deref': this.expr(e.e); break;
      case 'comma': for (const it of e.items) this.expr(it); break;
      default: break;
    }
  }
}

function hasReturn(body: Stmt[]): boolean {
  const walk = (s: Stmt): boolean => {
    switch (s.k) {
      case 'return': return true;
      case 'block': return s.body.some(walk);
      case 'if': return walk(s.then) || (!!s.else && walk(s.else));
      case 'while': case 'do': case 'for': return walk(s.body);
      case 'switch': return s.cases.some((c) => c.body.some(walk));
      default: return false;
    }
  };
  return body.some(walk);
}
