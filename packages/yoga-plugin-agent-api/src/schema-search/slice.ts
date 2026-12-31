import {
  astFromValue,
  getNamedType,
  isCompositeType,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isLeafType,
  isObjectType,
  isRequiredArgument,
  isRequiredInputField,
  isScalarType,
  isSpecifiedScalarType,
  isUnionType,
  print,
  type ConstDirectiveNode,
  type GraphQLArgument,
  type GraphQLField,
  type GraphQLInputField,
  type GraphQLInterfaceType,
  type GraphQLNamedType,
  type GraphQLObjectType,
  type GraphQLSchema,
  type ValueNode,
} from 'graphql';
import type { SchemaGraph } from './graph.js';

/** Something a slice is asked to show. */
export type SliceHit =
  | { kind: 'field'; typeName: string; fieldName: string }
  | { kind: 'inputField'; typeName: string; fieldName: string }
  | { kind: 'enumValue'; typeName: string; valueName: string }
  | { kind: 'type'; typeName: string };

export interface SliceOptions {
  /** Upper bound for the slice, in characters of SDL. The first hit is included even if larger. */
  budget: number;
  /** Fields shown for a type that is shown in full. */
  maxFields?: number;
  /** Applied directives worth printing (`deprecated` is always printed). */
  printedDirectives?: ReadonlySet<string>;
  /** Spend what is left of the budget on the types the hits return. Default true. */
  deepen?: boolean;
  /**
   * How many of the leading hits were asked for by name. They are kept past the budget (as names
   * and types, up to `PINNED_CEILING`): leaving out the one definition a caller named makes it
   * ask again.
   */
  pinned?: number;
  /**
   * Coordinates of fields that are described next to the slice (the root field of a ready-made
   * operation given with it): they are printed with a sentence, not with the whole description.
   */
  summarized?: ReadonlySet<string>;
  /**
   * How many hits after the pinned ones are the best match of an intent each. They are kept up
   * to `LEADING_OVERRUN` times the budget: every need a caller listed gets its answer before any
   * gets a second one.
   */
  leading?: number;
}

/**
 * How much a slice says, from most to least:
 * - `normal`: every definition with its description.
 * - `call`: what is needed to call the hits. Arguments and input fields keep a sentence each;
 *   returned types lose their descriptions and the fields that only lead to a stub.
 * - `terse`: the same definitions as `call`, as names and types only.
 */
export type SliceForm = 'normal' | 'call' | 'terse';

/** What definitions asked for by name may take together, whatever the budget. */
const PINNED_CEILING = 30_000;
/**
 * How far over the budget a slice may go to keep what a caller needs: the first hit with the
 * meaning of its arguments, and the best match of each further intent.
 */
const LEADING_OVERRUN = 1.5;
/** Names listed where a type is shown without some of its fields. */
const MORE_NAMES = 12;
/** The same in the `call` form, for a type that is only context. */
const MORE_NAMES_TIGHT = 5;
/** Values shown of an enum that is only context. The rest are a coordinate lookup away. */
const CONTEXT_ENUM_VALUES = 24;

export interface Slice {
  sdl: string;
  included: SliceHit[];
  omitted: SliceHit[];
  /** How much the slice says about each definition. */
  form: SliceForm;
}

/** A type with this many fields or fewer is a wrapper (a page, a result union member): look through it. */
const TRANSPARENT_FIELDS = 4;
const MAX_EXPAND_DEPTH = 2;
const MAX_INPUT_DEPTH = 2;
const IDENTITY_FIELDS = ['id', 'name'];

interface TypeEntry {
  /** Fields, input fields or enum values to print. Scalars and unions have none. */
  members: Set<string>;
  /** Members the search matched: they keep their full description. */
  hitMembers: Set<string>;
  /** Fields printed with every argument (others print the required ones only). */
  allArgs: Set<string>;
  hit: boolean;
  /** Whether an input type or enum was added with all of its members. */
  full: boolean;
}

class Selection {
  readonly types = new Map<string, TypeEntry>();
  /** Types shown as a stub that could be shown in full if the budget allows, nearest first. */
  readonly deepenQueue: string[] = [];

  clone(): Selection {
    const copy = new Selection();
    for (const [name, entry] of this.types) {
      copy.types.set(name, {
        members: new Set(entry.members),
        hitMembers: new Set(entry.hitMembers),
        allArgs: new Set(entry.allArgs),
        hit: entry.hit,
        full: entry.full,
      });
    }
    copy.deepenQueue.push(...this.deepenQueue);
    return copy;
  }

  entry(typeName: string): TypeEntry {
    let entry = this.types.get(typeName);
    if (!entry) {
      entry = {
        members: new Set(),
        hitMembers: new Set(),
        allArgs: new Set(),
        hit: false,
        full: false,
      };
      this.types.set(typeName, entry);
    }
    return entry;
  }
}

