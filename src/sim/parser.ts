// Recursive-descent parser for Photon 2 sketches (a practical C++ subset).
import { CompileError, Token, tokenize } from './lexer';
import type { EnumDef, Expr, FuncDef, Param, Program, Stmt, StructDef, TopLevel, TypeSpec, VarDecl } from './ast';

const PRIM_WORDS = new Set([
  'void', 'bool', 'boolean', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned',
  'byte', 'word', 'size_t', 'int8_t', 'uint8_t', 'int16_t', 'uint16_t', 'int32_t', 'uint32_t',
  'int64_t', 'uint64_t', 'String', 'auto', 'system_tick_t', 'pin_t',
]);
const QUALIFIERS = new Set(['const', 'static', 'volatile', 'constexpr', 'inline', 'extern', 'register', 'unsigned', 'signed']);

const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

// Binary operator precedence (higher binds tighter).
const BIN_PREC: Record<string, number> = {
  '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6,
  '<': 7, '<=': 7, '>': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
};

export function parse(src: string, knownTypes: Iterable<string> = []): Program {
  const { tokens, includes } = tokenize(src);
  const p = new Parser(tokens, new Set(knownTypes));
  const items = p.program();
  return { items, includes };
}

class Parser {
  private i = 0;
  private types: Set<string>;
  /** extra items produced while parsing one top-level construct (enum X {...} x;) */
  private pending: TopLevel[] = [];
  constructor(private toks: Token[], known: Set<string>) {
    this.types = new Set(known);
  }

  // ---- token helpers ----
  private peek(o = 0): Token {
    return this.toks[Math.min(this.i + o, this.toks.length - 1)];
  }
  private next(): Token {
    return this.toks[this.i++];
  }
  private is(v: string, o = 0): boolean {
    const t = this.peek(o);
    return (t.k === 'op' || t.k === 'id') && t.v === v;
  }
  private eat(v: string): boolean {
    if (this.is(v)) {
      this.i++;
      return true;
    }
    return false;
  }
  private expect(v: string, what?: string): Token {
    const t = this.peek();
    if (this.is(v)) return this.next();
    const prev = this.toks[this.i - 1];
    if (v === ';' && prev) {
      throw new CompileError(`expected ';' after ${describe(prev)}`, prev.line, prev.col + prev.v.length, 'Most C++ lines end with a semicolon ;');
    }
    if (v === ')' || v === ']' || v === '}') {
      throw new CompileError(`expected '${v}' ${what ?? ''} before ${describe(t)}`.replace(/\s+/g, ' '), t.line, t.col, `Check that every opening bracket has a matching '${v}'.`);
    }
    throw new CompileError(`expected '${v}'${what ? ' ' + what : ''} before ${describe(t)}`, t.line, t.col);
  }
  private ident(what = 'a name'): Token {
    const t = this.peek();
    if (t.k !== 'id') throw new CompileError(`expected ${what} before ${describe(t)}`, t.line, t.col);
    return this.next();
  }

  // ---- types ----
  private isTypeStart(o = 0): boolean {
    const t = this.peek(o);
    if (t.k !== 'id') return false;
    if (PRIM_WORDS.has(t.v) || QUALIFIERS.has(t.v)) return true;
    if (t.v === 'struct' || t.v === 'enum') return true;
    if (this.types.has(t.v)) return true;
    return false;
  }

  /** Heuristic: an unknown identifier followed by another identifier (optionally via * or &) is a type. */
  private looksLikeDecl(): boolean {
    if (this.isTypeStart()) {
      // `String(x)` at statement start is an expression (functional cast), but `String s` is a declaration.
      if (this.peek().v === 'String' && this.is('(', 1)) return false;
      if (this.types.has(this.peek().v) && (this.is('(', 1) || this.is('.', 1) || this.is('::', 1))) return false;
      return true;
    }
    const t0 = this.peek();
    if (t0.k !== 'id') return false;
    let o = 1;
    while (this.is('*', o) || this.is('&', o)) o++;
    const t1 = this.peek(o);
    if (t1.k === 'id' && !['and', 'or'].includes(t1.v)) {
      const t2 = this.peek(o + 1);
      if (t2.k === 'op' && ['=', ';', '(', '[', ',', '{'].includes(t2.v)) return true;
    }
    return false;
  }

