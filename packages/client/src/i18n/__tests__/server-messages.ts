import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseSync } from 'vite';

/*
 * Every sentence the server can send a user as an error or a warning, read from its source. `Business ${name} is unbalanced` becomes the template `Business {0} is unbalanced`.
 */

export interface ServerMessage {
  template: string;
  file: string;
}

/** Modules whose errors go to another program (a scraper, a mail gateway, an AI agent), not here. */
const OTHER_AUDIENCES = ['agent', 'email-ingestion', 'scraper-ingestion'].map(
  name => `server/src/modules/${name}/`,
);

const SKIPPED_FOLDERS = new Set(['__tests__', '__generated__', 'typeDefs']);
/** Tests, and the readers of tax files: the app only writes those. */
const SKIPPED_FILES = /\.(test|spec|d)\.ts$|^(parse|response)\b/;

/**
 * Where the messages are. The rest of the server's source is startup, jobs, seeds and logging; the
 * payroll engine and the generators of tax files hand theirs to the server, which passes them on.
 */
const FOLDERS = [
  'server/src/modules',
  'server/src/shared',
  'israeli-payroll/src',
  'israeli-payroll-forms/src',
  'masav-generator/src',
  'opcn1214-generator/src',
  'tax-form-pdf/src',
  'pcn874-generator/src',
  'shaam6111-generator/src',
];

/** Lists the server collects messages in before sending them. */
const MESSAGE_LIST = /(errors|warnings|issues|problems|failures|reasons)$/i;
const MESSAGE_FIELD = /^(message|errorMessage|reason|warning|summary|subject)$/;
const MESSAGE_VARIABLE = /(^m|M)essage$/;
/** A parameter that makes its function one that passes a message on: `badInput(message)`. */
const MESSAGE_PARAMETER = /^(message|reason)$/;
/** Functions that return a message, or words that go into one: `describeDisposal`. */
const MESSAGE_FUNCTION = /^(describe|explain)[A-Z]|(Message|Reason|Warning|Problem|Issue|Note)$/;
/** Callbacks a validator reports through. */
const MESSAGE_CALLBACK = 'onError';
/** More variants than this is a sentence assembled from parts, not one with an alternative or two. */
const MAX_VARIANTS = 24;

/** A value inside a sentence. Private-use, so it cannot collide with text. */
const HOLE = '\uE000';

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIPPED_FOLDERS.has(name)) {
        found.push(...sourceFiles(path));
      }
    } else if (name.endsWith('.ts') && !SKIPPED_FILES.test(name)) {
      found.push(path);
    }
  }
  return found;
}

/** A syntax node as the parser returns it (ESTree); only the fields read below are named. */
interface Node {
  type: string;
  [field: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) {
        walk(child, visit);
      }
    }
  }
}

/** The texts an expression can evaluate to, with a hole for each part only known at run time. */
function variants(node: Node, constants: Map<string, Node>, depth = 0): string[] {
  if (depth > 8) {
    return [HOLE];
  }
  const next = (child: unknown): string[] => variants(child as Node, constants, depth + 1);
  const either = (...children: unknown[]): string[] => [...new Set(children.flatMap(next))];
  const combine = (parts: string[][]): string[] => {
    let combined = [''];
    for (const part of parts) {
      const options = combined.length * part.length > MAX_VARIANTS ? [HOLE] : part;
      combined = combined.flatMap(start => options.map(end => start + end));
    }
    return combined;
  };

  switch (node.type) {
    case 'Literal':
      return [typeof node.value === 'string' ? node.value : HOLE];
    case 'TemplateLiteral': {
      const texts = (node.quasis as { value: { cooked: string } }[]).map(({ value }) => [
        value.cooked,
      ]);
      const values = (node.expressions as Node[]).map(next);
      return combine(texts.flatMap((text, index) => (values[index] ? [text, values[index]] : [text])));
    }
    case 'ConditionalExpression':
      return either(node.consequent, node.alternate);
    case 'LogicalExpression':
      return node.operator === '&&' ? next(node.right) : either(node.left, node.right);
    case 'BinaryExpression':
      return node.operator === '+' ? combine([next(node.left), next(node.right)]) : [HOLE];
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
      return next(node.expression);
    case 'Identifier': {
      const value = constants.get(node.name as string);
      return value ? next(value) : [HOLE];
    }
    default:
      return [HOLE];
  }
}