/**
 * Builds the smallest schema document that lets a client write an operation for each hit:
 * the hit itself, a path to it from a root field, and a definition for every type that path
 * mentions. The result parses on its own, and everything in it exists in the full schema with the
 * same type, so an operation that is valid against the slice is valid against the schema.
 */
export function buildSlice(
  schema: GraphQLSchema,
  graph: SchemaGraph,
  hits: readonly SliceHit[],
  options: SliceOptions,
): Slice {
  const slicer = new Slicer(schema, graph, options);
  return slicer.build(hits);
}

class Slicer {
  private selection = new Selection();
  /** The form the first hit fitted in. Later hits are printed in it, or left out. */
  private form: SliceForm = 'normal';
  private readonly maxFields: number;
  private readonly printedDirectives: ReadonlySet<string>;

  constructor(
    private readonly schema: GraphQLSchema,
    private readonly graph: SchemaGraph,
    private readonly options: SliceOptions,
  ) {
    this.maxFields = options.maxFields ?? 60;
    this.printedDirectives = options.printedDirectives ?? new Set();
  }

  build(hits: readonly SliceHit[]): Slice {
    const included: SliceHit[] = [];
    const omitted: SliceHit[] = [];
    let sdl = '';
    let misses = 0;

    const pinned = this.options.pinned ?? 0;
    const leading = pinned + (this.options.leading ?? 0);
    for (const [index, hit] of hits.entries()) {
      const isPinned = index < pinned;
      const isLeading = !isPinned && index < leading;
      if (misses >= 3 && !isPinned && !isLeading) {
        omitted.push(hit);
        continue;
      }
      const before = this.selection;
      this.selection = before.clone();
      if (!this.addHit(hit)) {
        this.selection = before;
        omitted.push(hit);
        continue;
      }
      // The first hit is kept whatever it costs, and it settles how much the slice says. A later
      // hit that does not fit next to it is left out and reported: what the fields mean is worth
      // more to a caller than a longer list of bare names, and the caller can ask for what was
      // left out. Only a hit the caller named, or the best match of another intent, may make
      // room for itself by having the whole slice say less.
      let candidate: string | null;
      if (included.length === 0) {
        candidate = this.printFirst();
      } else {
        candidate = this.printWithinBudget();
        if (candidate === null && (isPinned || isLeading)) {
          candidate = this.printForced(isPinned);
        }
      }
      if (candidate === null) {
        this.selection = before;
        omitted.push(hit);
        misses += isPinned || isLeading ? 0 : 1;
        continue;
      }
      sdl = candidate;
      included.push(hit);
    }

    // Only a slice that has room for descriptions has room for more types.
    if (included.length > 0 && this.options.deepen !== false && this.form === 'normal') {
      sdl = this.deepen(sdl);
    }
    return { sdl, included, omitted, form: this.form };
  }

  /** Shows the types the hits return in full, nearest first, for as long as the budget lasts. */
  private deepen(current: string): string {
    let sdl = current;
    let failures = 0;
    // Only what the hits themselves return: showing a type in full queues the types its fields
    // return in turn, and following those spends the whole budget on every search, on types two
    // steps away from what was asked.
    const queue = [...this.selection.deepenQueue];
    for (let index = 0; index < queue.length && failures < 4; index += 1) {
      const typeName = queue[index]!;
      const type = this.schema.getType(typeName);
      if (!type || !isCompositeType(type)) {
        continue;
      }
      const before = this.selection;
      this.selection = before.clone();
      // A wrapper (a page, a result union) says nothing by itself: it is looked through.
      this.expand(type, this.isTransparent(type) ? 0 : MAX_EXPAND_DEPTH, false);
      const candidate = this.printWithinBudget();
      if (candidate === null) {
        this.selection = before;
        failures += 1;
      } else {
        sdl = candidate;
      }
    }
    return sdl;
  }

  /**
   * The first hit as text, in the fullest form that fits: with every description inside the
   * budget, else with what a caller needs to call it if that stays near the budget, else as
   * names and types, which is the least a slice can say and is given however long it is.
   */
  private printFirst(): string {
    const { budget } = this.options;
    const normal = this.print('normal');
    if (normal.length <= budget) {
      this.form = 'normal';
      return normal;
    }
    const call = this.print('call');
    if (call.length <= budget * LEADING_OVERRUN) {
      this.form = 'call';
      return call;
    }
    this.form = 'terse';
    return this.print('terse');
  }