  private typeSpec(): TypeSpec {
    const start = this.peek();
    let isConst = false;
    let isStatic = false;
    let unsigned: boolean | null = null;
    const words: string[] = [];
    for (;;) {
      const t = this.peek();
      if (t.k !== 'id') break;
      if (t.v === 'const' || t.v === 'constexpr') { isConst = true; this.i++; continue; }
      if (t.v === 'static') { isStatic = true; this.i++; continue; }
      if (t.v === 'volatile' || t.v === 'inline' || t.v === 'extern' || t.v === 'register') { this.i++; continue; }
      if (t.v === 'struct' || t.v === 'enum') { this.i++; continue; }
      if (words.length === 0 && t.v === 'unsigned') { unsigned = true; this.i++; continue; }
      if (words.length === 0 && t.v === 'signed') { unsigned = false; this.i++; continue; }
      if (PRIM_WORDS.has(t.v)) {
        if (words.length === 0) { words.push(t.v); this.i++; continue; }
        const last = words[words.length - 1];
        const combo = (last === 'long' && (t.v === 'long' || t.v === 'int' || t.v === 'double')) || (last === 'short' && t.v === 'int');
        if (combo) { words.push(t.v); this.i++; continue; }
        break;
      }
      if (words.length === 0 && unsigned === null) {
        // a user or library type name, e.g. Servo, SerialLogHandler, an enum or struct
        words.push(t.v);
        this.i++;
        while (this.is('::')) {
          this.i++;
          words[0] += '::' + this.ident('a type name').v;
        }
      }
      break;
    }
    if (words.length === 0 && unsigned === null) {
      throw new CompileError(`expected a type before ${describe(this.peek())}`, start.line, start.col);
    }
    let base = normalizeType(words, unsigned);
    if (base === 'boolean') base = 'bool';
    let ptr = 0;
    let ref = false;
    for (;;) {
      if (this.eat('*')) { ptr++; continue; }
      if (this.eat('&')) { ref = true; continue; }
      if (this.peek().v === 'const' && this.peek().k === 'id') { this.i++; continue; }
      break;
    }
    return { base, isConst, isStatic, ptr, ref, line: start.line };
  }

  // ---- program ----
  program(): TopLevel[] {
    const items: TopLevel[] = [];
    while (this.peek().k !== 'eof') {
      if (this.eat(';')) continue;
      items.push(this.topLevel());
      if (this.pending.length) items.push(...this.pending.splice(0));
    }
    return items;
  }

  private topLevel(): TopLevel {
    const t = this.peek();
    if (t.k === 'id' && t.v === 'enum') return this.enumDef();
    if (t.k === 'id' && (t.v === 'struct' || t.v === 'class') && this.peek(1).k === 'id' && (this.is('{', 2))) return this.structDef();
    if (t.k === 'id' && t.v === 'typedef') {
      throw new CompileError('typedef is not supported in the simulator; use the type name directly', t.line, t.col);
    }
    if (t.k === 'id' && t.v === 'using') {
      while (!this.is(';') && this.peek().k !== 'eof') this.i++;
      this.eat(';');
      return { k: 'macro', name: 'using', args: [], line: t.line };
    }
    // Macro-style calls at file scope: SYSTEM_MODE(AUTOMATIC);
    if (t.k === 'id' && this.is('(', 1) && !this.isTypeStart()) {
      const name = this.next().v;
      this.expect('(');
      const args: Expr[] = [];
      if (!this.is(')')) {
        do args.push(this.assignment()); while (this.eat(','));
      }
      this.expect(')');
      this.expect(';');
      return { k: 'macro', name, args, line: t.line };
    }
    if (!this.looksLikeDecl()) {
      throw new CompileError(`expected a declaration before ${describe(t)}`, t.line, t.col,
        'At the top level of a file you can only declare variables and functions. Code that runs belongs inside setup() or loop().');
    }
    const ty = this.typeSpec();
    const nameTok = this.ident('a variable or function name');
    if (this.is('(') && this.isFunctionHere(ty)) {
      return this.funcRest(ty, nameTok);
    }
    const decl = this.declRest(ty, nameTok);
    return { k: 'globals', decl, line: t.line };
  }

