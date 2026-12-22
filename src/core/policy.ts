/**
 * One rule per line, first match wins, no match means no:
 *
 *   allow list_*  max 60 calls/hour
 *   allow delete_customers  when expected_rows <= 10  max 20 expected_rows/day
 *   ask   delete_customers
 *   deny  export_*
 */
export type Action = 'allow' | 'ask' | 'deny';
type Op = '=' | '!=' | '<' | '<=' | '>' | '>=';
type Value = string | number;

interface Condition { path: string[]; op: Op; value: Value }
interface Allowance { amount: number; unit: string; per: Window }
export interface Rule { line: number; action: Action; tool: string; when: Condition[]; max: Allowance[] }
export type Policy = Rule[];
export type Window = 'hour' | 'day';

export interface PolicyError { line: number; message: string }
export type Parsed = { ok: true; policy: Policy } | { ok: false; errors: PolicyError[] };

/** `limit`: the rule matched, but its allowance is used up. */
export interface Verdict { action: Action; line: number | null; why: 'rule' | 'default' | 'limit' }

/** How much of an allowance is already gone in the current window. */
export type Usage = (tool: string, unit: string, per: Window) => number;

const CALLS = 'calls';
const NAME = String.raw`[\w.-]+`;
const CONDITION = new RegExp(String.raw`^(${NAME})\s*(<=|>=|!=|=|<|>)\s*("[^"]*"|[^\s"]+)$`);
const ALLOWANCE = new RegExp(String.raw`^(\d+)\s+(${NAME})\/(hour|day)$`);

export function parsePolicy(text: string): Parsed {
  const policy: Policy = [];
  const errors: PolicyError[] = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const source = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!source) continue;
    const rule = parseRule(source, i + 1);
    if (typeof rule === 'string') errors.push({ line: i + 1, message: rule });
    else policy.push(rule);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, policy };
}

function parseRule(source: string, line: number): Rule | string {
  const [head = '', ...clauses] = source.split(/\s+(?=(?:when|max)(?:\s|$))/);
  const [action, tool, extra] = head.split(/\s+/);
  if (action !== 'allow' && action !== 'ask' && action !== 'deny') return `"${action}" is not allow, ask or deny`;
  if (!tool || !/^[\w.*-]+$/.test(tool)) return 'a tool name is expected, * is accepted';
  if (extra) return `"${extra}" is not expected here`;
  const rule: Rule = { line, action, tool, when: [], max: [] };
  for (const clause of clauses) {
    const body = clause.slice(4).trim();
    if (clause.startsWith('when')) {
      for (const part of body.split(/\s+and\s+/)) {
        const [, path, op, value] = CONDITION.exec(part) ?? [];
        if (!path || !op || value === undefined) return `"${part}" is not a condition like: rows <= 10`;
        rule.when.push({ path: path.split('.'), op: op as Op, value: parseValue(value) });
      }
    } else {
      const [, amount, unit, per] = ALLOWANCE.exec(body) ?? [];
      if (!unit) return `"${body}" is not a limit like: 60 calls/hour`;
      if (action !== 'allow') return 'only an allow rule can have a limit';
      rule.max.push({ amount: Number(amount), unit, per: per as Window });
    }
  }
  return rule;
}

const parseValue = (text: string): Value =>
  text.startsWith('"') ? text.slice(1, -1) : /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;

const matchesTool = (pattern: string, tool: string): boolean =>
  new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(tool);

function read(args: unknown, path: string[]): unknown {
  let value = args;
  for (const key of path) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/** `unknown` when the argument is missing or has another type than the rule expects. */
function holds({ path, op, value }: Condition, args: unknown): boolean | 'unknown' {
  const found = read(args, path);
  if (typeof found !== typeof value || Number.isNaN(found)) return 'unknown';
  const actual = found as Value;
  switch (op) {
    case '=': return actual === value;
    case '!=': return actual !== value;
    case '<': return actual < value;
    case '<=': return actual <= value;
    case '>': return actual > value;
    case '>=': return actual >= value;
  }
}

/** In doubt, the stricter reading: an unknown argument never opens an allow rule and never escapes a deny or ask rule. */
const applies = (rule: Rule, tool: string, args: unknown): boolean =>
  matchesTool(rule.tool, tool) &&
  rule.when.every((c) => {
    const result = holds(c, args);
    return result === 'unknown' ? rule.action !== 'allow' : result;
  });

export function amountOf(unit: string, args: unknown): number {
  if (unit === CALLS) return 1;
  const value = read(args, unit.split('.'));
  return typeof value === 'number' && value >= 0 ? value : Infinity;
}

export function judge(policy: Policy, tool: string, args: unknown, used: Usage): Verdict {
  let spent: Rule | null = null;
  for (const rule of policy) {
    // Once an allowance is used up, a later "allow" must not open the lane again. Only a human can.
    if ((spent && rule.action === 'allow') || !applies(rule, tool, args)) continue;
    if (rule.max.some((m) => used(rule.tool, m.unit, m.per) + amountOf(m.unit, args) > m.amount)) {
      spent = rule;
      continue;
    }
    return { action: rule.action, line: rule.line, why: spent ? 'limit' : 'rule' };
  }
  return spent ? { action: 'deny', line: spent.line, why: 'limit' } : { action: 'deny', line: null, why: 'default' };
}

/** False when no rule could ever let this tool through: such a tool is not even shown to the agent. */
export const canPass = (policy: Policy, tool: string): boolean => {
  const first = policy.find((r) => matchesTool(r.tool, tool) && (r.action !== 'deny' || r.when.length === 0));
  return first !== undefined && first.action !== 'deny';
};