  /**
   * The slice with a hit that must not be left out: one the caller named, or the best match of an
   * intent. It says less before it takes more room. Without descriptions of what is returned it
   * may go some way over the budget, because what an argument means is what a caller cannot
   * guess; after that it is names and types, which a named definition gets however long it is.
   */
  private printForced(isPinned: boolean): string | null {
    const { budget } = this.options;
    if (this.form !== 'terse') {
      const call = this.print('call');
      if (call.length <= budget * LEADING_OVERRUN) {
        this.form = 'call';
        return call;
      }
    }
    const terse = this.print('terse');
    if (terse.length <= (isPinned ? PINNED_CEILING : budget * LEADING_OVERRUN)) {
      this.form = 'terse';
      return terse;
    }
    return null;
  }

  /** The slice as text in the form the first hit settled, if it fits the budget. */
  private printWithinBudget(): string | null {
    const text = this.print(this.form);
    return text.length <= this.options.budget ? text : null;
  }

  // ---------------------------------------------------------------- selection

  private addHit(hit: SliceHit): boolean {
    const type = this.schema.getType(hit.typeName);
    if (!type || !this.graph.visibleTypes.has(type.name)) {
      return false;
    }
    switch (hit.kind) {
      case 'field': {
        if (!(isObjectType(type) || isInterfaceType(type))) {
          return false;
        }
        const field = type.getFields()[hit.fieldName];
        if (!field || !this.graph.isFieldVisible(type.name, field.name)) {
          return false;
        }
        this.ensurePath(type.name);
        this.selectField(type, field, { allArgs: true, hit: true });
        const returned = getNamedType(field.type);
        if (isCompositeType(returned)) {
          // A field that comes with a ready-made operation shows what it returns by that
          // operation's selection. What the slice adds is what a caller can send: the returned
          // type waits for room, behind the meaning of the arguments.
          const described = this.options.summarized?.has(`${type.name}.${field.name}`) ?? false;
          if (!described && (this.graph.isRootType(type.name) || this.isTransparent(returned))) {
            this.expand(returned, 0, false);
          } else {
            this.queueForDeepening(returned.name);
          }
        }
        return true;
      }
      case 'type': {
        if (isCompositeType(type)) {
          this.ensurePath(type.name);
          this.expand(type, 0, true);
        } else if (isInputObjectType(type)) {
          this.includeInput(type, 0);
          this.selection.entry(type.name).hit = true;
          this.ensureUsage(type.name, new Set());
        } else {
          this.includeLeaf(type);
          this.selection.entry(type.name).hit = true;
          this.ensureUsage(type.name, new Set());
        }
        return true;
      }
      case 'inputField': {
        if (!isInputObjectType(type) || !type.getFields()[hit.fieldName]) {
          return false;
        }
        this.includeInput(type, 0);
        const entry = this.selection.entry(type.name);
        entry.members.add(hit.fieldName);
        entry.hitMembers.add(hit.fieldName);
        this.defineInputFieldType(type.getFields()[hit.fieldName]!, 0);
        this.ensureUsage(type.name, new Set());
        return true;
      }
      case 'enumValue': {
        if (!isEnumType(type) || !type.getValue(hit.valueName)) {
          return false;
        }
        this.includeLeaf(type);
        this.selection.entry(type.name).hitMembers.add(hit.valueName);
        this.ensureUsage(type.name, new Set());
        return true;
      }
    }
  }

  /**
   * The fields a slice may show of a type. One with none left keeps its first, because a type
   * without fields is not valid SDL. Not a root type: there the field would be an operation.
   */
  private fieldsOf(
    type: GraphQLObjectType | GraphQLInterfaceType,
  ): GraphQLField<unknown, unknown>[] {
    const all = Object.values(type.getFields());
    const visible = all.filter(field => this.graph.isFieldVisible(type.name, field.name));
    return visible.length || this.graph.isRootType(type.name) ? visible : all.slice(0, 1);
  }

  private isTransparent(type: GraphQLNamedType): boolean {
    if (isUnionType(type)) {
      return true;
    }
    return (
      (isObjectType(type) || isInterfaceType(type)) &&
      Object.keys(type.getFields()).length <= TRANSPARENT_FIELDS
    );
  }

  private queueForDeepening(typeName: string): void {
    if (!this.selection.deepenQueue.includes(typeName)) {
      this.selection.deepenQueue.push(typeName);
    }
  }

  /** Adds the fields that lead from a root type down to `typeName`. */
  private ensurePath(typeName: string): void {
    for (const step of this.graph.pathTo.get(typeName) ?? []) {
      const parent = this.schema.getType(step.typeName);
      if (!parent || !(isObjectType(parent) || isInterfaceType(parent))) {
        continue;
      }
      const field = parent.getFields()[step.fieldName];
      if (field) {
        this.selectField(parent, field, {
          allArgs: this.graph.isRootType(parent.name),
          hit: false,
        });
      }
    }
    this.selection.entry(typeName);
  }