  /** After `TYPE NAME`, decide whether `(` starts a function or a constructor call. */
  private isFunctionHere(ty: TypeSpec): boolean {
    // find matching paren
    let depth = 0;
    let j = this.i;
    for (; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (t.k === 'op' && t.v === '(') depth++;
      else if (t.k === 'op' && t.v === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    const after = this.toks[j + 1];
    if (after && after.k === 'op' && after.v === '{') return true;
    if (after && after.k === 'id' && after.v === 'const') return true;
    // prototype `int add(int a, int b);` vs object `Servo s(…);`
    const first = this.toks[this.i + 1];
    if (first.k === 'op' && first.v === ')') {
      return PRIM_WORDS.has(ty.base.split(' ').pop()!) || ty.base === 'void';
    }
    const save = this.i;
    this.i++;
    const typed = this.isTypeStart() || this.looksLikeParamDecl();
    this.i = save;
    return typed;
  }

  private looksLikeParamDecl(): boolean {
    const t0 = this.peek();
    if (t0.k !== 'id') return false;
    let o = 1;
    while (this.is('*', o) || this.is('&', o)) o++;
    const t1 = this.peek(o);
    return t1.k === 'id' && (this.is(',', o + 1) || this.is(')', o + 1) || this.is('[', o + 1) || this.is('=', o + 1));
  }

  private funcRest(ret: TypeSpec, nameTok: Token): FuncDef {
    this.expect('(');
    const params: Param[] = [];
    if (!this.is(')')) {
      if (this.is('void') && this.is(')', 1)) {
        this.i++;
      } else {
        do {
          const pty = this.typeSpec();
          let pname = '';
          if (this.peek().k === 'id') pname = this.next().v;
          let isArray = false;
          while (this.eat('[')) {
            if (!this.is(']')) this.expression();
            this.expect(']');
            isArray = true;
          }
          let def: Expr | undefined;
          if (this.eat('=')) def = this.assignment();
          params.push({ name: pname, ty: pty, isArray, def });
        } while (this.eat(','));
      }
    }
    this.expect(')', 'to close the parameter list');
    if (this.peek().v === 'const' && this.peek().k === 'id') this.i++;
    if (this.eat(';')) {
      return { k: 'func', name: nameTok.v, ret, params, body: null, line: nameTok.line, endLine: nameTok.line };
    }
    if (!this.is('{')) {
      throw new CompileError(`expected '{' to start the body of ${nameTok.v}()`, this.peek().line, this.peek().col);
    }
    const body = this.block();
    const endLine = this.toks[this.i - 1].line;
    return { k: 'func', name: nameTok.v, ret, params, body, line: nameTok.line, endLine };
  }

  private enumDef(): EnumDef {
    const start = this.next(); // enum
    if (this.is('class') || this.is('struct')) this.i++;
    let name = '';
    if (this.peek().k === 'id') name = this.next().v;
    if (this.eat(':')) this.typeSpec();
    this.expect('{', 'after the enum name');
    const members: EnumDef['members'] = [];
    while (!this.is('}')) {
      const m = this.ident('an enum value');
      let value: Expr | undefined;
      if (this.eat('=')) value = this.conditional();
      members.push({ name: m.v, value, line: m.line });
      if (!this.eat(',')) break;
    }
    this.expect('}', 'to close the enum');
    if (name) this.types.add(name);
    // allow `enum State {...} state = IDLE;`
    if (this.peek().k === 'id') {
      const varName = this.next();
      const ty: TypeSpec = { base: name || 'int', isConst: false, isStatic: false, ptr: 0, ref: false, line: start.line };
      const decl = this.declRest(ty, varName);
      this.pending.push({ k: 'globals', decl, line: start.line });
    } else {
      this.expect(';', 'after the enum');
    }
    return { k: 'enum', name, members, line: start.line };
  }

  private structDef(): StructDef {
    const start = this.next();
    const name = this.ident('a struct name').v;
    this.types.add(name);
    this.expect('{');
    const fields: VarDecl[] = [];
    while (!this.is('}')) {
      if (this.is('public') || this.is('private')) { this.i++; this.expect(':'); continue; }
      const ty = this.typeSpec();
      const nameTok = this.ident('a field name');
      if (this.is('(')) throw new CompileError('member functions are not supported in the simulator; use a regular function that takes the struct', nameTok.line, nameTok.col);
      const d = this.declRest(ty, nameTok);
      fields.push(...d.decls);
    }
    this.expect('}');
    this.expect(';', 'after the struct');
    return { k: 'struct', name, fields, line: start.line };
  }

  /** Parses `[dims] [= init | (args)] {, name ...} ;` after the first name. */
  private declRest(ty: TypeSpec, firstName: Token): Extract<Stmt, { k: 'decl' }> {
    const decls: VarDecl[] = [];
    let nameTok = firstName;
    for (;;) {
      const dims: (Expr | null)[] = [];
      while (this.eat('[')) {
        dims.push(this.is(']') ? null : this.expression());
        this.expect(']', 'to close the array size');
      }
      const d: VarDecl = { name: nameTok.v, ty, dims, line: nameTok.line, col: nameTok.col };
      if (this.eat('=')) {
        d.init = this.is('{') ? this.initList() : this.assignment();
      } else if (this.is('(')) {
        this.next();
        const args: Expr[] = [];
        if (!this.is(')')) {
          do args.push(this.assignment()); while (this.eat(','));
        }
        this.expect(')', 'to close the constructor arguments');
        d.ctorArgs = args;
      } else if (this.is('{')) {
        d.init = this.initList();
      }
      decls.push(d);
      if (this.eat(',')) {
        // `int a = 1, *b, c[3];`
        while (this.eat('*')) { /* pointer declarators share the base type */ }
        nameTok = this.ident('a variable name');
        continue;
      }
      break;
    }
    this.expect(';');
    return { k: 'decl', decls, line: firstName.line };
  }

  private initList(): Expr {
    const start = this.expect('{');
    const items: Expr[] = [];
    while (!this.is('}')) {
      items.push(this.is('{') ? this.initList() : this.assignment());
      if (!this.eat(',')) break;
    }
    this.expect('}', 'to close the list');
    return { k: 'init', items, line: start.line };
  }

  // ---- statements ----
  private block(): Extract<Stmt, { k: 'block' }> {
    const open = this.expect('{');
    const body: Stmt[] = [];
    while (!this.is('}')) {
      if (this.peek().k === 'eof') {
        throw new CompileError("expected '}' at end of input", open.line, open.col, `The '{' on line ${open.line} is never closed.`);
      }
      body.push(this.statement());
    }
    this.next();
    return { k: 'block', body, line: open.line };
  }

  private statement(): Stmt {
    const t = this.peek();
    if (t.k === 'op') {
      if (t.v === '{') return this.block();
      if (t.v === ';') { this.next(); return { k: 'empty', line: t.line }; }
    }
    if (t.k === 'id') {
      switch (t.v) {
        case 'if': {
          this.next();
          this.expect('(', "after 'if'");
          const c = this.expression();
          this.expect(')', 'to close the if condition');
          const then = this.statement();
          let els: Stmt | undefined;
          if (this.is('else')) {
            this.next();
            els = this.statement();
          }
          return { k: 'if', c, then, else: els, line: t.line };
        }
        case 'while': {
          this.next();
          this.expect('(', "after 'while'");
          const c = this.expression();
          this.expect(')', 'to close the while condition');
          return { k: 'while', c, body: this.statement(), line: t.line };
        }
        case 'do': {
          this.next();
          const body = this.statement();
          if (!this.is('while')) throw new CompileError("expected 'while' after the do { } block", this.peek().line, this.peek().col);
          this.next();
          this.expect('(');
          const c = this.expression();
          this.expect(')');
          this.expect(';');
          return { k: 'do', body, c, line: t.line };
        }
        case 'for': {
          this.next();
          this.expect('(', "after 'for'");
          let init: Stmt | undefined;
          if (this.eat(';')) {
            init = undefined;
          } else if (this.looksLikeDecl()) {
            const ty = this.typeSpec();
            init = this.declRest(ty, this.ident('a loop variable name'));
          } else {
            const e = this.expression();
            this.expect(';', 'in the for loop');
            init = { k: 'expr', e, line: t.line };
          }
          const c = this.is(';') ? undefined : this.expression();
          this.expect(';', 'after the for loop condition');
          const step = this.is(')') ? undefined : this.expression();
          this.expect(')', 'to close the for loop header');
          return { k: 'for', init, c, step, body: this.statement(), line: t.line };
        }
        case 'switch': {
          this.next();
          this.expect('(');
          const e = this.expression();
          this.expect(')');
          this.expect('{', 'to start the switch body');
          const cases: { test?: Expr; body: Stmt[]; line: number }[] = [];
          while (!this.is('}')) {
            const ct = this.peek();
            if (ct.v === 'case') {
              this.next();
              const test = this.conditional();
              this.expect(':', 'after the case value');
              cases.push({ test, body: [], line: ct.line });
            } else if (ct.v === 'default') {
              this.next();
              this.expect(':', "after 'default'");
              cases.push({ body: [], line: ct.line });
            } else {
              if (!cases.length) throw new CompileError("expected 'case' or 'default' inside switch", ct.line, ct.col);
              cases[cases.length - 1].body.push(this.statement());
            }
          }
          this.next();
          return { k: 'switch', e, cases, line: t.line };
        }
        case 'enum': {
          const def = this.enumDef();
          const extra = this.pending.splice(0);
          if (extra.length) throw new CompileError('declare the enum first, then a variable of that type on its own line', t.line, t.col);
          return { k: 'enumdecl', def, line: t.line };
        }
        case 'break': this.next(); this.expect(';'); return { k: 'break', line: t.line };
        case 'continue': this.next(); this.expect(';'); return { k: 'continue', line: t.line };
        case 'return': {
          this.next();
          if (this.eat(';')) return { k: 'return', line: t.line };
          const e = this.expression();
          this.expect(';');
          return { k: 'return', e, line: t.line };
        }
        case 'else':
          throw new CompileError("'else' without a previous 'if'", t.line, t.col, 'Check the braces: an else must directly follow the closing } of an if.');
        case 'case':
        case 'default':
          throw new CompileError(`'${t.v}' label not within a switch statement`, t.line, t.col);
      }
      if (this.looksLikeDecl()) {
        const ty = this.typeSpec();
        const nameTok = this.ident('a variable name');
        if (this.is('(') && this.isFunctionHere(ty) && this.lookPastParensIs('{')) {
          throw new CompileError(`a function (${nameTok.v}) can't be defined inside another function`, nameTok.line, nameTok.col,
            'Move it above setup() so it sits at the top level of the file. Check for a missing } just before it.');
        }
        return this.declRest(ty, nameTok);
      }
    }
    const e = this.expression();
    this.expect(';');
    return { k: 'expr', e, line: t.line };
  }

  private lookPastParensIs(v: string): boolean {
    let depth = 0;
    for (let j = this.i; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (t.k === 'op' && t.v === '(') depth++;
      else if (t.k === 'op' && t.v === ')') {
        depth--;
        if (depth === 0) {
          const a = this.toks[j + 1];
          return !!a && a.v === v;
        }
      }
    }
    return false;
  }

  // ---- expressions ----
  expression(): Expr {
    const first = this.assignment();
    if (this.is(',')) {
      const items = [first];
      while (this.eat(',')) items.push(this.assignment());
      return { k: 'comma', items, line: first.line };
    }
    return first;
  }

  private assignment(): Expr {
    const left = this.conditional();
    const t = this.peek();
    if (t.k === 'op' && ASSIGN_OPS.has(t.v)) {
      this.next();
      const value = this.is('{') ? this.initList() : this.assignment();
      if (!isLValue(left)) {
        throw new CompileError('lvalue required as left operand of assignment', t.line, t.col,
          left.k === 'call' ? 'You can only assign to a variable. Did you mean == to compare?' : 'You can only assign to a variable (or an array element).');
      }
      return { k: 'assign', op: t.v, target: left, value, line: t.line };
    }
    return left;
  }

  private conditional(): Expr {
    const c = this.binary(1);
    if (this.is('?')) {
      const q = this.next();
      const a = this.assignment();
      this.expect(':', 'in the ?: expression');
      const b = this.assignment();
      return { k: 'cond', c, a, b, line: q.line };
    }
    return c;
  }

  private binary(minPrec: number): Expr {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.k !== 'op' && !(t.k === 'id' && (t.v === 'and' || t.v === 'or'))) break;
      const op = t.v === 'and' ? '&&' : t.v === 'or' ? '||' : t.v;
      const prec = BIN_PREC[op];
      if (prec === undefined || prec < minPrec) break;
      this.next();
      const right = this.binary(prec + 1);
      if (op === '&&' || op === '||') left = { k: 'logic', op, l: left, r: right, line: t.line };
      else left = { k: 'bin', op, l: left, r: right, line: t.line };
    }
    return left;
  }