/** `const` declarations by name, to follow a message kept in one. A name declared twice is out. */
function constantsOf(program: Node): Map<string, Node> {
  const constants = new Map<string, Node>();
  const repeated = new Set<string>();
  walk(program, node => {
    if (node.type === 'VariableDeclarator' && isNode(node.init) && isNode(node.id)) {
      const name = node.id.name as string | undefined;
      if (name) {
        if (constants.has(name)) {
          repeated.add(name);
        }
        constants.set(name, node.init);
      }
    }
  });
  for (const name of repeated) {
    constants.delete(name);
  }
  return constants;
}

/** `errors` of `errors` and of `this.errors`; empty for anything else. */
function nameOf(node: unknown): string {
  if (!isNode(node)) {
    return '';
  }
  if (node.type === 'MemberExpression') {
    return nameOf(node.property);
  }
  return node.type === 'Identifier' ? (node.name as string) : '';
}

/** Which arguments of a function (or constructor) end up in a message, by function name. */
type Relays = Map<string, number[]>;

/** The parameters that are a message, or that the function puts into one it writes. */
function messageParameters(fn: Node): number[] {
  const names = (fn.params as Node[]).map(param =>
    // `constructor(readonly message: string)` wraps the name once more.
    nameOf(param.type === 'TSParameterProperty' ? param.parameter : param),
  );
  const used = new Set<string>();
  if (isNode(fn.body)) {
    walk(fn.body, node => {
      for (const expression of messageExpressions(node, new Map()).filter(isNode)) {
        if (expression.type === 'TemplateLiteral') {
          (expression.expressions as Node[]).forEach(value => used.add(nameOf(value)));
        }
      }
    });
  }
  return names.flatMap((name, index) =>
    name && (MESSAGE_PARAMETER.test(name) || used.has(name)) ? [index] : [],
  );
}

/** The functions of a file that take a message, and whether other files can call them. */
function relaysOf(program: Node): { all: Relays; exported: Relays } {
  const all: Relays = new Map();
  const exported: Relays = new Map();
  const add = (name: string, fn: unknown, isExported = false): void => {
    if (!name || !isNode(fn) || !Array.isArray(fn.params)) {
      return;
    }
    const indexes = messageParameters(fn);
    if (indexes.length > 0) {
      all.set(name, indexes);
      if (isExported) {
        exported.set(name, indexes);
      }
    }
  };
  walk(program, node => {
    const isExported = node.type === 'ExportNamedDeclaration';
    const declaration = isExported ? node.declaration : node;
    if (!isNode(declaration)) {
      return;
    }
    if (declaration.type === 'FunctionDeclaration') {
      add(nameOf(declaration.id), declaration, isExported);
    } else if (declaration.type === 'VariableDeclarator') {
      add(nameOf(declaration.id), declaration.init);
    } else if (declaration.type === 'ClassDeclaration') {
      const members = (declaration.body as { body: Node[] }).body;
      const constructor = members.find(member => member.kind === 'constructor');
      add(nameOf(declaration.id), constructor?.value, isExported);
    } else if (declaration.type === 'MethodDefinition' && declaration.kind === 'method') {
      add(nameOf(declaration.key), declaration.value);
    }
  });
  return { all, exported };
}

/** What a function returns, not counting the functions inside it. */
function returned(fn: Node): Node[] {
  if (isNode(fn.body) && fn.body.type !== 'BlockStatement') {
    return [fn.body];
  }
  const results: Node[] = [];
  const visit = (node: Node): void => {
    if (node.type === 'ReturnStatement' && isNode(node.argument)) {
      results.push(node.argument);
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child) && !/Function/.test(child.type)) {
          visit(child);
        }
      }
    }
  };
  if (isNode(fn.body)) {
    visit(fn.body);
  }
  return results;
}