  /** Shows where an input type, enum or scalar is used, up to the root field that takes it. */
  private ensureUsage(typeName: string, seen: Set<string>): void {
    if (seen.has(typeName)) {
      return;
    }
    seen.add(typeName);
    const usage = this.graph.usage.get(typeName);
    if (!usage) {
      return;
    }
    if (usage.kind === 'inputField') {
      const input = this.schema.getType(usage.inputTypeName);
      if (input && isInputObjectType(input)) {
        this.includeInput(input, 0);
        this.ensureUsage(input.name, seen);
      }
      return;
    }
    const parent = this.schema.getType(usage.typeName);
    if (!parent || !(isObjectType(parent) || isInterfaceType(parent))) {
      return;
    }
    const field = parent.getFields()[usage.fieldName];
    if (field && this.graph.isFieldVisible(parent.name, field.name)) {
      this.ensurePath(parent.name);
      this.selectField(parent, field, { allArgs: true, hit: false });
    }
  }

  private selectField(
    parent: GraphQLNamedType,
    field: GraphQLField<unknown, unknown>,
    how: { allArgs: boolean; hit: boolean },
  ): void {
    const entry = this.selection.entry(parent.name);
    entry.members.add(field.name);
    if (how.hit) {
      entry.hitMembers.add(field.name);
    }
    if (how.allArgs) {
      entry.allArgs.add(field.name);
    }
    // What a caller sends is spelled out for the fields it calls: a hit, and any root field. The
    // filter of a field nested in a returned type (`Business.charges(filter:)`) is not what was
    // asked about, and one such argument can bring in more than the hit itself: its input type is
    // defined with what a caller must send, and names the rest.
    const inputDepth = how.hit || this.graph.isRootType(parent.name) ? 0 : MAX_INPUT_DEPTH + 1;
    for (const arg of field.args) {
      if (!arg.deprecationReason && (how.allArgs || isRequiredArgument(arg))) {
        this.defineInputType(getNamedType(arg.type), inputDepth);
      }
    }
    // A printed directive is defined in the slice, so the types of its arguments have to be too.
    for (const applied of field.astNode?.directives ?? []) {
      if (this.printedDirectives.has(applied.name.value)) {
        for (const arg of this.schema.getDirective(applied.name.value)?.args ?? []) {
          this.defineInputType(getNamedType(arg.type), 0);
        }
      }
    }
    const returned = getNamedType(field.type);
    if (isLeafType(returned)) {
      this.includeLeaf(returned);
    } else {
      this.stub(returned);
    }
  }

  /** Defines a type the slice mentions, with only the fields that identify it. */
  private stub(type: GraphQLNamedType): void {
    if (this.selection.types.has(type.name)) {
      return;
    }
    this.selection.entry(type.name);
    if (isUnionType(type)) {
      for (const member of type.getTypes()) {
        this.stub(member);
      }
      return;
    }
    if (!(isObjectType(type) || isInterfaceType(type))) {
      return;
    }
    const fields = this.fieldsOf(type);
    const usable = fields.filter(field => !field.deprecationReason);
    const leaves = usable.filter(field => isLeafType(getNamedType(field.type)));
    const identity = leaves.filter(field => IDENTITY_FIELDS.includes(field.name));
    // A small type costs less whole than as a stub with a note: an amount is its number and its
    // currency, and half of it is no use.
    const chosen =
      this.isTransparent(type) && leaves.length
        ? leaves
        : identity.length
          ? identity
          : [leaves[0] ?? usable[0] ?? fields[0]];
    for (const field of chosen) {
      if (field) {
        this.selectField(type, field, { allArgs: false, hit: false });
      }
    }
  }

  /** Shows a type with its fields (up to the cap), and looks through small wrapper types. */
  private expand(type: GraphQLNamedType, depth: number, hit: boolean): void {
    const entry = this.selection.entry(type.name);
    entry.hit ||= hit;
    if (isUnionType(type)) {
      for (const member of type.getTypes()) {
        if (depth < MAX_EXPAND_DEPTH) {
          this.expand(member, depth + 1, false);
        } else {
          this.stub(member);
        }
      }
      return;
    }
    if (!(isObjectType(type) || isInterfaceType(type))) {
      return;
    }
    // A type asked for as a type shows what a field hit could show, and no more.
    const fields = this.fieldsOf(type).filter(
      field => !field.deprecationReason || entry.hitMembers.has(field.name),
    );
    const transparent = this.isTransparent(type);
    for (const field of fields.slice(0, this.maxFields)) {
      this.selectField(type, field, { allArgs: true, hit: false });
      const returned = getNamedType(field.type);
      if (!isCompositeType(returned) || returned.name === type.name) {
        continue;
      }
      if (transparent && depth < MAX_EXPAND_DEPTH) {
        this.expand(returned, depth + 1, false);
      } else {
        this.queueForDeepening(returned.name);
      }
    }
  }