  private unary(): Expr {
    const t = this.peek();
    if (t.k === 'op') {
      if (t.v === '!' || t.v === '-' || t.v === '+' || t.v === '~') {
        this.next();
        return { k: 'unary', op: t.v, e: this.unary(), line: t.line };
      }
      if (t.v === '++' || t.v === '--') {
        this.next();
        const e = this.unary();
        if (!isLValue(e)) throw new CompileError(`lvalue required as operand of ${t.v}`, t.line, t.col);
        return { k: 'incdec', op: t.v, prefix: true, e, line: t.line };
      }
      if (t.v === '&') {
        this.next();
        return { k: 'addr', e: this.unary(), line: t.line };
      }
      if (t.v === '*') {
        this.next();
        return { k: 'deref', e: this.unary(), line: t.line };
      }
      if (t.v === '(' && this.isCastAhead()) {
        this.next();
        const ty = this.typeSpec();
        this.expect(')', 'to close the cast');
        return { k: 'cast', ty, e: this.unary(), line: t.line };
      }
    }
    if (t.k === 'id' && t.v === 'not') {
      this.next();
      return { k: 'unary', op: '!', e: this.unary(), line: t.line };
    }
    if (t.k === 'id' && t.v === 'sizeof') {
      this.next();
      if (this.is('(') && this.isTypeStart(1)) {
        this.next();
        const ty = this.typeSpec();
        this.expect(')');
        return { k: 'sizeof', ty, line: t.line };
      }
      return { k: 'sizeof', e: this.unary(), line: t.line };
    }
    return this.postfix();
  }