/** The expressions that become a message for the user, or part of one. */
function messageExpressions(node: Node, relays: Relays): unknown[] {
  switch (node.type) {
    case 'NewExpression':
    case 'CallExpression': {
      const name = nameOf(node.callee);
      const args = node.arguments as Node[];
      if (relays.has(name)) {
        return relays.get(name)!.map(index => args[index]);
      }
      if (node.type === 'NewExpression') {
        return /Error$/.test(name) ? args.slice(0, 1) : [];
      }
      const list = isNode(node.callee) ? nameOf(node.callee.object) : '';
      const isCollected = (name === 'add' || name === 'push') && MESSAGE_LIST.test(list);
      return isCollected || name === MESSAGE_CALLBACK ? args : [];
    }
    case 'Property':
      return MESSAGE_FIELD.test(nameOf(node.key)) ? [node.value] : [];
    case 'AssignmentExpression':
      return MESSAGE_VARIABLE.test(nameOf(node.left)) ? [node.right] : [];
    case 'FunctionDeclaration':
      return MESSAGE_FUNCTION.test(nameOf(node.id)) ? returned(node) : [];
    case 'VariableDeclarator': {
      const name = nameOf(node.id);
      if (isNode(node.init) && node.init.type === 'ArrowFunctionExpression') {
        return MESSAGE_FUNCTION.test(name) ? returned(node.init) : [];
      }
      return MESSAGE_VARIABLE.test(name) ? [node.init] : [];
    }
    default:
      return [];
  }
}

/** Holes become `{0}`, `{1}`, …; two in a row cannot be told apart, so they are one. */
function toTemplate(text: string): string {
  let index = 0;
  return text.replace(new RegExp(`${HOLE}+`, 'g'), () => `{${index++}}`).trim();
}

const count = (text: string, letters: RegExp): number => text.match(letters)?.length ?? 0;

/** Something to translate: English words beyond the values. A Hebrew message may quote some. */
function isSentence(template: string): boolean {
  const words = template.replace(/\{\d+\}/g, ' ');
  return (
    // Two words, or one written as a sentence: "Unauthorized", not `serialNumber` or `date`.
    (/[a-z]{2,}/i.test(words) && (/\S\s+\S/.test(template) || /^[A-Z][a-z]+\.?$/.test(template))) &&
    count(words, /[a-z]/gi) > count(words, /[\u05D0-\u05EA]/g)
  );
}

/** What GraphQL Yoga answers in place of an error that was not meant for the user. */
const MASKED: ServerMessage = { template: 'Unexpected error.', file: 'graphql-yoga' };

/** @param packages the monorepo's `packages` folder */
export function serverMessages(packages: string): ServerMessage[] {
  const files = FOLDERS.flatMap(folder => sourceFiles(join(packages, folder)))
    .map(path => ({ path, file: relative(packages, path) }))
    .filter(({ file }) => !OTHER_AUDIENCES.some(folder => file.startsWith(folder)))
    .map(({ path, file }) => {
      const program = parseSync(path, readFileSync(path, 'utf8')).program as unknown as Node;
      return { file, program, relays: relaysOf(program) };
    });
  const shared: Relays = new Map(files.flatMap(({ relays }) => [...relays.exported]));

  const found = new Map([[MASKED.template, MASKED]]);
  for (const { file, program, relays } of files) {
    const constants = constantsOf(program);
    const known: Relays = new Map([...shared, ...relays.all]);
    walk(program, node => {
      for (const expression of messageExpressions(node, known).filter(isNode)) {
        for (const variant of variants(expression, constants)) {
          const template = toTemplate(variant);
          if (isSentence(template) && !found.has(template)) {
            found.set(template, { template, file });
          }
        }
      }
    });
  }
  return [...found.values()];
}