  private includeLeaf(type: GraphQLNamedType): void {
    if (isScalarType(type) && isSpecifiedScalarType(type)) {
      return;
    }
    const entry = this.selection.entry(type.name);
    if (isEnumType(type) && !entry.full) {
      entry.full = true;
      for (const value of type.getValues()) {
        entry.members.add(value.name);
      }
    }
  }

  private defineInputType(type: GraphQLNamedType, depth: number): void {
    if (isInputObjectType(type)) {
      this.includeInput(type, depth);
    } else {
      this.includeLeaf(type);
    }
  }

  private defineInputFieldType(field: GraphQLInputField, depth: number): void {
    this.defineInputType(getNamedType(field.type), depth + 1);
  }

  /** An input type with all its fields; deep inside another input, only what a caller must send. */
  private includeInput(type: GraphQLNamedType, depth: number): void {
    if (!isInputObjectType(type)) {
      return;
    }
    const known = this.selection.types.get(type.name);
    const wantFull = depth <= MAX_INPUT_DEPTH;
    if (known && (known.full || !wantFull)) {
      return;
    }
    const entry = this.selection.entry(type.name);
    // A deprecated input field is not offered: it is shown only to a caller that names it. An
    // input type with nothing else keeps its fields, or it could not be printed.
    const all = Object.values(type.getFields());
    const current = all.filter(field => !field.deprecationReason);
    const fields = current.length ? current : all;
    let chosen: GraphQLInputField[];
    if (wantFull) {
      entry.full = fields.length <= this.maxFields;
      // The cap never drops a field a caller must send: without it no value of the type is valid.
      chosen = fields.filter(
        (field, index) => index < this.maxFields || isRequiredInputField(field),
      );
    } else {
      const required = fields.filter(isRequiredInputField);
      chosen = required.length ? required : fields.slice(0, 1);
    }
    for (const field of chosen) {
      entry.members.add(field.name);
    }
    for (const field of chosen) {
      this.defineInputFieldType(field, depth);
    }
  }

  /**
   * A type lists the interfaces the slice contains, so it has to have the fields they are shown
   * with. Selecting those fields, rather than only printing them, also defines what the
   * implementer's own field returns when that is narrower than the interface's
   * (`Invoice.issuer: Business` for `Document.issuer: FinancialEntity`).
   */
  private inheritInterfaceFields(): void {
    for (let changed = true; changed;) {
      changed = false;
      // A copy: the pass adds types to the selection it is walking.
      const selected = [...this.selection.types];
      for (const [name, entry] of selected) {
        const type = this.schema.getType(name);
        if (!type || !(isObjectType(type) || isInterfaceType(type))) {
          continue;
        }
        for (const implemented of type.getInterfaces()) {
          for (const fieldName of this.selection.types.get(implemented.name)?.members ?? []) {
            const field = type.getFields()[fieldName];
            if (field && !entry.members.has(fieldName)) {
              this.selectField(type, field, { allArgs: false, hit: false });
              changed = true;
            }
          }
        }
      }
    }
  }

  // ----------------------------------------------------------------- printing

  private print(mode: SliceForm): string {
    this.inheritInterfaceFields();
    const blocks: string[] = [];
    const names = [...this.selection.types.keys()];
    const ordered = [
      ...this.graph.rootTypeNames.filter(name => this.selection.types.has(name)),
      ...names.filter(name => !this.graph.isRootType(name)),
    ];
    const kept = mode === 'normal' ? null : this.reachableWithoutStubFields();
    const usedDirectives = new Set<string>();
    for (const name of ordered) {
      const type = this.schema.getType(name);
      if (type && (!kept || kept.has(name))) {
        blocks.push(this.printType(type, this.selection.types.get(name)!, mode, usedDirectives));
      }
    }
    for (const name of usedDirectives) {
      const directive = this.schema.getDirective(name);
      if (directive && name !== 'deprecated') {
        const args = directive.args.length
          ? `(${directive.args.map(arg => this.printInputValue(arg)).join(', ')})`
          : '';
        const repeatable = directive.isRepeatable ? ' repeatable' : '';
        blocks.push(`directive @${name}${args}${repeatable} on ${directive.locations.join(' | ')}`);
      }
    }
    return blocks.join('\n\n');
  }