  private isCastAhead(): boolean {
    // `(float) x`, `(unsigned long) y`, `(int)z` — but not `(x)` or `(String("a") + b)`
    const t = this.peek(1);
    if (t.k !== 'id') return false;
    if (!(PRIM_WORDS.has(t.v) || t.v === 'const' || t.v === 'unsigned' || t.v === 'signed' || this.types.has(t.v))) return false;
    // find the closing paren and make sure the contents are only type words / * / &
    let j = this.i + 1;
    for (; j < this.toks.length; j++) {
      const tk = this.toks[j];
      if (tk.k === 'op' && tk.v === ')') break;
      if (tk.k === 'id' && (PRIM_WORDS.has(tk.v) || QUALIFIERS.has(tk.v) || this.types.has(tk.v))) continue;
      if (tk.k === 'op' && (tk.v === '*' || tk.v === '&')) continue;
      return false;
    }
    const after = this.toks[j + 1];
    if (!after) return false;
    // `(int) - x` is a cast; `(String) + x` would be odd; treat anything that can start an expression as a cast operand
    return after.k !== 'op' || ['(', '-', '+', '!', '~', '*', '&'].includes(after.v);
  }

  private postfix(): Expr {
    let e = this.primary();
    for (;;) {
      const t = this.peek();
      if (t.k !== 'op') break;
      if (t.v === '(') {
        this.next();
        const args: Expr[] = [];
        if (!this.is(')')) {
          do args.push(this.assignment()); while (this.eat(','));
        }
        this.expect(')', 'to close the function call');
        e = { k: 'call', callee: e, args, line: t.line };
      } else if (t.v === '[') {
        this.next();
        const index = this.expression();
        this.expect(']', 'to close the array index');
        e = { k: 'index', obj: e, index, line: t.line };
      } else if (t.v === '.' || t.v === '->') {
        this.next();
        const name = this.ident('a member name').v;
        e = { k: 'member', obj: e, name, line: t.line };
      } else if (t.v === '::') {
        this.next();
        const name = this.ident('a name').v;
        if (e.k === 'id') e = { k: 'id', name: e.name + '::' + name, line: e.line, col: e.col };
        else e = { k: 'member', obj: e, name, line: t.line };
      } else if (t.v === '++' || t.v === '--') {
        this.next();
        if (!isLValue(e)) throw new CompileError(`lvalue required as operand of ${t.v}`, t.line, t.col);
        e = { k: 'incdec', op: t.v, prefix: false, e, line: t.line };
      } else break;
    }
    return e;
  }

