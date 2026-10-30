// AST for the C++ subset used in TAC 348 sketches.

export interface TypeSpec {
  /** normalized base name: 'int', 'unsigned long', 'float', 'String', 'Servo', an enum name... */
  base: string;
  isConst: boolean;
  isStatic: boolean;
  ptr: number;
  ref: boolean;
  line: number;
}

export type Expr =
  | { k: 'num'; v: number; isFloat: boolean; suffix: string; line: number }
  | { k: 'str'; v: string; line: number }
  | { k: 'char'; v: number; line: number }
  | { k: 'bool'; v: boolean; line: number }
  | { k: 'id'; name: string; line: number; col: number }
  | { k: 'bin'; op: string; l: Expr; r: Expr; line: number }
  | { k: 'logic'; op: '&&' | '||'; l: Expr; r: Expr; line: number }
  | { k: 'assign'; op: string; target: Expr; value: Expr; line: number }
  | { k: 'unary'; op: '-' | '+' | '!' | '~'; e: Expr; line: number }
  | { k: 'incdec'; op: '++' | '--'; prefix: boolean; e: Expr; line: number }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; line: number }
  | { k: 'call'; callee: Expr; args: Expr[]; line: number }
  | { k: 'member'; obj: Expr; name: string; line: number }
  | { k: 'index'; obj: Expr; index: Expr; line: number }
  | { k: 'cast'; ty: TypeSpec; e: Expr; line: number }
  | { k: 'sizeof'; ty?: TypeSpec; e?: Expr; line: number }
  | { k: 'init'; items: Expr[]; line: number }
  | { k: 'addr'; e: Expr; line: number }
  | { k: 'deref'; e: Expr; line: number }
  | { k: 'comma'; items: Expr[]; line: number };

export interface VarDecl {
  name: string;
  ty: TypeSpec;
  dims: (Expr | null)[];
  init?: Expr;
  ctorArgs?: Expr[];
  line: number;
  col: number;
}

export type Stmt =
  | { k: 'block'; body: Stmt[]; line: number }
  | { k: 'decl'; decls: VarDecl[]; line: number }
  | { k: 'expr'; e: Expr; line: number }
  | { k: 'if'; c: Expr; then: Stmt; else?: Stmt; line: number }
  | { k: 'while'; c: Expr; body: Stmt; line: number }
  | { k: 'do'; body: Stmt; c: Expr; line: number }
  | { k: 'for'; init?: Stmt; c?: Expr; step?: Expr; body: Stmt; line: number }
  | { k: 'switch'; e: Expr; cases: { test?: Expr; body: Stmt[]; line: number }[]; line: number }
  | { k: 'break'; line: number }
  | { k: 'continue'; line: number }
  | { k: 'return'; e?: Expr; line: number }
  | { k: 'empty'; line: number }
  | { k: 'enumdecl'; def: EnumDef; line: number };

export interface Param {
  name: string;
  ty: TypeSpec;
  isArray: boolean;
  def?: Expr;
}

export interface FuncDef {
  k: 'func';
  name: string;
  ret: TypeSpec;
  params: Param[];
  body: Extract<Stmt, { k: 'block' }> | null; // null = prototype
  line: number;
  endLine: number;
}

export interface EnumDef {
  k: 'enum';
  name: string;
  members: { name: string; value?: Expr; line: number }[];
  line: number;
}

export interface StructDef {
  k: 'struct';
  name: string;
  fields: VarDecl[];
  line: number;
}

export type TopLevel =
  | FuncDef
  | EnumDef
  | StructDef
  | { k: 'globals'; decl: Extract<Stmt, { k: 'decl' }>; line: number }
  | { k: 'macro'; name: string; args: Expr[]; line: number };

export interface Program {
  items: TopLevel[];
  includes: { name: string; line: number }[];
}