  /**
   * The fields of a type the `call` and `terse` forms leave out: those that lead only to a stub,
   * a type shown with its identity and little else. A caller that wants what is behind one looks
   * the type up; until then the stub and the field cost more than they say.
   */
  private stubFields(type: GraphQLObjectType | GraphQLInterfaceType): Set<string> {
    const hidden = new Set<string>();
    const entry = this.selection.types.get(type.name);
    if (!entry || entry.hit || this.graph.isRootType(type.name) || this.isTransparent(type)) {
      return hidden;
    }
    const interfaces = type.getInterfaces().filter(i => this.selection.types.has(i.name));
    for (const field of Object.values(type.getFields())) {
      if (entry.hitMembers.has(field.name)) {
        continue;
      }
      // An implementer shows what its interfaces show, so the interface decides for both.
      const declaring = interfaces.filter(i => i.getFields()[field.name]);
      if (declaring.length) {
        if (declaring.every(i => this.stubFields(i).has(field.name))) {
          hidden.add(field.name);
        }
        continue;
      }
      const returned = getNamedType(field.type);
      if (returned.name !== type.name && this.leadsOnlyToStubs(returned, new Set())) {
        hidden.add(field.name);
      }
    }
    // A type with no fields is not valid SDL: one that would lose them all keeps its first.
    const shown = new Set(entry.members);
    for (const implemented of interfaces) {
      this.selection.types.get(implemented.name)!.members.forEach(member => shown.add(member));
    }
    const first = Object.keys(type.getFields()).find(name => shown.has(name));
    if (first && [...shown].every(name => hidden.has(name))) {
      hidden.delete(first);
    }
    return hidden;
  }

  /**
   * Whether a returned type is shown as a stub, or is a wrapper around nothing but stubs (a page
   * of charges of which only the id is shown).
   */
  private leadsOnlyToStubs(returned: GraphQLNamedType, seen: Set<string>): boolean {
    const target = this.selection.types.get(returned.name);
    if (
      !target ||
      target.hit ||
      target.hitMembers.size > 0 ||
      !(isObjectType(returned) || isInterfaceType(returned))
    ) {
      return false;
    }
    if (!this.isTransparent(returned)) {
      return target.members.size <= IDENTITY_FIELDS.length;
    }
    if (seen.has(returned.name) || target.members.size === 0) {
      return false;
    }
    seen.add(returned.name);
    const fields = returned.getFields();
    return [...target.members].every(name => {
      const inner = fields[name] && getNamedType(fields[name].type);
      return !!inner && !isLeafType(inner) && this.leadsOnlyToStubs(inner, seen);
    });
  }

  /** The types a slice still refers to once the stub fields are gone. */
  private reachableWithoutStubFields(): Set<string> {
    const kept = new Set<string>();
    const visit = (name: string): void => {
      const entry = this.selection.types.get(name);
      const type = this.schema.getType(name);
      if (!entry || !type || kept.has(name)) {
        return;
      }
      kept.add(name);
      if (isUnionType(type)) {
        for (const member of type.getTypes()) {
          visit(member.name);
        }
      } else if (isInputObjectType(type)) {
        for (const field of Object.values(type.getFields())) {
          if (entry.members.has(field.name)) {
            visit(getNamedType(field.type).name);
          }
        }
      } else if (isObjectType(type) || isInterfaceType(type)) {
        const hidden = this.stubFields(type);
        const interfaces = type.getInterfaces().filter(i => this.selection.types.has(i.name));
        const shown = new Set(entry.members);
        for (const implemented of interfaces) {
          visit(implemented.name);
          for (const member of this.selection.types.get(implemented.name)!.members) {
            shown.add(member);
          }
        }
        for (const field of Object.values(type.getFields())) {
          if (shown.has(field.name) && !hidden.has(field.name)) {
            visit(getNamedType(field.type).name);
            for (const arg of field.args) {
              visit(getNamedType(arg.type).name);
            }
          }
        }
        if (isInterfaceType(type)) {
          for (const possible of this.schema.getPossibleTypes(type)) {
            visit(possible.name);
          }
        }
      }
    };
    for (const [name, entry] of this.selection.types) {
      if (this.graph.isRootType(name) || entry.hit || entry.hitMembers.size > 0) {
        visit(name);
      }
    }
    return kept;
  }