  private primary(): Expr {
    const t = this.peek();
    switch (t.k) {
      case 'num':
        this.next();
        return { k: 'num', v: t.num!, isFloat: !!t.isFloat, suffix: t.suffix ?? '', line: t.line };
      case 'str':
        this.next();
        return { k: 'str', v: t.v, line: t.line };
      case 'char':
        this.next();
        return { k: 'char', v: t.num!, line: t.line };
      case 'id': {
        if (t.v === 'true' || t.v === 'false') {
          this.next();
          return { k: 'bool', v: t.v === 'true', line: t.line };
        }
        if (t.v === 'nullptr' || t.v === 'NULL') {
          this.next();
          return { k: 'num', v: 0, isFloat: false, suffix: '', line: t.line };
        }
        // functional casts: int(x), float(x), String(x)
        if ((PRIM_WORDS.has(t.v) || this.types.has(t.v)) && this.is('(', 1)) {
          this.next();
          return { k: 'id', name: t.v, line: t.line, col: t.col };
        }
        if (['if', 'else', 'for', 'while', 'return', 'int', 'void'].includes(t.v)) {
          throw new CompileError(`expected an expression before '${t.v}'`, t.line, t.col);
        }
        this.next();
        return { k: 'id', name: t.v, line: t.line, col: t.col };
      }
      case 'op':
        if (t.v === '(') {
          this.next();
          const e = this.expression();
          this.expect(')', 'to close the parentheses');
          return e;
        }
        if (t.v === '{') return this.initList();
        break;
    }
    throw new CompileError(`expected an expression before ${describe(t)}`, t.line, t.col);
  }
}

function isLValue(e: Expr): boolean {
  return e.k === 'id' || e.k === 'index' || e.k === 'member' || e.k === 'deref';
}

function describe(t: Token): string {
  if (t.k === 'eof') return 'end of file';
  if (t.k === 'str') return 'string constant';
  if (t.k === 'num') return `numeric constant '${t.v}'`;
  return `'${t.v}'`;
}

function normalizeType(words: string[], unsigned: boolean | null): string {
  const w = words.join(' ');
  let base: string;
  switch (w) {
    case '': base = 'int'; break;
    case 'long int': base = 'long'; break;
    case 'short int': base = 'short'; break;
    case 'long long int': base = 'long long'; break;
    case 'long double': base = 'double'; break;
    default: base = w;
  }
  if (unsigned === true) {
    if (base === 'char') return 'unsigned char';
    return 'unsigned ' + base;
  }
  if (unsigned === false && base === 'char') return 'signed char';
  return base;
}