  private printType(
    type: GraphQLNamedType,
    entry: TypeEntry,
    mode: SliceForm,
    usedDirectives: Set<string>,
  ): string {
    const isRoot = this.graph.isRootType(type.name);
    const typeLevel: DescriptionLevel = entry.hit ? 'full' : mode === 'normal' ? 'brief' : 'none';
    const head = isRoot ? '' : describe(type.description, typeLevel, '');

    if (isScalarType(type)) {
      // A scalar's description is its format, which a caller cannot guess: always shown.
      return `${describe(type.description, 'brief', '')}scalar ${type.name}`;
    }

    if (isUnionType(type)) {
      const members = type.getTypes().filter(member => this.selection.types.has(member.name));
      return `${head}union ${type.name} = ${members.map(member => member.name).join(' | ')}`;
    }

    if (isEnumType(type)) {
      const selected = type.getValues().filter(value => entry.members.has(value.name));
      // An enum nobody asked for is context: a long one is cut, hits first.
      const isContext = !entry.hit && selected.length > CONTEXT_ENUM_VALUES;
      const values = isContext
        ? [
            ...selected.filter(value => entry.hitMembers.has(value.name)),
            ...selected.filter(value => !entry.hitMembers.has(value.name)),
          ].slice(0, CONTEXT_ENUM_VALUES)
        : selected;
      const lines = values.map(value => {
        const level: DescriptionLevel =
          entry.hitMembers.has(value.name) || entry.hit || mode === 'normal' ? 'brief' : 'none';
        const deprecated = value.deprecationReason ? ' @deprecated' : '';
        return `${describe(value.description, level, '  ')}  ${value.name}${deprecated}`;
      });
      if (values.length < selected.length) {
        lines.push(moreComment(selected.length - values.length, 'value', type.name));
      }
      return `${head}enum ${type.name} {\n${lines.join('\n')}\n}`;
    }

    if (isInputObjectType(type)) {
      const fields = Object.values(type.getFields());
      const shown = fields.filter(field => entry.members.has(field.name));
      const lines = shown.map(field => {
        // What an input field means is what a caller needs in order to send it: `call` keeps a
        // sentence of it.
        const level: DescriptionLevel =
          mode === 'call' && !entry.hitMembers.has(field.name)
            ? 'brief'
            : memberLevel(entry, field.name, mode);
        const deprecated = this.printDirectives(
          field.astNode?.directives?.filter(directive => directive.name.value === 'deprecated'),
          usedDirectives,
        );
        return `${describe(field.description, level, '  ')}  ${this.printInputValue(field)}${deprecated}`;
      });
      const rest = fields.filter(
        field => !entry.members.has(field.name) && !field.deprecationReason,
      );
      if (rest.length > 0) {
        lines.push(
          moreComment(
            rest.length,
            'field',
            type.name,
            rest.map(field => field.name),
            namesShown(entry, mode),
          ),
        );
      }
      const oneOf = type.isOneOf ? ' @oneOf' : '';
      return `${head}input ${type.name}${oneOf} {\n${lines.join('\n')}\n}`;
    }

    if (!(isObjectType(type) || isInterfaceType(type))) {
      return '';
    }

    // A type lists the interfaces the slice contains, and so must carry their fields too.
    const interfaces = type.getInterfaces().filter(i => this.selection.types.has(i.name));
    const memberNames = new Set(entry.members);
    for (const implemented of interfaces) {
      for (const name of this.selection.types.get(implemented.name)!.members) {
        memberNames.add(name);
      }
    }
    const allFields = Object.values(type.getFields());
    const visible = allFields.filter(
      field => this.graph.isFieldVisible(type.name, field.name) && !field.deprecationReason,
    );
    const hidden = mode === 'normal' ? new Set<string>() : this.stubFields(type);
    const shown = allFields.filter(field => memberNames.has(field.name) && !hidden.has(field.name));
    const lines = shown.map(field => {
      const isHit = entry.hitMembers.has(field.name);
      const level: DescriptionLevel = this.options.summarized?.has(`${type.name}.${field.name}`)
        ? 'brief'
        : isRoot && !isHit
          ? mode === 'normal' && !entry.hit
            ? 'full'
            : 'brief'
          : memberLevel(entry, field.name, mode);
      const allArgs = entry.allArgs.has(field.name);
      // An implementer has to take every argument its interface is shown with: a schema in which
      // `Business.charges` lacks an argument of `FinancialEntity.charges` is not valid.
      const inheritedArgs = new Set<string>();
      for (const implemented of interfaces) {
        if (this.selection.types.get(implemented.name)!.allArgs.has(field.name)) {
          for (const arg of implemented.getFields()[field.name]?.args ?? []) {
            inheritedArgs.add(arg.name);
          }
        }
      }
      const args = field.args.filter(
        arg =>
          !arg.deprecationReason &&
          (allArgs || inheritedArgs.has(arg.name) || isRequiredArgument(arg)),
      );
      const argLevel: DescriptionLevel = (isHit || isRoot) && mode !== 'terse' ? 'brief' : 'none';
      const directives = this.printDirectives(field.astNode?.directives, usedDirectives);
      const deprecated =
        field.deprecationReason && !directives.includes('@deprecated') ? ' @deprecated' : '';
      return (
        describe(field.description, level, '  ') +
        `  ${field.name}${this.printArgs(args, argLevel)}: ${String(field.type)}${directives}${deprecated}`
      );
    });
    const rest = visible.filter(field => !memberNames.has(field.name) || hidden.has(field.name));
    if (rest.length > 0 && !isRoot) {
      lines.push(
        moreComment(
          rest.length,
          'field',
          type.name,
          rest.map(field => field.name),
          namesShown(entry, mode),
        ),
      );
    }
    const keyword = isInterfaceType(type) ? 'interface' : 'type';
    const implementsClause = interfaces.length
      ? ` implements ${interfaces.map(i => i.name).join(' & ')}`
      : '';
    let note = '';
    // Which types implement an interface matters where its fields are being read: on one that
    // was asked for, or when there is room. On a stub it is a line longer than the stub.
    if (isInterfaceType(type) && !isRoot && (entry.hit || mode === 'normal')) {
      const implementers = this.schema.getPossibleTypes(type).map(possible => possible.name);
      if (implementers.length) {
        note = `# implemented by ${implementers.join(', ')}\n`;
      }
    }
    return `${head}${note}${keyword} ${type.name}${implementsClause} {\n${lines.join('\n')}\n}`;
  }

  private printArgs(args: readonly GraphQLArgument[], level: DescriptionLevel): string {
    if (!args.length) {
      return '';
    }
    const described = level !== 'none' && args.some(arg => arg.description);
    if (!described) {
      return `(${args.map(arg => this.printInputValue(arg)).join(', ')})`;
    }
    const lines = args.map(
      arg => `${describe(arg.description, level, '    ')}    ${this.printInputValue(arg)}`,
    );
    return `(\n${lines.join('\n')}\n  )`;
  }

  private printInputValue(value: GraphQLArgument | GraphQLInputField): string {
    const text = `${value.name}: ${String(value.type)}`;
    const literal = defaultLiteralOf(value);
    return literal ? `${text} = ${print(literal)}` : text;
  }

  private printDirectives(
    directives: readonly ConstDirectiveNode[] | undefined,
    used: Set<string>,
  ): string {
    let text = '';
    for (const directive of directives ?? []) {
      const name = directive.name.value;
      if (name === 'deprecated' || this.printedDirectives.has(name)) {
        used.add(name);
        text += ` ${print(directive)}`;
      }
    }
    return text;
  }
}

/**
 * The default of an argument or input field, as a literal. graphql 17 has it in `default` (for a
 * schema built from SDL, the literal as written) and leaves `defaultValue` empty; graphql 16 has
 * only `defaultValue`.
 */
export function defaultLiteralOf(value: GraphQLArgument | GraphQLInputField): ValueNode | null {
  if (value.default?.literal) {
    return value.default.literal;
  }
  const given = value.default ? value.default.value : value.defaultValue;
  return given === undefined ? null : (astFromValue(given, value.type) ?? null);
}

type DescriptionLevel = 'full' | 'brief' | 'none';

/**
 * How many of the fields a type is shown without are named in its comment: all that fit a line
 * for a type that was asked for or when there is room, a few when space is tight, and the count
 * alone when the slice is down to names and types.
 */
function namesShown(entry: TypeEntry, mode: SliceForm): number {
  if (entry.hit || mode === 'normal') {
    return MORE_NAMES;
  }
  return mode === 'call' ? MORE_NAMES_TIGHT : 0;
}

/**
 * How much of a member's description to print. What the search matched is described in full. So
 * are the members of a type that was itself asked for, shortened to a sentence each when space is
 * tight. Everything else is context: a sentence, or nothing when space is tight.
 */
function memberLevel(entry: TypeEntry, name: string, mode: SliceForm): DescriptionLevel {
  if (entry.hitMembers.has(name)) {
    return 'full';
  }
  if (entry.hit) {
    return mode === 'normal' ? 'full' : 'brief';
  }
  return mode === 'normal' ? 'brief' : 'none';
}

const FULL_DESCRIPTION_LIMIT = 700;
const BRIEF_DESCRIPTION_LIMIT = 160;

/** A description as SDL, or nothing: whole for what was searched for, one sentence for context. */
function describe(
  description: string | null | undefined,
  level: DescriptionLevel,
  indent: string,
): string {
  if (!description || level === 'none') {
    return '';
  }
  let text = description.replace(/\s+/g, ' ').trim();
  if (!text) {
    return '';
  }
  if (level === 'brief') {
    const sentence = text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;
    text = truncate(sentence, BRIEF_DESCRIPTION_LIMIT);
  } else {
    text = truncate(text, FULL_DESCRIPTION_LIMIT);
  }
  if (!text.includes('"') && !text.includes('\\')) {
    return `${indent}"${text}"\n`;
  }
  const body = text.replace(/"""/g, '\\"""');
  // A block string cannot end in a quote (the closing `"""` would start one character early) or
  // in a backslash (it would escape the closing `"""`): a space keeps them apart.
  return `${indent}"""${body}${/["\\]$/.test(body) ? ' ' : ''}"""\n`;
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

/**
 * The line that stands for what a type is shown without. It names the fields left out, so a
 * caller knows what else there is before asking for it.
 */
function moreComment(
  count: number,
  noun: string,
  typeName: string,
  names: readonly string[] = [],
  limit = MORE_NAMES,
): string {
  const listed = names.slice(0, limit).join(', ');
  const named = listed ? ` (${listed}${names.length > limit ? ', …' : ''})` : '';
  return `  # ${count} more ${noun}${count === 1 ? '' : 's'}${named}: ask for the coordinate "${typeName}" to see all`;
}
